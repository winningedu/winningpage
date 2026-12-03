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

describe("직접 입력 활동 120개 한도는 DB 트리거가 센다", () => {
  const start = sql.indexOf(
    "create or replace function public.fn_activity_records_manual_cap()",
  );
  const body = sql.slice(start, sql.indexOf("$$;", start));

  test("학생마다 잠근 뒤 직접 입력 행을 세어 120개면 WC110 으로 거절한다", () => {
    expect(start).toBeGreaterThanOrEqual(0);
    expect(body).toContain("security definer");
    expect(body).toContain("set search_path to ''");
    const lock = body.indexOf("pg_advisory_xact_lock(");
    const count = body.indexOf("select count(*)");
    const limit = body.indexOf("errcode = 'WC110'");
    expect(lock).toBeGreaterThan(0);
    expect(count).toBeGreaterThan(lock);
    expect(limit).toBeGreaterThan(count);
    expect(body).toMatch(/if v_count >= 120 then/);
  });

  test("직접 입력 행을 넣을 때만 도는 BEFORE INSERT 행 트리거다", () => {
    expect(sql).toContain(
      "create or replace trigger trg_activity_records_manual_cap before insert on public.activity_records for each row when (new.source_program = 'manual') execute function public.fn_activity_records_manual_cap();",
    );
    expect(sql).toContain(
      "revoke all on function public.fn_activity_records_manual_cap() from public, anon, authenticated;",
    );
  });
});
