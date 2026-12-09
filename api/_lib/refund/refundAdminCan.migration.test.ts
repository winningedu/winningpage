// 환불 DB 함수의 관리자 확인을 환불 처리 권한(fn_admin_can('refundRequests', 'edit'))으로 맞추는 마이그레이션 회귀 테스트(REV-01#19).
// DB 없이 문장 단위로 본다(로컬 스택은 공유라 마이그레이션을 적용하지 않는다).

import fs from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";

const MIGRATIONS = path.resolve(
  import.meta.dirname,
  "../../../supabase/migrations",
);

function migration(suffix: string): string {
  const file = fs.readdirSync(MIGRATIONS).find((name) => name.endsWith(suffix));
  return file ? fs.readFileSync(path.join(MIGRATIONS, file), "utf8") : "";
}

// 함수 정의 하나(CREATE 부터 $; 까지).
function functionBody(sql: string, name: string): string {
  const start = sql.search(
    new RegExp(`create or replace function public\\.${name}\\(`, "i"),
  );
  if (start < 0) return "";
  return sql.slice(start, sql.indexOf("$;", sql.indexOf("$", start) + 2) + 3);
}

const EDIT_GUARD =
  /if not public\.fn_admin_can\('refundRequests', 'edit'\) then\s+raise exception 'not_authorized' using errcode = '42501';/;

describe("fn_manual_refund_reserve", () => {
  const sql = migration("_manual_refund_reserve_admin_can.sql");
  const body = functionBody(sql, "fn_manual_refund_reserve");

  test("환불 처리 권한(edit)이 없으면 42501 로 막고 is_admin 만으로는 열지 않는다", () => {
    expect(body).not.toBe("");
    expect(body).toMatch(EDIT_GUARD);
    expect(body).not.toContain("is_admin()");
  });
});
