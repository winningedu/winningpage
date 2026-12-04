-- 관리자 회원 상세 "상담" 탭의 수기 상담 기록. 관리자가 등록하고 목록으로 본다(수정, 삭제 없음).
-- 서버 전용 표다: RLS 를 켜고 정책을 두지 않으며 service_role 만 접근한다. 관리자 API(api/_routes/admin/members-detail.ts)만 읽고 쓴다.
-- 회원이 지워지면(fn_delete_account 'deleted' 분기) 기록도 지운다. 남은 기록은 작성 3년 뒤 크론(api/cron/consult-logs-retention.ts)이 지운다.
-- counselor_name 은 상담자가 "운영팀"일 때만 값이 있다. 멘토 이름은 읽을 때 profiles 에서 맞춘다(탈퇴로 파기한 이름의 사본을 남기지 않는다).
-- 한 문장을 한 줄에 쓴다 (supabase/grants/functionGrants.test.ts 가 줄 단위로 읽는다).

create table public.member_consult_logs (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('callmentor', 'visit', 'online', 'parent')),
  counselor_id uuid references public.profiles(id) on delete set null,
  counselor_name text,
  status text not null check (status in ('done', 'scheduled')),
  consulted_at timestamptz not null,
  content text not null check (char_length(content) between 1 and 3000),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create index member_consult_logs_member_consulted_idx on public.member_consult_logs (member_id, consulted_at desc);
create index member_consult_logs_created_at_idx on public.member_consult_logs (created_at);

alter table public.member_consult_logs enable row level security;
revoke all on table public.member_consult_logs from public, anon, authenticated;
grant all on table public.member_consult_logs to service_role;

create or replace trigger trg_qa_admin_write_block before insert or delete or update on public.member_consult_logs for each statement execute function public.fn_block_qa_admin_write();
