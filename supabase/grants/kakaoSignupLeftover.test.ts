// 카카오 가입 잔여물 판정 함수(fn_kakao_signup_leftover)의 텍스트 검사. 실DB 동작은 scripts/kakao-signup-leftover.spec.sql 이 CI 에서 본다.
// 보안 검토 BLOCK 1: 관리자 초대 계정(회원 유형 없는 프로필)은 check_email_signup_state 가 resumable_* 로 답하므로, 지워도 되는지는 이 함수가 정한다.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { grantRevokeLines, MIGRATIONS_SQL } from "./migrationGrants";

const sql = MIGRATIONS_SQL.replace(/\s+/g, " ").toLowerCase();
const REPO_ROOT = path.join(import.meta.dirname, "..", "..");

function body(): string {
  const start = sql.indexOf(
    "create or replace function public.fn_kakao_signup_leftover(p_email text) returns jsonb",
  );
  expect(start).toBeGreaterThanOrEqual(0);
  return sql.slice(start, sql.indexOf("$$;", start));
}

describe("fn_kakao_signup_leftover", () => {
  test("auth.users 행을 잠그는 security definer 함수다", () => {
    const fn = body();
    expect(fn).toContain("security definer");
    expect(fn).toContain("set search_path to ''");
    expect(fn).toMatch(
      /from auth\.users u where lower\(trim\(u\.email\)\) = v_email [^;]*for update;/,
    );
  });

  test("관리자, 선생님, 가입을 마친 프로필, 기본값이 아닌 role 이면 refused 다", () => {
    const fn = body();
    expect(fn).toContain(
      "from public.admin_members m where m.profile_id = v_user_id",
    );
    expect(fn).toContain(
      "from public.teachers t where t.profile_id = v_user_id",
    );
    expect(fn).toContain("p.member_type is not null or p.role <> 'user'");
    expect(fn).toContain("jsonb_build_object('outcome', 'refused')");
    expect(fn).toContain(
      "jsonb_build_object('outcome', 'ok', 'user_id', v_user_id)",
    );
    expect(fn).toContain("jsonb_build_object('outcome', 'none')");
  });

  test("service_role 만 실행한다", () => {
    const acl = grantRevokeLines("fn_kakao_signup_leftover").toLowerCase();
    expect(acl).toContain(
      "revoke all on function public.fn_kakao_signup_leftover(text) from public, anon, authenticated;",
    );
    expect(acl).toContain(
      "grant execute on function public.fn_kakao_signup_leftover(text) to service_role;",
    );
  });

  test("관리자 모양 계정을 넣은 SQL 스펙이 있고 CI 가 돌린다", () => {
    const spec = fs.readFileSync(
      path.join(REPO_ROOT, "scripts/kakao-signup-leftover.spec.sql"),
      "utf8",
    );
    expect(spec).toContain("insert into public.admin_members");
    expect(spec).toContain("rollback;");
    const workflow = fs.readFileSync(
      path.join(REPO_ROOT, ".github/workflows/db-migrations-ci.yml"),
      "utf8",
    );
    expect(workflow).toContain("scripts/kakao-*.spec.sql");
  });
});
