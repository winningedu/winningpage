// POST /api/inquiry/recommend-topics
// Authorization: Bearer <access_token>
//
// 심화탐구 주제 추천(명세 No.19, 22, 53, 54, 개발계획 §2 9, 10, 부록 B 1번). 요청, 응답 계약은 packages/shared/inquiry/recommend-topics.ts 다.
//   요청  { sessionId: uuid, seedTopic?: string | null }
//   응답 200 { round, topics: TopicView[3], charged, quota: QuotaView, attempts, gradeNote,
//             session: SessionView }
//         session 은 갱신된 세션 뷰다(status, currentStep, topicRoundCount 를 재조회 없이 반영).
//         charged 는 이번 요청이 세션 1회를 차감했는지다(이미 차감된 세션의 재추천은 false).
//         예비 주제(자산 0건)는 topics 의 linkageType 이 interest_based_provisional 이다.
//
// 오류 코드(problem 바디의 code, 확장 멤버는 extra)
//   INVALID_BODY 400, NO_ENTITLEMENT 403(미차감 세션인데 이용권이 없음), SESSION_NOT_FOUND 404,
//   SESSION_NOT_OPEN 409, SESSION_LOCKED 409(설계 리포트가 이미 있음),
//   STEP_ORDER 409(기본 정보가 비어 있음), ROUND_LIMIT 409(재추천 상한, extra.maxRounds),
//   GENERATION_RUNNING 409(같은 단계 실행 중, 3초 뒤 재시도),
//   ATTEMPTS_EXHAUSTED 409(시도 상한, 세션 종결, terminal true),
//   GENERATION_VALIDATION_FAILED 422, MODEL_UPSTREAM_FAILED 502, GENERATION_TIMEOUT 504,
//   GENERATION_FATAL 500(복구 불가, 세션 종결, terminal true), METHOD_NOT_ALLOWED 405, INTERNAL 500.
//   모델 실패류의 extra 는 attempts, issues, terminal, generation 이다(GenerationFailureExtra).
//
// 차감: 첫 추천이 저장된 직후 세션이 draft 면 consume_inquiry_credit 을 한 번 부르고 성공하면
//   in_progress 로 올린다. 거절돼도 응답은 막지 않고 charged false 로 알린다. 다음 설계 요청이
//   draft 세션의 차감을 다시 시도해 막는다. 되돌림은 세션 종결 때만 한다(러너가 처리).
//   실패 응답은 세션이 draft 일 때 "이용 횟수는 차감되지 않았어요" 를 메시지에 덧붙인다.
//
// 핸들러는 바디 검증, 세션 조회, 입력 조립, runGeneration 호출, HTTP 매핑만 한다. 판단은
// _lib/inquiry/recommendFlow.ts, 러너는 _lib/inquiry/generate.ts 에서 검증한다.

import { allInOrder } from "@winning/core/concurrency/allInOrder.js";
import { startEarly } from "@winning/core/concurrency/startEarly.js";
import { INQUIRY_ERROR } from "@winning/shared/inquiry/contract.js";
import type { RecommendResponse } from "@winning/shared/inquiry/recommend-topics.js";
import { z } from "zod";
import { callStructured } from "#api/_lib/ai/gemini.js";
import { userFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { user } from "#api/_lib/hono/user.js";
import { validate } from "#api/_lib/hono/validate.js";
import {
  inquiryProblem,
  loadAssetViews,
  loadHandoffView,
  loadSessionParts,
  noEntitlement,
  readInquiryAccess,
  readInquiryQuota,
  sessionNotFound,
} from "#api/_lib/inquiry/compose.js";
import { loadRecordsByIds, loadSession } from "#api/_lib/inquiry/db.js";
import {
  generationErrorOf,
  retryNotesFor,
  runGeneration,
} from "#api/_lib/inquiry/generate.js";
import {
  consumeCredit,
  loadAllTopics,
  markSessionInProgress,
  saveTopicRound,
} from "#api/_lib/inquiry/generateDb.js";
import { buildTopicsPrompt } from "#api/_lib/inquiry/prompts.js";
import {
  buildTopicsInput,
  type FinalTopic,
  finalizeTopics,
  isProvisional,
  persistRecommendation,
  precheckTopics,
  topicRowsOf,
  validateRecommendBody,
} from "#api/_lib/inquiry/recommendFlow.js";
import { gradeNote } from "#api/_lib/inquiry/stage.js";
import type { GenerationSpec, TopicRow } from "#api/_lib/inquiry/types.js";
import { validateTopicsResponse } from "#api/_lib/inquiry/validation.js";
import { toTopicView } from "#api/_lib/inquiry/views.js";
import { readChargeBasis, readChargedBasis } from "#api/_lib/usageBasis.js";

const NOT_CHARGED_NOTE = " 이용 횟수는 차감되지 않았어요.";

const guard = user({
  unhandledMessage: "주제 추천에 실패했습니다.",
  logLabel: "inquiry/recommend-topics",
  headers: { "Cache-Control": "no-store" },
});

export const recommendTopics = userFactory
  .createApp()
  .post("/", guard, validate("json", z.unknown()), async (c) => {
    const startedAt = Date.now();
    const { supabaseAdmin: db, user: me } = c.var;
    const userId = me.id;

    const body = validateRecommendBody(c.req.valid("json"));
    if (!body.ok) {
      throw inquiryProblem(400, INQUIRY_ERROR.INVALID_BODY, body.reason);
    }
    const { sessionId, seedTopic } = body.body;

    const row = await loadSession(db, userId, sessionId);
    if (!row) throw sessionNotFound();

    const pre = precheckTopics(row);
    if (!pre.ok) {
      const { ok: _ok, ...rest } = pre;
      const e = generationErrorOf({ kind: "precheck", ...rest });
      throw inquiryProblem(e.status, e.code, e.message, e.extra);
    }
    const { round, info } = pre;

    // 미차감 세션은 선점 전에 이용권을 확인한다. 거절된 요청이 시도 횟수를 올리지 않는다.
    const uncharged = row.status === "draft";
    const basis = await readChargeBasis(db, userId);
    // draft 로 남았어도 이미 센 세션일 수 있다. 그때는 센 곳을 따른다.
    const chargeBasis = uncharged
      ? await readChargedBasis(db, userId, {
          kind: "inquiry_session",
          id: sessionId,
        })
      : basis;
    const access = uncharged
      ? await readInquiryAccess(db, userId, chargeBasis)
      : null;
    if (access && !access.allowed) throw noEntitlement(access.tenantReason);

    const nowIso = new Date().toISOString();
    // 이전 주제와 수신 읽기는 자산에 기대지 않으므로 자산 읽기와 함께 시작한다. 기록 읽기만 자산 뒤에 한다.
    const assetsRead = startEarly(loadAssetViews(db, userId, sessionId));
    const previousRead = startEarly(loadAllTopics(db, userId, sessionId));
    const handoffRead = startEarly(
      loadHandoffView(db, userId, {
        grade: info.gradeLabel,
        target: info,
        nowIso,
      }),
    );
    const assets = await assetsRead;
    const [records, previous, handoff] = await allInOrder(
      loadRecordsByIds(
        db,
        userId,
        assets.flatMap((a) => (a.activityRecordId ? [a.activityRecordId] : [])),
      ),
      previousRead,
      handoffRead,
    );
    const excludedTitles = previous.map(
      (t) => (t.detail as { title: string }).title,
    );
    const provisional = isProvisional(assets);
    const base = buildTopicsInput({
      info,
      assets,
      records,
      excludedTitles,
      seedTopic,
      handoff,
      planItemId: row.plan_item_id,
    });

    const deps = {
      callStructured,
      now: () => new Date().toISOString(),
      startedAt,
    };
    const spec: GenerationSpec<
      FinalTopic[],
      { topics: TopicRow[]; charged: boolean }
    > = {
      mode: "topic_recommendation",
      precheck: () => pre,
      prompt: buildTopicsPrompt({ ...base, retryNotes: [] }),
      validate: (value) => {
        const r = validateTopicsResponse(value, {
          expectProvisional: provisional,
          excludedTitles,
        });
        return r.ok
          ? {
              ok: true,
              value: finalizeTopics(r.topics, {
                grade: info.gradeLabel,
                provisional,
              }),
            }
          : { ok: false, issues: r.issues };
      },
      retryPrompt: (issues, truncated) =>
        buildTopicsPrompt({
          ...base,
          retryNotes: retryNotesFor(issues, truncated),
        }),
      persist: (finals) =>
        persistRecommendation(
          {
            saveTopicRound: (rows) =>
              saveTopicRound(db, userId, sessionId, round, rows, deps.now()),
            consume: () => consumeCredit(db, sessionId, userId, chargeBasis),
            markInProgress: () => markSessionInProgress(db, userId, sessionId),
          },
          {
            status: row.status,
            rows: topicRowsOf(sessionId, userId, round, finals),
          },
        ),
    };

    const outcome = await runGeneration(db, userId, sessionId, spec, deps);
    if (outcome.kind !== "ok") {
      const e = generationErrorOf(outcome);
      throw inquiryProblem(
        e.status,
        e.code,
        uncharged ? `${e.message}${NOT_CHARGED_NOTE}` : e.message,
        e.extra,
      );
    }

    // 이용 횟수 읽기는 갱신된 세션에 기대지 않으므로 세션 읽기와 함께 시작한다.
    const quotaRead = startEarly(readInquiryQuota(db, userId, basis));
    const fresh = await loadSession(db, userId, sessionId);
    if (!fresh) {
      throw new Error(`inquiry_sessions ${sessionId}: 생성 뒤 행이 없습니다.`);
    }
    const partsRead = startEarly(loadSessionParts(db, userId, fresh));
    return c.json({
      round,
      topics: outcome.saved.topics.map(toTopicView),
      charged: outcome.saved.charged,
      quota: await quotaRead,
      attempts: outcome.attempts,
      gradeNote: gradeNote(info.gradeLabel),
      session: (await partsRead).session,
    } satisfies RecommendResponse);
  })
  .all("/", methodNotAllowed("POST"));
