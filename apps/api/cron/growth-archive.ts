// GET /api/cron/growth-archive, 미완 성장설계 회차 보관 처리 (매일 04:00 KST)
//
// 마지막 활동 후 REPORT_EXPIRY_DAYS(90일)가 지난 draft / in_progress 회차를
// archived 로 바꾼다(명세 No.115, No.139). 완료된 회차는 건드리지 않는다.
//
// 업로드는 24시간 넘게 처리 중인 행을 닫고, 지우지 못한 원본을 다시 지운다.
//
// 시각: 04:00 KST = 19:00 UTC (vercel.json crons "0 19 * * *").
// 응답: 200 { archived, ids, uploadsSwept }, 실패는 problem(401 UNAUTHORIZED, 500).

import { allInOrder } from "@winning/core/concurrency/allInOrder.js";
import type { Tables } from "@winning/core/db/database.types.js";
import {
  ALLOWED_UPLOAD_MIME,
  ORIGINAL_LEFT,
  originalLeftError,
} from "#api/_lib/growth/intake/extraction.js";
import { REPORT_EXPIRY_DAYS } from "#api/_lib/growth/session.js";
import { cronApp, cronRoute } from "#api/_lib/hono/cron.js";
import type { Db } from "#api/_lib/types.js";

type StaleUpload = Pick<
  Tables<"growth_uploads">,
  "id" | "profile_id" | "mime_type"
>;

type LeftUpload = StaleUpload &
  Pick<Tables<"growth_uploads">, "extraction_error">;

/** 객체를 지우지 못하면 false. */
async function removeOriginals(db: Db, rows: StaleUpload[]) {
  const paths: string[] = [];
  for (const row of rows) {
    const ext = ALLOWED_UPLOAD_MIME[row.mime_type];
    if (ext !== undefined) paths.push(`${row.profile_id}/${row.id}.${ext}`);
  }
  if (paths.length === 0) return true;
  const { error } = await db.storage.from("growth-uploads").remove(paths);
  if (error) console.error("cron/growth-archive 업로드 객체 삭제 실패", error);
  return !error;
}

/** 추출은 끝났지만 원본이 남은 행을 다시 지우고 표시를 걷는다. */
async function removeLeftOriginals(db: Db) {
  const { data, error } = await db
    .from("growth_uploads")
    .select("id, profile_id, mime_type, extraction_error")
    .in("extraction_status", ["ok", "failed"])
    .like("extraction_error", `%${ORIGINAL_LEFT}`)
    .limit(200);
  if (error) throw error;
  const rows: LeftUpload[] = data ?? [];
  if (rows.length === 0 || !(await removeOriginals(db, rows))) return;

  // 표시 앞의 원래 사유로 되돌린다. 표시만 있던 행(추출 성공)은 비운다.
  const byReason = new Map<string | null, string[]>();
  for (const row of rows) {
    const reason =
      row.extraction_error === ORIGINAL_LEFT
        ? null
        : (row.extraction_error?.slice(0, -`, ${ORIGINAL_LEFT}`.length) ??
          null);
    byReason.set(reason, [...(byReason.get(reason) ?? []), row.id]);
  }
  for (const [reason, ids] of byReason) {
    const { error: updateError } = await db
      .from("growth_uploads")
      .update({ extraction_error: reason })
      .in("id", ids);
    if (updateError) throw updateError;
  }
}

const guard = cronRoute({
  authFailureMessage: "Unauthorized",
  unhandledMessage: "성장설계 미완 회차 보관 처리 중 오류가 발생했습니다.",
  logLabel: "cron/growth-archive",
});

const app = cronApp("/api/cron/growth-archive", guard, async (c) => {
  const db = c.var.supabaseAdmin;
  const cutoff = new Date(
    Date.now() - REPORT_EXPIRY_DAYS * 86_400_000,
  ).toISOString();
  // 업로드 고아 스윕: 24시간 넘게 pending/processing 으로 남은 행과 객체를 정리한다.
  // 이 조회는 growth_reports 를 읽지 않아 보관 갱신과 함께 시작한다. 결과는 원래 순서(보관 먼저)로 확인한다.
  const uploadCutoff = new Date(Date.now() - 86_400_000).toISOString();

  const [archivedResult, staleResult] = await allInOrder(
    db
      .from("growth_reports")
      .update({ status: "archived", updated_at: new Date().toISOString() })
      .in("status", ["draft", "in_progress"])
      .lt("last_activity_at", cutoff)
      .select("id"),
    db
      .from("growth_uploads")
      .select("id, profile_id, mime_type")
      .in("extraction_status", ["pending", "processing"])
      .lt("created_at", uploadCutoff)
      .limit(200),
  );

  if (archivedResult.error) throw archivedResult.error;

  const ids = (archivedResult.data ?? []).map((row: { id: string }) => row.id);
  console.log(`cron/growth-archive cutoff=${cutoff} 보관 ${ids.length}건`);

  if (staleResult.error) throw staleResult.error;

  const staleRows: StaleUpload[] = staleResult.data ?? [];
  let uploadsSwept = 0;

  if (staleRows.length > 0) {
    const removed = await removeOriginals(db, staleRows);

    const { data: swept, error: sweepError } = await db
      .from("growth_uploads")
      .update({
        extraction_status: "failed",
        extraction_error: removed
          ? "미처리 만료"
          : originalLeftError("미처리 만료"),
        updated_at: new Date().toISOString(),
      })
      .in(
        "id",
        staleRows.map((row) => row.id),
      )
      .select("id");

    if (sweepError) throw sweepError;
    uploadsSwept = (swept ?? []).length;
  }
  console.log(`cron/growth-archive 업로드 고아 ${uploadsSwept}건`);
  await removeLeftOriginals(db);

  return c.json({ archived: ids.length, ids, uploadsSwept });
});

export default { fetch: app.fetch };
