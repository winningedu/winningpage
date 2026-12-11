// 관리자 테이블을 바꾸는 데이터 SQL 의 기록 규칙(감사 설계 v9 E, AUD-E). 규칙의 정본은 supabase/data/README.md 다.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";

const readme = readFileSync(
  join(import.meta.dirname, "../data/README.md"),
  "utf8",
);
const section = readme
  .split("\n## ")
  .find((s) => s.startsWith("관리자 테이블"));

describe("supabase/data/README.md 관리자 테이블 규칙", () => {
  test.each([
    "admin_members",
    "admin_roles",
    "admin_role_permissions",
    "admin_member_permissions",
    "admin_resources",
  ])("%s 를 대상으로 적는다", (table) => {
    expect(section).toContain(`\`${table}\``);
  });

  test.each([
    "같은 파일, 같은 트랜잭션에서 `admin_access_logs` 행을 넣는다",
    "`supabase/data/` 에서만 한다",
    "`actor_kind` 는 `'hq'`",
    "`actor_email` 은 실행을 승인한 소유자",
    "`profiles` 에서 찾고 없으면 null",
    "`action` 은 `'settings_change'`",
    "`'adminRoles'`",
    "`'adminMembers'`",
    "데이터 SQL 파일 이름과 변경 사유 한 줄",
    "`meta.before` 와 `meta.after`",
    "`returning`",
    "연쇄로 지워질 권한 행을 기록에 담는 조건으로",
    "대상 DB 3개",
  ])("%s", (rule) => {
    expect(section).toContain(rule);
  });
});
