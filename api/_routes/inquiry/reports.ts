// GET /api/inquiry/reports
// Authorization: Bearer <access_token>
//
// 심화탐구 저장 리포트 조회 엔드포인트(명세 No.116~118, 개발계획 부록 A 4번). 요청, 응답 계약은 shared/inquiry/reports.ts 다.
// 목록과 상세를 한 GET 라우트로 묶는다(growth/reports.ts 와 같은 관례).
//
//   ① 목록 `GET /api/inquiry/reports`
//      200 { timeZone(회원 IANA 시간대), items: [{ sessionId, completedAt, subject, topicTitle, linkKind, score, label }],
//            open: { sessionId, currentStep, subject, topicTitle|null, lastActivityAt }|null,
//            archived: [{ sessionId, subject, topicTitle|null, lastActivityAt,
//                         terminal: { reason, mode }|null }] }
//      items 는 완료(completed) 세션만 completedAt 내림차순이다. archived 는 종결 사유가 있으면
//      terminal 에 담고 없으면(만료) null 이다.
//   ② 상세 `GET /api/inquiry/reports?sessionId=<uuid>`
//      200 { timeZone, session: SessionView, assets: AssetView[], topics: TopicView[](최신 라운드),
//            topic: TopicView|null(선택), design: DesignView|null,
//            submission: SubmissionView|null(초안 우선, 없으면 최신 revision),
//            evaluation: EvaluationView|null, finalizePreview: FinalizePreview|null,
//            final: ActivityFields|null, handoff: HandoffView|null }
//      finalizePreview 는 평가된 작성본에서 7항목을 뽑는다.
//
//   400 INVALID_QUERY
//   403 NO_ENTITLEMENT
//   404 SESSION_NOT_FOUND   (없는 세션과 남의 세션을 같은 응답으로 묶는다)
//
// 소유자 격리: service_role 로 읽으므로 모든 쿼리에 profile_id = userId 를 건다.
// 부수 효과가 없는 읽기라 HEAD 도 GET 과 같게 답한다.
//
// 조립 규칙은 _lib/inquiry/views.ts 의 순수 함수로 검증한다.

import { INQUIRY_ERROR } from "../../../shared/inquiry/contract.js";
import type {
  ReportsDetailResponse,
  ReportsListResponse,
} from "../../../shared/inquiry/reports.js";
import { startEarly } from "../../../src/lib/concurrency/startEarly.js";
import { loadMemberTimeZone } from "../../_lib/growth/memberZone.js";
import { userFactory } from "../../_lib/hono/factory.js";
import { methodNotAllowed } from "../../_lib/hono/problem.js";
import { user } from "../../_lib/hono/user.js";
import { asGradeLabel } from "../../_lib/inquiry/bootstrap.js";
import {
  inquiryProblem,
  loadHandoffView,
  loadSessionParts,
  noEntitlement,
  readInquiryAccess,
  sessionNotFound,
} from "../../_lib/inquiry/compose.js";
import {
  listArchivedSessions,
  listCompletedSessions,
  loadDraftSubmission,
  loadLatestRoundTopics,
  loadLatestSubmission,
  loadOpenSession,
  loadPlanItem,
  loadReport,
  loadReportsByIds,
  loadSession,
  loadSubmission,
  loadTopic,
  loadTopicsByIds,
} from "../../_lib/inquiry/db.js";
import { parseReportsQuery } from "../../_lib/inquiry/requests.js";
import { stageLabel, stageOf } from "../../_lib/inquiry/stage.js";
import type {
  ActivityFields,
  Db,
  DesignView,
  EvaluationView,
  FinalizePreview,
  OpenItem,
  SessionRow,
} from "../../_lib/inquiry/types.js";
import {
  buildFinalizePreview,
  primaryAssetOf,
  primaryReliability,
  toArchivedItem,
  toDesignView,
  toEvaluationView,
  toOpenItem,
  toReportsListItem,
  toSessionView,
  toSubmissionView,
  toTopicView,
} from "../../_lib/inquiry/views.js";

const guard = user({
  unhandledMessage: "심화탐구 리포트를 불러오지 못했습니다.",
  logLabel: "inquiry/reports",
  headers: { "Cache-Control": "no-store" },
});

async function handleList(
  db: Db,
  userId: string,
): Promise<ReportsListResponse> {
  // 시간대 읽기는 목록 읽기에 기대지 않으므로 함께 시작하고 응답을 만들 때 결과를 본다.
  const timeZoneRead = startEarly(loadMemberTimeZone(db, userId));
  const [completed, archived, openRow] = await Promise.all([
    listCompletedSessions(db, userId),
    listArchivedSessions(db, userId),
    loadOpenSession(db, userId),
  ]);

  const rows = [...completed, ...archived, ...(openRow ? [openRow] : [])];
  const topicIds = [
    ...new Set(
      rows.flatMap((r) => (r.selected_topic_id ? [r.selected_topic_id] : [])),
    ),
  ];
  const evaluationIds = completed.flatMap((r) =>
    r.latest_evaluation_id ? [r.latest_evaluation_id] : [],
  );
  const [topics, evaluations] = await Promise.all([
    loadTopicsByIds(db, userId, topicIds),
    loadReportsByIds(db, userId, evaluationIds),
  ]);
  const topicById = new Map(topics.map((t) => [t.id, t]));
  const evaluationById = new Map(evaluations.map((e) => [e.id, e]));
  const titleOf = (row: SessionRow): string | null => {
    const topic = row.selected_topic_id
      ? topicById.get(row.selected_topic_id)
      : undefined;
    return topic ? toTopicView(topic).detail.title : null;
  };

  const items = completed.flatMap((row) => {
    const item = toReportsListItem(
      row,
      row.selected_topic_id
        ? (topicById.get(row.selected_topic_id) ?? null)
        : null,
      row.latest_evaluation_id
        ? (evaluationById.get(row.latest_evaluation_id) ?? null)
        : null,
    );
    if (!item) {
      console.error("inquiry/reports 완료 세션 요약 불가(건너뜀):", row.id);
      return [];
    }
    return [item];
  });

  let open: OpenItem | null = null;
  if (openRow) {
    const [roundTopics, draft] = await Promise.all([
      loadLatestRoundTopics(db, userId, openRow.id),
      loadDraftSubmission(db, userId, openRow.id),
    ]);
    const { currentStep } = toSessionView(openRow, {
      hasTopics: roundTopics.length > 0,
      hasSubmissionDraft: draft !== null,
    });
    open = toOpenItem(openRow, currentStep, titleOf(openRow));
  }

  return {
    timeZone: await timeZoneRead,
    items,
    open,
    archived: archived.map((row) => toArchivedItem(row, titleOf(row))),
  };
}

/** 평가 리포트와 그 리포트가 평가한 작성본. 작성본은 리포트의 submission_id 가 있어야 읽는다. */
async function loadEvaluated(db: Db, userId: string, reportId: string | null) {
  if (!reportId) return null;
  const report = await loadReport(db, userId, reportId);
  const evaluated = report?.submission_id
    ? await loadSubmission(db, userId, report.submission_id)
    : null;
  return { report, evaluated };
}

async function handleDetail(
  db: Db,
  userId: string,
  sessionId: string,
  nowIso: string,
): Promise<ReportsDetailResponse> {
  const row = await loadSession(db, userId, sessionId);
  if (!row) throw sessionNotFound();

  // 아래 읽기는 모두 세션 행의 값만 쓰므로 함께 시작한다. 결과는 원래 순서대로 보아 오류 우선순위를 지킨다.
  const partsRead = startEarly(loadSessionParts(db, userId, row));
  const topicRead = startEarly(
    row.selected_topic_id
      ? loadTopic(db, userId, row.selected_topic_id)
      : Promise.resolve(null),
  );
  const planItemRead = startEarly(
    row.plan_item_id
      ? loadPlanItem(db, userId, row.plan_item_id)
      : Promise.resolve(null),
  );
  const designReportRead = startEarly(
    row.design_report_id
      ? loadReport(db, userId, row.design_report_id)
      : Promise.resolve(null),
  );
  const evaluatedRead = startEarly(
    loadEvaluated(db, userId, row.latest_evaluation_id),
  );
  const finalReportRead = startEarly(
    row.final_report_id
      ? loadReport(db, userId, row.final_report_id)
      : Promise.resolve(null),
  );
  const timeZoneRead = startEarly(loadMemberTimeZone(db, userId));
  const handoffRead = startEarly(
    loadHandoffView(db, userId, {
      grade: row.grade_label,
      target: row,
      nowIso,
    }),
  );

  const { session, assets, topics, draft } = await partsRead;
  const topicRow = await topicRead;
  const topic = topicRow ? toTopicView(topicRow) : null;
  const primary = primaryAssetOf(assets);
  const planItem = await planItemRead;

  let design: DesignView | null = null;
  if (row.design_report_id && topic) {
    const report = await designReportRead;
    const grade = asGradeLabel(row.grade_label);
    if (report && !grade) {
      throw new Error(`inquiry_sessions ${row.id}: grade_label 이 없습니다.`);
    }
    if (report && grade) {
      design = toDesignView(report, {
        topic,
        primaryAsset: primary,
        reliability: primaryReliability(assets),
        planItemTitle: planItem?.title ?? null,
        stageLabel: stageLabel(stageOf(grade)),
      });
    }
  }

  const submissionRow =
    draft ?? (await loadLatestSubmission(db, userId, row.id));
  const submission = submissionRow ? toSubmissionView(submissionRow) : null;

  let evaluation: EvaluationView | null = null;
  let finalizePreview: FinalizePreview | null = null;
  if (row.latest_evaluation_id) {
    const found = await evaluatedRead;
    const report = found?.report ?? null;
    const evaluated = found?.evaluated ?? null;
    if (report && evaluated) {
      evaluation = toEvaluationView(report, evaluated.revision);
      if (topic) {
        finalizePreview = buildFinalizePreview({
          topic,
          area: row.area,
          subject: row.subject,
          activityName: row.activity_name,
          primaryAsset: primary,
          evaluation,
          planItemTitle: planItem?.title ?? null,
          submissionSections: toSubmissionView(evaluated).sections,
          concepts: topic.detail.concepts,
        });
      }
    }
  }

  const finalReport = await finalReportRead;

  return {
    timeZone: await timeZoneRead,
    session,
    assets,
    topics,
    topic,
    design,
    submission,
    evaluation,
    finalizePreview,
    final: finalReport ? (finalReport.sections as ActivityFields) : null,
    handoff: await handoffRead,
  };
}

export const reports = userFactory
  .createApp()
  .get("/", guard, async (c) => {
    const { supabaseAdmin: db, user: me } = c.var;
    const userId = me.id;
    // 같은 키가 둘 이상이면 배열로 넘겨 sessionId 검사가 거절하게 한다.
    const query = parseReportsQuery(
      Object.fromEntries(
        Object.entries(c.req.queries()).map(([key, values]) => [
          key,
          values.length === 1 ? values[0] : values,
        ]),
      ),
    );
    if (!query.ok) {
      throw inquiryProblem(400, INQUIRY_ERROR.INVALID_QUERY, query.reason);
    }
    const access = await readInquiryAccess(db, userId);
    if (!access.allowed) throw noEntitlement(access.tenantReason);
    if (query.sessionId === undefined) {
      return c.json(await handleList(db, userId));
    }
    return c.json(
      await handleDetail(db, userId, query.sessionId, new Date().toISOString()),
    );
  })
  .all("/", methodNotAllowed("GET"));
