// 20261203051649_security_ip_limits.sql(1단계, 추가만 하는 마이그레이션)의 모양을 텍스트로 본다.
// 동작은 scripts/security-ip-limits.spec.sql 이 CI 로컬 DB 에서 본다.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";

const sql = fs.readFileSync(
  path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "../migrations/20261203051649_security_ip_limits.sql",
  ),
  "utf8",
);

describe("1단계 마이그레이션은 추가만 한다", () => {
  test("권한 회수와 정책 삭제, 다른 함수 재정의가 없다", () => {
    expect(sql).not.toMatch(/drop policy/i);
    expect(sql).not.toMatch(/increment_board_view|check_email_signup_state/);
    expect(sql).not.toMatch(
      /revoke all on function public\.(?!fn_take_ip_attempt)/,
    );
  });
});

describe("ip_attempts", () => {
  test("RLS 를 켜고 정책 없이 모든 role 권한을 걷는다", () => {
    expect(sql).toContain(
      "alter table public.ip_attempts enable row level security;",
    );
    expect(sql).not.toMatch(/create policy [^;]* on public\.ip_attempts/);
    for (const role of ["public", "anon", "authenticated", "service_role"]) {
      expect(sql).toContain(
        `revoke all on table public.ip_attempts from ${role};`,
      );
    }
    expect(sql).not.toMatch(/grant [^;]* on table public\.ip_attempts/);
  });

  test("다른 public 표와 같이 QA 관리자 쓰기 차단 트리거를 단다", () => {
    expect(sql).toContain(
      "create or replace trigger trg_qa_admin_write_block before insert or delete or update on public.ip_attempts for each statement execute function public.fn_block_qa_admin_write();",
    );
  });
});

describe("fn_take_ip_attempt", () => {
  const start = sql.indexOf(
    "create or replace function public.fn_take_ip_attempt(",
  );
  const body = sql.slice(start, sql.indexOf("$$;", start));

  test("definer 함수이고 키를 잠근 뒤 창 밖 기록을 조금씩 지우고, 창 안을 세어 한도면 WC109 다", () => {
    expect(start).toBeGreaterThanOrEqual(0);
    expect(body).toContain("security definer");
    expect(body).toContain("set search_path to ''");
    const lock = body.indexOf("pg_advisory_xact_lock(");
    const cleanup = body.indexOf("delete from public.ip_attempts");
    const count = body.indexOf("select count(*)");
    const limit = body.indexOf("errcode = 'WC109'");
    const insert = body.indexOf("insert into public.ip_attempts");
    expect(lock).toBeGreaterThan(0);
    expect(cleanup).toBeGreaterThan(lock);
    expect(count).toBeGreaterThan(cleanup);
    expect(limit).toBeGreaterThan(count);
    expect(insert).toBeGreaterThan(limit);
  });

  test("정리는 이 범위의 창 지난 행을 한 번에 100행까지, 잠긴 행은 건너뛰고 지운다", () => {
    const cleanup = body.slice(body.indexOf("delete from public.ip_attempts"));
    expect(cleanup).toMatch(
      /b\.scope = v_scope and b\.attempted_at <= v_since/,
    );
    expect(cleanup).toMatch(/limit 100\s+for update skip locked/);
  });

  test("세기는 창 안의 기록만 본다", () => {
    expect(body).toMatch(
      /select count\(\*\) into v_count from public\.ip_attempts a\s+where a\.scope = v_scope and a\.ip = v_ip and a\.attempted_at > v_since;/,
    );
  });

  test("IPv6 는 /64 로 묶고, IPv4 를 담은 IPv6 와 IPv4 는 주소 하나로 센다", () => {
    expect(body).toContain("network(set_masklen(v_inet, 64))::text");
    expect(body).toContain("'::ffff:0:0/96'::inet");
    expect(body).toContain("host(v_inet)");
  });
});
