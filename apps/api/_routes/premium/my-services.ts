// GET /api/premium/my-services?studentId=
//
// 학생 본인과 계약 학부모의 MY서비스. 선택 동의가 없는 학부모에게는 이용 기간만 준다.

import type { premiumMyServicesSchema } from "@winning/shared/premium/myServices.js";
import { memberOverviewQuerySchema as myServicesQuerySchema } from "@winning/shared/premium/overview.js";
import type { z } from "zod";
import { mustRead } from "#api/_lib/db/must.js";
import { userFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed, notFound } from "#api/_lib/hono/problem.js";
import { user } from "#api/_lib/hono/user.js";
import { validate } from "#api/_lib/hono/validate.js";
import { premiumMember, readViewedStudent } from "#api/_lib/premium/access.js";
import { premiumDday } from "#api/_lib/premium/dday.js";
import {
  canParentView,
  filterParentVisible,
} from "#api/_lib/premium/parentView.js";
import {
  loadCompletedReports,
  loadServiceProgress,
} from "#api/_lib/premium/serviceProgress.js";
import type { Db } from "#api/_lib/types.js";

const guard = user({
  unhandledMessage: "MY서비스를 불러오지 못했어요.",
  logLabel: "[premium/my-services]",
  headers: { "Cache-Control": "no-store" },
});

// 보낸 상태의 기준은 요청 라우트의 409 와 같다.
async function hasPendingRenewal(db: Db, studentId: string) {
  const rows = await mustRead<{ id: number }[]>(
    db
      .from("premium_consult_requests")
      .select("id")
      .eq("student_id", studentId)
      .eq("service", "재등록")
      .eq("status", "new")
      .limit(1),
    "premium renewal request",
  );
  return rows.length > 0;
}

/** 상태와 완료 리포트. 선택 동의가 없는 학부모면 빈 객체라 응답에 항목이 생기지 않는다. */
async function loadRecords(db: Db, studentId: string, parentId: string | null) {
  const now = new Date().toISOString();
  const canViewSince = async (from: string) =>
    !parentId || canParentView(db, parentId, studentId, { from, to: now });
  if (!(await canViewSince(now))) return {};
  // 상태는 모든 기록으로 만들어 처음부터의 열람이 필요하고, 리포트는 하나씩 거른다.
  const showsProgress = await canViewSince(new Date(0).toISOString());
  const [progress, reports] = await Promise.all([
    showsProgress ? loadServiceProgress(db, [studentId]) : undefined,
    loadCompletedReports(db, studentId),
  ]);
  const visible = parentId
    ? await filterParentVisible(db, parentId, studentId, reports, (r) => {
        // 완료 시각(앱 시계)이 생성 시각(DB 시계)보다 이를 수 있어 앞뒤를 맞춘다.
        const [from, to] =
          Date.parse(r.createdAt) <= Date.parse(r.completedAt)
            ? [r.createdAt, r.completedAt]
            : [r.completedAt, r.createdAt];
        return { from, to };
      })
    : reports;
  return {
    ...(progress && { progress: progress.get(studentId) }),
    reports: visible.map(({ service, id, completedAt }) => ({
      service,
      id,
      completedAt,
    })),
  };
}

export const myServices = userFactory
  .createApp()
  .get(
    "/",
    guard,
    premiumMember(),
    validate("query", myServicesQuerySchema),
    async (c) => {
      const db = c.var.supabaseAdmin;
      const { studentId, parentId } = await readViewedStudent(
        db,
        c.var.user.id,
        c.req.valid("query").studentId,
      );
      const [designation, profile, renewalRequested, records] =
        await Promise.all([
          mustRead<{
            start_date: string;
            end_date: string;
            time_zone: string;
          } | null>(
            db
              .from("premium_designations")
              .select("start_date, end_date, time_zone")
              .eq("student_id", studentId)
              .is("released_at", null)
              .maybeSingle(),
            "premium designation",
          ),
          mustRead<{ name: string | null } | null>(
            db
              .from("profiles")
              .select("name")
              .eq("id", studentId)
              .maybeSingle(),
            "premium student name",
          ),
          parentId ? undefined : hasPendingRenewal(db, studentId),
          loadRecords(db, studentId, parentId),
        ]);
      if (!designation) throw notFound("자료");
      return c.json(
        {
          student: { name: profile?.name ?? "" },
          period: {
            startDate: designation.start_date,
            endDate: designation.end_date,
          },
          dday: premiumDday(
            {
              endDate: designation.end_date,
              timeZone: designation.time_zone,
            },
            "member",
          ),
          ...(renewalRequested !== undefined && { renewalRequested }),
          ...records,
        } satisfies z.output<typeof premiumMyServicesSchema>,
        200,
      );
    },
  )
  .all("/", methodNotAllowed("GET"));
