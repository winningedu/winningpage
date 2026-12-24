// GET /api/growth/reports
// Authorization: Bearer <access_token>
//
// 성장설계 저장 리포트 조회 엔드포인트. 목록과 상세를 한 GET 라우트로 묶는다
// (performance/reports.ts 와 같은 관례). 쿼리 파라미터로 모드를 가른다. 요청, 응답 계약은 packages/shared/growth/reports.ts 다.
//
//   ① 목록 `GET /api/growth/reports`
//      200 { timeZone(회원 IANA 시간대), items[{ id, status, track, issuedAt, theme, lastActivityAt,
//            plan:{ total, done }|null }], open|null, archivedCount, lastTerminal|null }
//      items 는 완료(completed) 회차만, last_activity_at 내림차순이다.
//      open 은 미완(draft, in_progress) 회차 요약 1건이다(생성 화면 재진입용).
//      { id, status, currentStep, track, progress[], nextStep, terminal|null, lastActivityAt }
//      보관(archived) 회차는 archivedCount 로 수만 알려 준다.
//      lastTerminal 은 종결 사유가 있는 archived 중 가장 최근 1건
//      { reportId, reason, at, step } 또는 null 이다(90일 만료 archived 와 구분).
//      목록은 큰 jsonb(sections, signals 등)를 읽지 않는다.
//   ② 상세 `GET /api/growth/reports?reportId=<uuid>[&view=parent]`
//      200 { timeZone, report:{ id, status, track, issuedAt, currentStep, progress[],
//            range:{ semesters, description }|null, omitted:{ ids, reasons }|null,
//            narrative|null, overview[], consistency, axes, sections[],
//            excludedSectionIds[], planItems[], lastActivityAt } }
//      view=parent 면 성적 민감 섹션(1-12, 1-13, 1-14, 3-10)을 빼고 그 id 를
//      excludedSectionIds 로 알려 준다. 한눈에 카드도 남은 섹션만으로 만든다.
//
//   학부모의 열람은 회차마다 fn_premium_parent_can_view 로 판정한다. 목록은 거짓인 회차를 빼고 상세는 403 FORBIDDEN.
//
//   400 VALIDATION_FAILED
//   404 REPORT_NOT_FOUND   (없는 회차와 남의 회차를 같은 응답으로 묶는다)
//   409 REPORT_NOT_COMPLETED { open }  (완료 전이면 생성 화면으로 보낼 요약을 준다)
//   405 METHOD_NOT_ALLOWED
//
// 학부모 열람(childId):
//   A. `GET ?childId=<학생 uuid>` 학부모 토큰. 연결(approved)된 자녀가 아니면 403 NOT_LINKED.
//      200 { timeZone, items(완료 회차만), open:null, archivedCount:0, lastTerminal:null,
//            child:{ id, name|null } }
//   B. `GET ?reportId=<uuid>&childId=<학생 uuid>&view=parent` 연결 검증 뒤 자녀의 완료 회차
//      상세를 parent 모양으로 준다. 미완이면 404 REPORT_NOT_FOUND(존재를 알리지 않는다).
//   childId 없이 view=parent 를 본인이 부르는 기존 동작은 그대로다.
//
// 소유자 격리: service_role 로 읽으므로 모든 쿼리에 .eq("profile_id", userId)를 건다.
// childId 가 있으면 필터 대상이 호출자가 아니라 연결 검증을 통과한 자녀 id 다.
//
// 조립 규칙은 apps/api/_lib/growth/report/view.ts 의 순수 함수로 검증한다.

import { startEarly } from "@winning/core/concurrency/startEarly.js";
import { GROWTH_ERROR } from "@winning/shared/growth/contract.js";
import {
  type childReportsListResponseSchema,
  type reportDetailResponseSchema,
  type reportsListResponseSchema,
  reportsQuery,
} from "@winning/shared/growth/reports.js";
import { PROBLEM_CODE } from "@winning/shared/http/codes.js";
import type { z } from "zod";
import { must } from "#api/_lib/db/must.js";
import { loadMemberTimeZone } from "#api/_lib/growth/memberZone.js";
import {
  assertParentOfChild,
  NotLinkedError,
} from "#api/_lib/growth/report/parentAccess.js";
import {
  detailBody,
  lastTerminalOf,
  listItem,
  openSummary,
  type PlanCounts,
  planCounts,
  type StoredListRow,
  type StoredPlanItemRow,
  type StoredReportRow,
} from "#api/_lib/growth/report/view.js";
import { userFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed, ProblemError } from "#api/_lib/hono/problem.js";
import { user } from "#api/_lib/hono/user.js";
import { validate } from "#api/_lib/hono/validate.js";
import {
  canParentView,
  filterParentVisible,
} from "#api/_lib/premium/parentView.js";
import type { Db } from "#api/_lib/types.js";

const LIST_COLUMNS =
  "id, status, track, narrative_theme, issued_at, last_activity_at, step_state, current_step, created_at";

const REPORT_COLUMNS =
  "id, status, current_step, track, narrative_theme, grade_subthemes, stage, axis_scores, consistency, sections, signals, issued_at, activity_ids, step_state, last_activity_at, created_at";

const PLAN_COLUMNS =
  "id, program, title, description, priority, axis, category, period, period_label, deadline, status, done_source_program, done_at, carried_from_report_id, sort_order";

const NOT_FOUND_MESSAGE = "리포트를 찾을 수 없어요.";

const guard = user({
  unhandledMessage: "성장설계 리포트를 불러오지 못했습니다.",
  logLabel: "growth/reports",
  headers: { "Cache-Control": "no-store" },
});

// 학부모 판정에 넘기는 자료 구간. 발행 전에 만들기 시작한 때부터 발행한 때까지다.
function reportSpan(row: { created_at: string; issued_at: string | null }) {
  return { from: row.created_at, to: row.issued_at ?? row.created_at };
}

async function childSummary(db: Db, childId: string) {
  const row = must(
    await db.from("profiles").select("name").eq("id", childId).maybeSingle(),
    "profiles 조회 실패",
  ) as { name: string | null } | null;
  return { id: childId, name: row?.name ?? null };
}

async function listReports(
  db: Db,
  userId: string,
  child?: { id: string; parentId: string },
): Promise<
  | z.output<typeof reportsListResponseSchema>
  | z.output<typeof childReportsListResponseSchema>
> {
  // 시간대와 자녀 이름은 목록 읽기를 기다릴 필요가 없어 함께 시작하고, 결과는 읽던 순서대로 본다.
  const zoneRead = startEarly(loadMemberTimeZone(db, userId));
  const childRead = child ? startEarly(childSummary(db, child.id)) : null;
  const rows = must(
    await db
      .from("growth_reports")
      .select(LIST_COLUMNS)
      .eq("profile_id", userId)
      .order("last_activity_at", { ascending: false }),
    "growth_reports 조회 실패",
  ) as (StoredListRow & { created_at: string })[];

  const finished = rows.filter((r) => r.status === "completed");
  const completed = child
    ? await filterParentVisible(
        db,
        child.parentId,
        child.id,
        finished,
        reportSpan,
      )
    : finished;
  const open = child
    ? null
    : (rows.find((r) => r.status === "draft" || r.status === "in_progress") ??
      null);

  const countsByReport = new Map<string, { status: string }[]>();
  if (completed.length > 0) {
    const plans = must(
      await db
        .from("growth_plan_items")
        .select("report_id, status")
        .eq("profile_id", userId)
        .in(
          "report_id",
          completed.map((r) => r.id),
        ),
      "growth_plan_items 조회 실패",
    ) as { report_id: string; status: string }[];
    for (const p of plans) {
      const list = countsByReport.get(p.report_id) ?? [];
      list.push(p);
      countsByReport.set(p.report_id, list);
    }
  }

  const timeZone = await zoneRead;
  const items = completed.map((r) => {
    const plans = countsByReport.get(r.id);
    const counts: PlanCounts | null = plans ? planCounts(plans) : null;
    return listItem(r, counts);
  });
  const base = {
    timeZone,
    items,
    open: open ? openSummary(open) : null,
    archivedCount: child
      ? 0
      : rows.filter((r) => r.status === "archived").length,
    lastTerminal: child ? null : lastTerminalOf(rows),
  };
  return childRead ? { ...base, child: await childRead } : base;
}

async function reportDetail(
  db: Db,
  userId: string,
  reportId: string,
  parent: boolean,
  // 학부모가 자녀의 회차를 볼 때 그 학부모 id. 본인이 보면 없다.
  parentId: string | undefined,
): Promise<z.output<typeof reportDetailResponseSchema>> {
  const row = must(
    await db
      .from("growth_reports")
      .select(REPORT_COLUMNS)
      .eq("id", reportId)
      .eq("profile_id", userId)
      .maybeSingle(),
    "growth_reports 조회 실패",
  ) as StoredReportRow | null;
  // 학부모에게는 미완 회차를 숨긴다.
  if (!row || (row.status !== "completed" && parentId !== undefined)) {
    throw new ProblemError(
      404,
      NOT_FOUND_MESSAGE,
      GROWTH_ERROR.REPORT_NOT_FOUND,
    );
  }
  if (row.status !== "completed") {
    throw new ProblemError(
      409,
      "아직 완성되지 않은 리포트예요.",
      GROWTH_ERROR.REPORT_NOT_COMPLETED,
      row.status === "draft" || row.status === "in_progress"
        ? { open: openSummary(row) }
        : {},
    );
  }

  if (
    parentId !== undefined &&
    !(await canParentView(db, parentId, userId, reportSpan(row)))
  ) {
    throw new ProblemError(
      403,
      "이 리포트는 학부모에게 공개되지 않아요.",
      PROBLEM_CODE.FORBIDDEN,
    );
  }

  const activityIds = row.activity_ids ?? [];
  // 시간대는 회차가 정해진 뒤에만 읽고, 항목 읽기와 함께 시작한다.
  const zoneRead = startEarly(loadMemberTimeZone(db, userId));
  const [planItems, activityRows] = await Promise.all([
    db
      .from("growth_plan_items")
      .select(PLAN_COLUMNS)
      .eq("report_id", row.id)
      .eq("profile_id", userId)
      .order("sort_order", { ascending: true }),
    activityIds.length === 0
      ? Promise.resolve({ data: [], error: null })
      : db
          .from("activity_records")
          .select("id, grade_label, semester")
          .eq("profile_id", userId)
          .in("id", activityIds),
  ]);
  const plans = must(
    planItems,
    "growth_plan_items 조회 실패",
  ) as StoredPlanItemRow[];
  const activities = (
    must(activityRows, "activity_records 조회 실패") as {
      grade_label: string | null;
      semester: number | null;
    }[]
  ).map((a) => ({ gradeLabel: a.grade_label, semester: a.semester }));

  return {
    timeZone: await zoneRead,
    report: detailBody(row, plans, activities, { parent }),
  };
}

export const reports = userFactory
  .createApp()
  .get("/", guard, validate("query", reportsQuery), async (c) => {
    const query = c.req.valid("query");
    const { supabaseAdmin: db, user: me } = c.var;
    // 학부모가 자녀를 지정하면 연결을 확인하고 이후 모든 조회를 자녀 id 로 한다.
    let ownerId = me.id;
    const asParent = query.childId !== undefined;
    if (query.childId !== undefined) {
      try {
        await assertParentOfChild(db, me.id, query.childId);
      } catch (e) {
        if (e instanceof NotLinkedError) {
          throw new ProblemError(
            403,
            "연결된 자녀가 아니에요.",
            GROWTH_ERROR.NOT_LINKED,
          );
        }
        throw e;
      }
      ownerId = query.childId;
    }
    if (query.reportId === undefined) {
      return c.json(
        await listReports(
          db,
          ownerId,
          asParent ? { id: ownerId, parentId: me.id } : undefined,
        ),
      );
    }
    return c.json(
      await reportDetail(
        db,
        ownerId,
        query.reportId,
        asParent || query.view === "parent",
        asParent ? me.id : undefined,
      ),
    );
  })
  .all("/", methodNotAllowed("GET"));
