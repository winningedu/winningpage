// POST /api/inquiry/plan-report
// Authorization: Bearer <access_token>
//
// 심화탐구 설계 리포트(명세 No.25, 39, 59~70, 개발계획 §2 12, 13, 15, 16, 부록 B 2번). 요청, 응답 계약은 shared/inquiry/plan-report.ts 다.
//   요청  { sessionId: uuid, topicId: uuid }
//   응답 200 { design: DesignView, topic: TopicView, designReportId, session: SessionView,
//             attempts, result: "ok" | "done" }
//         session 은 갱신된 세션 뷰다(클라이언트가 재조회 없이 designReportId, currentStep, status 를 반영한다).
//         result "done" 은 같은 주제로 이미 만든 설계를 다시 요청한 멱등 응답이다(저장분을 돌려준다).
//         attempts 는 design_report 모델 호출 누계다.
//
// 오류 코드(problem 바디의 code, 확장 멤버는 extra)
//   INVALID_BODY 400, NO_ENTITLEMENT 403(미차감 세션의 차감 재시도가 거절됨),
//   SESSION_NOT_FOUND 404, SESSION_NOT_OPEN 409, STEP_ORDER 409(기본 정보가 비어 있음),
//   TOPIC_NOT_IN_ROUND 409(최신 라운드 후보가 아님), SESSION_LOCKED 409(설계가 이미 있는 세션에 다른 주제),
//   GENERATION_RUNNING 409, ATTEMPTS_EXHAUSTED 409(terminal true),
//   GENERATION_VALIDATION_FAILED 422, MODEL_UPSTREAM_FAILED 502, GENERATION_TIMEOUT 504,
//   GENERATION_FATAL 500(terminal true), METHOD_NOT_ALLOWED 405, INTERNAL 500.
//   모델 실패류의 extra 는 attempts, issues, terminal, generation 이다.
//
// 주제 선택은 설계 저장과 함께 한다(selected 표시, selected_topic_id, design_report_id, current_step 3).
// 생성이 실패하면 선택이 남지 않아 다른 주제로 다시 시도할 수 있다.
// 세션이 draft 면(첫 추천 때 차감하지 못한 경우) 선점 전에 차감을 다시 시도하고 거절이면 403 이다.
// 자료 출처표의 출처와 기준 시점은 서버가 "확인 필요" 로 고정한다.
//
// 핸들러는 바디 검증, 세션 조회, 입력 조립, runGeneration 호출, HTTP 매핑만 한다. 판단은
// _lib/inquiry/designFlow.ts, 러너는 _lib/inquiry/generate.ts 에서 검증한다.

import { z } from "zod";
import { INQUIRY_ERROR } from "../../../shared/inquiry/contract.js";
import type { PlanReportResponse } from "../../../shared/inquiry/plan-report.js";
import { allInOrder } from "../../../src/lib/concurrency/allInOrder.js";
import { startEarly } from "../../../src/lib/concurrency/startEarly.js";
import { callStructured } from "../../_lib/ai/gemini.js";
import { userFactory } from "../../_lib/hono/factory.js";
import { methodNotAllowed } from "../../_lib/hono/problem.js";
import { user } from "../../_lib/hono/user.js";
import { validate } from "../../_lib/hono/validate.js";
import { asGradeLabel } from "../../_lib/inquiry/bootstrap.js";
import {
  inquiryProblem,
  loadAssetViews,
  loadHandoffView,
  loadSessionParts,
  noEntitlement,
  sessionNotFound,
} from "../../_lib/inquiry/compose.js";
import {
  loadDesignReport,
  loadLatestRoundTopics,
  loadPlanItem,
  loadRecordsByIds,
  loadSession,
  loadTopic,
} from "../../_lib/inquiry/db.js";
import {
  buildDesignInput,
  decideDesign,
  designReportRow,
  designValidator,
  precheckDesign,
  validateDesignBody,
} from "../../_lib/inquiry/designFlow.js";
import {
  generationErrorOf,
  retryNotesFor,
  runGeneration,
} from "../../_lib/inquiry/generate.js";
import {
  consumeCredit,
  markSessionInProgress,
  saveDesign,
} from "../../_lib/inquiry/generateDb.js";
import { buildDesignPrompt } from "../../_lib/inquiry/prompts.js";
import { parseGenerationState } from "../../_lib/inquiry/session.js";
import { stageLabel, stageOf } from "../../_lib/inquiry/stage.js";
import type {
  AssetView,
  Db,
  DesignReport,
  GenerationSpec,
  ReportRow,
  SessionRow,
  TopicView,
} from "../../_lib/inquiry/types.js";
import {
  primaryAssetOf,
  primaryReliability,
  toDesignView,
  toTopicView,
} from "../../_lib/inquiry/views.js";

const guard = user({
  unhandledMessage: "설계 리포트 생성에 실패했습니다.",
  logLabel: "inquiry/plan-report",
  headers: { "Cache-Control": "no-store" },
});

async function designViewOf(
  db: Db,
  userId: string,
  row: SessionRow,
  report: ReportRow,
  topic: TopicView,
  assets: AssetView[],
) {
  const grade = asGradeLabel(row.grade_label);
  if (!grade) {
    throw new Error(`inquiry_sessions ${row.id}: grade_label 이 없습니다.`);
  }
  const planItem = row.plan_item_id
    ? await loadPlanItem(db, userId, row.plan_item_id)
    : null;
  return toDesignView(report, {
    topic,
    primaryAsset: primaryAssetOf(assets),
    reliability: primaryReliability(assets),
    planItemTitle: planItem?.title ?? null,
    stageLabel: stageLabel(stageOf(grade)),
  });
}

async function freshSessionView(db: Db, userId: string, sessionId: string) {
  const fresh = await loadSession(db, userId, sessionId);
  if (!fresh)
    throw new Error(`inquiry_sessions ${sessionId}: 생성 뒤 행이 없습니다.`);
  return (await loadSessionParts(db, userId, fresh)).session;
}

export const planReport = userFactory
  .createApp()
  .post("/", guard, validate("json", z.unknown()), async (c) => {
    const startedAt = Date.now();
    const { supabaseAdmin: db, user: me } = c.var;
    const userId = me.id;

    const body = validateDesignBody(c.req.valid("json"));
    if (!body.ok) {
      throw inquiryProblem(400, INQUIRY_ERROR.INVALID_BODY, body.reason);
    }
    const { sessionId, topicId } = body.body;

    // 최신 라운드 주제와 자산 읽기는 sessionId 만 쓰므로 세션 읽기와 함께 시작한다. 결과는 원래 순서대로 본다.
    const rowRead = startEarly(loadSession(db, userId, sessionId));
    const latestRead = startEarly(loadLatestRoundTopics(db, userId, sessionId));
    const assetsRead = startEarly(loadAssetViews(db, userId, sessionId));
    const row = await rowRead;
    if (!row) throw sessionNotFound();

    const latest = await latestRead;
    const decision = decideDesign({
      session: row,
      topicId,
      latestRoundTopicIds: latest.map((t) => t.id),
    });
    if (decision.kind === "error") {
      throw inquiryProblem(decision.status, decision.code, decision.message);
    }

    const assets = await assetsRead;

    if (decision.kind === "done") {
      const [report, topicRow] = await Promise.all([
        loadDesignReport(db, userId, sessionId),
        loadTopic(db, userId, topicId),
      ]);
      if (!report || !topicRow) {
        throw new Error(
          `inquiry_sessions ${sessionId}: 설계 리포트 행이 없습니다.`,
        );
      }
      const topic = toTopicView(topicRow);
      const [design, parts] = await allInOrder(
        designViewOf(db, userId, row, report, topic, assets),
        loadSessionParts(db, userId, row),
      );
      return c.json({
        design,
        topic,
        designReportId: report.id,
        session: parts.session,
        attempts: parseGenerationState(row.generation_state).modes.design_report
          .attempts,
        result: "done",
      } satisfies PlanReportResponse);
    }

    // 첫 추천 때 차감하지 못한 세션은 선점 전에 차감을 다시 시도한다(거절이면 선점하지 않는다).
    if (decision.retryCharge) {
      const credit = await consumeCredit(db, sessionId, userId);
      if (!(credit.charged || credit.status === "already_charged")) {
        throw noEntitlement(credit.tenantReason);
      }
      await markSessionInProgress(db, userId, sessionId);
    }

    const pre = precheckDesign(row, topicId);
    if (!pre.ok) {
      const { ok: _ok, ...rest } = pre;
      const e = generationErrorOf({ kind: "precheck", ...rest });
      throw inquiryProblem(e.status, e.code, e.message, e.extra);
    }
    const { info } = pre;

    const topicRow = latest.find((t) => t.id === topicId);
    if (!topicRow) throw new Error("최신 라운드 주제를 찾지 못했습니다.");
    const topic = toTopicView(topicRow);
    const nowIso = new Date().toISOString();
    const [records, handoff] = await Promise.all([
      loadRecordsByIds(
        db,
        userId,
        assets.flatMap((a) => (a.activityRecordId ? [a.activityRecordId] : [])),
      ),
      loadHandoffView(db, userId, {
        grade: info.gradeLabel,
        target: info,
        nowIso,
      }),
    ]);
    const base = buildDesignInput({
      info,
      topic,
      assets,
      records,
      handoff,
      planItemId: row.plan_item_id,
    });

    const deps = {
      callStructured,
      now: () => new Date().toISOString(),
      startedAt,
    };
    const spec: GenerationSpec<DesignReport, ReportRow> = {
      mode: "design_report",
      precheck: () => pre,
      prompt: buildDesignPrompt({ ...base, retryNotes: [] }),
      validate: designValidator(base.primaryAsset.reliability),
      retryPrompt: (issues, truncated) =>
        buildDesignPrompt({
          ...base,
          retryNotes: retryNotesFor(issues, truncated),
        }),
      persist: (design) =>
        saveDesign(
          db,
          userId,
          sessionId,
          topicId,
          designReportRow(sessionId, userId, topicId, design),
          deps.now(),
        ),
    };

    const outcome = await runGeneration(db, userId, sessionId, spec, deps);
    if (outcome.kind !== "ok") {
      const e = generationErrorOf(outcome);
      throw inquiryProblem(e.status, e.code, e.message, e.extra);
    }

    // 설계 뷰의 과제 읽기와 갱신된 세션 읽기는 서로 기다릴 필요가 없다.
    const [design, freshSession] = await allInOrder(
      designViewOf(
        db,
        userId,
        row,
        outcome.saved,
        { ...topic, selected: true },
        assets,
      ),
      freshSessionView(db, userId, sessionId),
    );
    return c.json({
      design,
      topic: { ...topic, selected: true },
      designReportId: outcome.saved.id,
      session: freshSession,
      attempts: outcome.attempts,
      result: "ok",
    } satisfies PlanReportResponse);
  })
  .all("/", methodNotAllowed("POST"));
