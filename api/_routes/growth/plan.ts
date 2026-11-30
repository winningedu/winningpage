// GET /api/growth/plan[?reportId=<uuid>]
// Authorization: Bearer <access_token>
//
// 성장설계 실행계획 조회(명세 No.155~160, 162~164). 쿼리 reportId 가 없으면 완료(completed) 회차 중
// issued_at 이 가장 늦은 회차를 쓴다. 요청, 응답 계약은 shared/growth/plan.ts 다.
//
//   200 { plan: {
//     reportId, issuedAt, track, theme, stage, currentGrade, subtheme,
//     groups[{ period, label, periodLabel, items[] }],   시기 묶음, 항목에 마감 상태와 이월 여부 포함
//       carried 항목은 groups 에도 들어가고 carried 목록에도 다시 나온다(이월 묶음 표시용)
//     progress{ total, done, remaining, percent },
//     nextDeadline, carried[], avoidRepeats[],
//     metrics|null,                            리포트 시점, 현재, 전부 완료 시 지표(조회 때 계산, 저장 안 함)
//     handoffs{ [itemId]: ProgramHandoff }     self, deep 항목의 프로그램 이동 전달값
//   } }
//
//   400 VALIDATION_FAILED (reportId 형식)
//   404 PLAN_NOT_FOUND    (완료 회차가 없거나 지정 id 가 없음, 남의 회차 포함)
//
// 오늘 날짜는 회원 시간대(profiles.time_zone)로 만든다. 마감 판정은 날짜 문자열 앞 10자만 쓴다.
// 소유자 격리: service_role 로 읽으므로 모든 쿼리에 profile_id 조건을 건다.
// 핸들러 본문은 DB 에 묶여 단위 테스트는 planDb 를 가짜로 바꿔 본다. 판단은 api/_lib/growth/plan 의 순수 모듈에서 검증한다.

import type { z } from "zod";
import { GROWTH_ERROR } from "../../../shared/growth/contract.js";
import {
  planQuery,
  type planResponseSchema,
} from "../../../shared/growth/plan.js";
import { allInOrder } from "../../../src/lib/concurrency/allInOrder.js";
import { loadMemberTimeZone } from "../../_lib/growth/memberZone.js";
import { planMetrics } from "../../_lib/growth/plan/metrics.js";
import {
  loadPlanItems,
  loadPlanReport,
} from "../../_lib/growth/plan/planDb.js";
import { buildPlanBody, todayIn } from "../../_lib/growth/plan/view.js";
import { userFactory } from "../../_lib/hono/factory.js";
import { methodNotAllowed, ProblemError } from "../../_lib/hono/problem.js";
import { user } from "../../_lib/hono/user.js";
import { validate } from "../../_lib/hono/validate.js";

const guard = user({
  unhandledMessage: "실행계획을 불러오지 못했습니다.",
  logLabel: "growth/plan",
  headers: { "Cache-Control": "no-store" },
});

export const plan = userFactory
  .createApp()
  .get("/", guard, validate("query", planQuery), async (c) => {
    const { reportId } = c.req.valid("query");
    const { supabaseAdmin: db, user: me } = c.var;
    const userId = me.id;
    const report = await loadPlanReport(db, userId, reportId ?? null);
    if (!report) {
      throw new ProblemError(
        404,
        "실행계획을 찾을 수 없어요.",
        GROWTH_ERROR.PLAN_NOT_FOUND,
      );
    }
    // 항목과 시간대는 회차만 있으면 정해지므로 함께 읽고, 결과는 읽던 순서대로 본다.
    const [items, timeZone] = await allInOrder(
      loadPlanItems(db, userId, report.id),
      loadMemberTimeZone(db, userId),
    );
    const metrics = planMetrics(report, items);
    const todayIso = todayIn(Date.now(), timeZone);
    return c.json({
      plan: buildPlanBody(report, items, todayIso, metrics),
    } satisfies z.output<typeof planResponseSchema>);
  })
  .all("/", methodNotAllowed("GET"));
