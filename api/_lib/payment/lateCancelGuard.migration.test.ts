// 늦은 승인 토스 취소 차단 함수와 서버 전용 컬럼 가드 확장 마이그레이션 회귀 테스트.
// DB 없이 문장 단위로 본다(로컬 스택은 공유라 마이그레이션을 적용하지 않는다).

import fs from "node:fs";
import path from "node:path";
import { expect, test } from "vitest";

const MIGRATIONS = path.resolve(
  import.meta.dirname,
  "../../../supabase/migrations",
);

const file = fs
  .readdirSync(MIGRATIONS)
  .find((name) => name.endsWith("_late_cancel_guard.sql"));
const sql = file ? fs.readFileSync(path.join(MIGRATIONS, file), "utf8") : "";

// 함수 정의 하나(CREATE 부터 $$; 까지).
function functionBody(name: string): string {
  const start = sql.search(
    new RegExp(`create or replace function public\\.${name}\\(`, "i"),
  );
  if (start < 0) return "";
  return sql.slice(start, sql.indexOf("$$;", sql.indexOf("$$", start) + 2) + 3);
}

test("fn_late_cancel_blocked 는 주문 잠금 아래에서 토스 거절, 현금 처리, 토스 취소 기록이 있는 시스템 환불 신청을 차단으로 답한다", () => {
  const body = functionBody("fn_late_cancel_blocked");
  expect(body).not.toBe("");
  expect(body).toContain(
    "pg_advisory_xact_lock(hashtextextended(p_order_id, 100))",
  );
  expect(body).toContain("created_by_system");
  expect(body).toContain("card_cancel_refused_at is not null");
  expect(body).toContain("r.status in ('cash_pending', 'completed')");
  expect(body).toContain("toss_cancel is not null");
  expect(body).toMatch(/returns boolean/i);
});

test("fn_late_cancel_blocked 는 서버 키만 부른다", () => {
  expect(sql).toMatch(
    /revoke all on function public\.fn_late_cancel_blocked\(text\) from public, anon, authenticated;/,
  );
  expect(sql).toMatch(
    /grant execute on function public\.fn_late_cancel_blocked\(text\) to service_role;/,
  );
});
