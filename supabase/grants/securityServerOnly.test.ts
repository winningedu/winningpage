// 20261203053747_security_server_only.sql(2단계)의 모양을 마이그레이션 텍스트로 본다. 동작은 scripts/security-server-only.spec.sql 이 CI 로컬 DB 에서 본다.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";

const sql = fs.readFileSync(
  path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "../migrations/20261203053747_security_server_only.sql",
  ),
  "utf8",
);

describe("increment_board_view", () => {
  const start = sql.indexOf(
    "create or replace function public.increment_board_view(",
  );
  const body = sql.slice(start, sql.indexOf("$_$;", start));

  test("중복 키는 IP, 날짜, 글로 만들고 user-agent 를 쓰지 않는다", () => {
    expect(start).toBeGreaterThanOrEqual(0);
    expect(body).not.toContain("user-agent");
    expect(body).not.toContain("v_ua");
    expect(body).toMatch(
      /v_viewer_key := md5\(\s*coalesce\(v_ip, 'unknown'\) \|\| '\|' \|\|\s*v_today::text \|\| '\|' \|\| p_source \|\| '\|' \|\| p_id::text\s*\);/,
    );
  });
});

describe("서버 라우트로 옮긴 쓰기의 authenticated 정책을 지운다", () => {
  test.each([
    ["activity_records", "activity_records insert own manual"],
    ["activity_records", "activity_records update own manual"],
    ["activity_records", "activity_records delete own manual"],
    ["student_profiles", "student_profiles insert own"],
    ["student_profiles", "student_profiles update own"],
  ])("%s: %s", (table, policy) => {
    expect(sql).toContain(
      `drop policy if exists "${policy}" on public.${table};`,
    );
  });

  test("읽기 정책은 남긴다", () => {
    expect(sql).not.toContain("activity_records select own linked admin");
    expect(sql).not.toContain("student_profiles select own linked admin");
  });
});
