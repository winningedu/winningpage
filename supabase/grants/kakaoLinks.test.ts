// 카카오 연결 표(kakao_links)의 스키마와 권한. 마이그레이션 텍스트만 본다. 실DB 재생은 CI(rehearse-migrations)가 맡는다.
import { describe, expect, test } from "vitest";
import { MIGRATIONS_SQL } from "./migrationGrants";

const sql = MIGRATIONS_SQL.replace(/\s+/g, " ").toLowerCase();

describe("kakao_links", () => {
  test("회원 하나에 카카오 하나, 카카오 하나에 회원 하나이고 회원이 지워지면 함께 지워진다", () => {
    expect(sql).toContain(
      "create table public.kakao_links ( user_id uuid primary key references auth.users(id) on delete cascade, kakao_id bigint not null unique, created_at timestamptz not null default now() );",
    );
  });

  test("서버 전용이다: RLS 를 켜고 정책 없이 service_role 만 접근한다", () => {
    expect(sql).toContain(
      "alter table public.kakao_links enable row level security;",
    );
    expect(sql).not.toMatch(/create policy [^;]* on public\.kakao_links/);
    expect(sql).toContain(
      "revoke all on table public.kakao_links from public, anon, authenticated;",
    );
    expect(sql).toContain(
      "grant all on table public.kakao_links to service_role;",
    );
  });

  test("다른 서버 전용 표와 같이 QA 관리자 쓰기 차단 트리거를 단다", () => {
    expect(sql).toContain(
      "create or replace trigger trg_qa_admin_write_block before insert or delete or update on public.kakao_links for each statement execute function public.fn_block_qa_admin_write();",
    );
  });

  test("fn_user_has_password 는 auth.users 의 비밀번호가 비어 있지 않은지 보는 security definer 함수다", () => {
    const start = sql.indexOf(
      "create or replace function public.fn_user_has_password(p_user_id uuid) returns boolean",
    );
    expect(start).toBeGreaterThanOrEqual(0);
    const body = sql.slice(start, sql.indexOf("$$;", start));
    expect(body).toContain("security definer");
    expect(body).toContain("set search_path to ''");
    expect(body).toContain("coalesce(u.encrypted_password, '') <> ''");
    expect(body).toContain("where u.id = p_user_id");
  });
});
