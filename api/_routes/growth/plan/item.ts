// PATCH /api/growth/plan/item
// Authorization: Bearer <access_token>
//
// 실행계획 항목 상태 변경(명세 No.161, 164). 한 라우트에 두 액션을 둔다. 요청, 응답 계약은 shared/growth/plan-item.ts 다.
//
// 요청  { itemId: uuid, action: "check", done: boolean }
//       { itemId: uuid, action: "set-deadline", deadline: "YYYY-MM-DD" | null }   과목 선택 시기 항목만
// 응답  200 { changed: true, item, progress, nextDeadline, metrics }
//         item 은 조회 응답과 같은 PlanItemView(마감 상태 포함),
//         progress 는 그 회차 전체 항목으로 다시 센 { total, done, remaining, percent },
//         nextDeadline 은 갱신 뒤 미완료 항목 중 가장 이른 마감(없으면 null),
//         metrics 는 갱신 뒤 항목으로 다시 계산한 지표(스냅샷이 깨지면 null).
//       200 { changed: false, reason, item }   이미 같은 상태(변경 없음), item 은 PlanItemView
//         reason: already_done, already_pending, same_deadline
//
// 오류 코드
//   400 VALIDATION_FAILED(program-done 같은 허용되지 않는 액션 포함), 404 ITEM_NOT_FOUND(남의 항목 포함),
//   409 REPORT_NOT_COMPLETED, 409 REPORT_NOT_LATEST(최신 완료 회차의 항목이 아님),
//   409 PROGRAM_DONE_LOCKED(하위 프로그램 확정 항목의 체크 해제),
//   409 DEADLINE_NOT_ALLOWED,
//   409 CONFLICT(낙관적 잠금 경쟁, 다시 불러온 뒤 재시도),
//   405 METHOD_NOT_ALLOWED, 401 UNAUTHENTICATED.
//
// 판정은 api/_lib/growth/plan/mutations 의 decideMutation 이 한다. 쓰기는 읽은 updated_at 을
// 조건으로 건 낙관적 잠금이다. 하위 프로그램 확정(program-done)은 이 라우트로 받지 않고
// 서버 간 함수 api/_lib/growth/plan/complete 만 쓴다.
// 최신 완료 회차의 항목만 바꿀 수 있다. 다음 회차는 미완료 항목을 복사해 이월하므로, 지난 회차의
// 항목을 바꾸면 이월 복사본과 상태가 둘로 갈라진다(이중 상태 방지).
// 소유자 격리: service_role 로 쓰므로 모든 쿼리에 profile_id 조건을 건다.

import type { z } from "zod";
import { GROWTH_ERROR } from "../../../../shared/growth/contract.js";
import {
  planItemBody,
  type planItemResponseSchema,
} from "../../../../shared/growth/plan-item.js";
import { startEarly } from "../../../../src/lib/concurrency/startEarly.js";
import { loadMemberTimeZone } from "../../../_lib/growth/memberZone.js";
import { planMetrics } from "../../../_lib/growth/plan/metrics.js";
import { decideMutation } from "../../../_lib/growth/plan/mutations.js";
import {
  loadPlanItem,
  loadPlanItems,
  loadPlanReport,
  updatePlanItem,
} from "../../../_lib/growth/plan/planDb.js";
import {
  nextDeadline,
  progress,
  todayIn,
  toItemView,
} from "../../../_lib/growth/plan/view.js";
import { userFactory } from "../../../_lib/hono/factory.js";
import { methodNotAllowed, ProblemError } from "../../../_lib/hono/problem.js";
import { user } from "../../../_lib/hono/user.js";
import { validate } from "../../../_lib/hono/validate.js";

const guard = user({
  unhandledMessage: "실행계획 항목을 바꾸지 못했습니다.",
  logLabel: "growth/plan/item",
  headers: { "Cache-Control": "no-store" },
});

export const planItem = userFactory
  .createApp()
  .patch("/", guard, validate("json", planItemBody), async (c) => {
    const body = c.req.valid("json");
    const { supabaseAdmin: db, user: me } = c.var;
    const userId = me.id;
    const item = await loadPlanItem(db, userId, body.itemId);
    if (!item) {
      throw new ProblemError(
        404,
        "실행계획 항목을 찾을 수 없어요.",
        GROWTH_ERROR.ITEM_NOT_FOUND,
      );
    }
    // 두 회차 읽기와 시간대는 항목만 있으면 정해지므로 함께 시작하고, 결과는 확인 순서대로 본다(앞선 확인이 응답을 정하면 뒤 읽기의 실패는 응답에 쓰이지 않는다).
    const reportRead = startEarly(loadPlanReport(db, userId, item.report_id));
    const latestRead = startEarly(loadPlanReport(db, userId, null));
    const zoneRead = startEarly(loadMemberTimeZone(db, userId));
    const report = await reportRead;
    if (!report) {
      throw new ProblemError(
        409,
        "완료된 리포트의 항목만 바꿀 수 있어요.",
        GROWTH_ERROR.REPORT_NOT_COMPLETED,
      );
    }
    const latest = await latestRead;
    if (!latest || latest.id !== item.report_id) {
      throw new ProblemError(
        409,
        "최신 리포트의 실행계획만 바꿀 수 있어요",
        GROWTH_ERROR.REPORT_NOT_LATEST,
      );
    }
    const nowMs = Date.now();
    const todayIso = todayIn(nowMs, await zoneRead);

    const decision = decideMutation(item, body, new Date(nowMs).toISOString());
    if (decision.kind === "reject") {
      throw new ProblemError(409, decision.message, decision.code);
    }
    if (decision.kind === "noop") {
      return c.json({
        changed: false,
        reason: decision.reason,
        item: toItemView(item, todayIso),
      } satisfies z.output<typeof planItemResponseSchema>);
    }
    const updated = await updatePlanItem(
      db,
      userId,
      item.id,
      decision.patch,
      item.updated_at,
    );
    if (!updated) {
      throw new ProblemError(
        409,
        "다른 요청이 먼저 바꿨어요. 다시 불러와 주세요.",
        GROWTH_ERROR.CONFLICT,
      );
    }
    const items = await loadPlanItems(db, userId, item.report_id);
    return c.json({
      changed: true,
      item: toItemView(updated, todayIso),
      progress: progress(items),
      nextDeadline: nextDeadline(items, todayIso),
      metrics: planMetrics(report, items),
    } satisfies z.output<typeof planItemResponseSchema>);
  })
  .all("/", methodNotAllowed("PATCH"));
