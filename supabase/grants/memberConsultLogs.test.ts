// 회원 상담 기록 표(member_consult_logs)의 스키마와 권한. 마이그레이션 텍스트만 본다. 실DB 재생은 CI(rehearse-migrations)와 scripts/consult-logs.spec.sql 이 맡는다.
import { describe, expect, test } from "vitest";
import { MIGRATIONS_SQL } from "./migrationGrants";

const sql = MIGRATIONS_SQL.replace(/\s+/g, " ").toLowerCase();

describe("member_consult_logs", () => {
  test("회원이 지워지면 기록도 지워지고, 상담자와 작성자가 지워지면 null 이 된다", () => {
    expect(sql).toContain(
      "create table public.member_consult_logs ( id uuid primary key default gen_random_uuid(), member_id uuid not null references public.profiles(id) on delete cascade, kind text not null check (kind in ('callmentor', 'visit', 'online', 'parent')), counselor_id uuid references public.profiles(id) on delete set null, counselor_name text, status text not null check (status in ('done', 'scheduled')), consulted_at timestamptz not null, content text not null check (char_length(content) between 1 and 3000), created_by uuid references public.profiles(id) on delete set null, created_at timestamptz not null default now() );",
    );
  });

  test("회원별 최신순 목록과 보관 크론용 인덱스가 있다", () => {
    expect(sql).toContain(
      "create index member_consult_logs_member_consulted_idx on public.member_consult_logs (member_id, consulted_at desc);",
    );
    expect(sql).toContain(
      "create index member_consult_logs_created_at_idx on public.member_consult_logs (created_at);",
    );
  });

  test("서버 전용이다: RLS 를 켜고 정책 없이 service_role 만 접근한다", () => {
    expect(sql).toContain(
      "alter table public.member_consult_logs enable row level security;",
    );
    expect(sql).not.toMatch(
      /create policy [^;]* on public\.member_consult_logs/,
    );
    expect(sql).toContain(
      "revoke all on table public.member_consult_logs from public, anon, authenticated;",
    );
    expect(sql).toContain(
      "grant all on table public.member_consult_logs to service_role;",
    );
  });

  test("다른 서버 전용 표와 같이 QA 관리자 쓰기 차단 트리거를 단다", () => {
    expect(sql).toContain(
      "create or replace trigger trg_qa_admin_write_block before insert or delete or update on public.member_consult_logs for each statement execute function public.fn_block_qa_admin_write();",
    );
  });
});
