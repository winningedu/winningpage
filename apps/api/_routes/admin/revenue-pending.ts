// GET /api/admin/revenue/pending 매출 화면의 환불 대기 건수. 관리자 앱(apps/api/_routes/admin/app.ts)이 .route("/revenue", revenuePending) 로 붙인다.
// 매출 목록(루트 경로)은 apps/api/_routes/admin/revenue.ts 가 맡는다. 응답 모양은 packages/shared/revenue/pending.ts 를 따른다.
// approvalWaiting 은 학부모 승인 전, processWaiting 은 관리자가 승인했거나 현금처리중이라 환불처리가 남은 건이다
// (status 'completed' 가 실제 환불 완료라 그 전 단계를 센다). 권한: 메뉴 revenue view.

import type { RevenuePending } from "@winning/shared/revenue/pending.js";
import { admin } from "#api/_lib/hono/admin.js";
import { adminFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";

const guard = admin({
  permission: { key: "revenue" },
  unhandledMessage: "환불 대기 건수를 불러오지 못했어요.",
  logLabel: "[admin/revenue/pending]",
});

export const revenuePending = adminFactory
  .createApp()
  .get("/pending", guard, async (c) => {
    const db = c.var.supabaseAdmin;
    const [approval, process] = await Promise.all([
      db
        .from("refund_requests")
        .select("id", { count: "exact", head: true })
        .eq("approval_status", "requested"),
      db
        .from("refund_requests")
        .select("id", { count: "exact", head: true })
        .eq("approval_status", "approved")
        .in("status", ["approved", "processing", "cash_pending"]),
    ]);
    if (approval.error || process.error) {
      throw new Error("refund pending count failed");
    }
    return c.json({
      approvalWaiting: approval.count ?? 0,
      processWaiting: process.count ?? 0,
    } satisfies RevenuePending);
  })
  .all("/pending", methodNotAllowed("GET"));
