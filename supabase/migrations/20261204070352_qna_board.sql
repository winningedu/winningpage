-- 온라인문의 게시판(qna). 회원이 글을 쓰고 본사 관리자가 답한다. 계획은 inquiry-board-notes/impl-plan.md 1절, 정본 결정 1~31.
-- 서버 전용 표다: RLS 를 켜고 정책을 두지 않으며 service_role 만 접근한다. 브라우저는 api/_routes/qna/ 와 관리자 라우트로만 닿는다.
-- 사이트마다 DB 가 따로라 site 칸은 없다. profiles 를 가리키는 외래 키는 모두 on delete set null 이다(fn_delete_account 가 profiles 를
-- 지워도 글은 3년 보관한다). 3년 파기와 24시간 지난 대기 첨부 정리는 크론(api/cron/qna-cleanup.ts)이 한다.
-- 한 문장을 한 줄에 쓴다 (supabase/grants/functionGrants.test.ts 가 줄 단위로 읽는다).

create table public.qna_posts (
  id uuid primary key default gen_random_uuid(),
  number bigint generated always as identity unique,
  author_id uuid references public.profiles(id) on delete set null,
  author_name text not null check (author_name <> ''),
  author_org text,
  kind text not null check (kind in ('intro', 'usage', 'etc')),
  org_name text,
  org_type text check (org_type in ('school', 'institution', 'company', 'group')),
  contact_name text,
  expected_users integer check (expected_users > 0),
  title text not null check (char_length(title) between 1 and 100),
  body text not null check (char_length(body) between 1 and 3000),
  is_secret boolean not null,
  status text not null,
  answer_body text,
  answered_at timestamptz,
  answered_by uuid references public.profiles(id) on delete set null,
  admin_memo text,
  assignee_id uuid references public.profiles(id) on delete set null,
  hidden_at timestamptz,
  hidden_by uuid references public.profiles(id) on delete set null,
  redacted_at timestamptz,
  redacted_by uuid references public.profiles(id) on delete set null,
  original_title text,
  original_body text,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((kind = 'intro' and org_name is not null and org_type is not null and contact_name is not null and expected_users is not null) or (kind <> 'intro' and org_name is null and org_type is null and contact_name is null and expected_users is null)),
  check ((kind = 'intro' and status in ('received', 'consulting', 'done', 'hold')) or (kind <> 'intro' and status in ('waiting', 'answered'))),
  check (kind = 'intro' or ((status = 'answered') = (answered_at is not null))),
  check ((answer_body is null) = (answered_at is null))
);

comment on table public.qna_posts is '온라인문의 게시판 글. author_name, author_org 는 작성 시점 사본이다. 작성자 삭제는 deleted_at 표시(관리자만 봄), 관리자 비공개는 hidden_at, 개인정보 가리기는 redacted_at 과 original_title, original_body(관리자만 봄). 이용과 기타의 상태는 답변을 따른다. 3년 뒤 파기. RLS on, 정책 없음, service_role 전용.';

create table public.qna_attachments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid references public.qna_posts(id) on delete no action,
  owner_id uuid references public.profiles(id) on delete set null,
  path text not null unique,
  original_name text not null check (original_name <> ''),
  mime text not null check (mime in ('image/jpeg', 'image/png', 'application/pdf')),
  byte_size bigint not null check (byte_size > 0),
  detached_at timestamptz,
  discarded_at timestamptz,
  created_at timestamptz not null default now()
);

comment on table public.qna_attachments is '온라인문의 첨부(버킷 qna-attachments). post_id null 은 글 등록 전 대기 첨부다. detached_at 은 수정 때 뺀 첨부(행과 파일은 남고 관리자만 봄), discarded_at 은 등록 전 버림과 검사 거절(24시간 정리 크론이 파일을 다시 지우고 행을 지움). RLS on, 정책 없음, service_role 전용.';

create index qna_posts_created_at_idx on public.qna_posts (created_at);
create index qna_posts_author_created_at_idx on public.qna_posts (author_id, created_at);
create index qna_attachments_post_id_idx on public.qna_attachments (post_id);
create index qna_attachments_pending_created_at_idx on public.qna_attachments (created_at) where post_id is null;

alter table public.qna_posts enable row level security;
revoke all on table public.qna_posts from public, anon, authenticated;
grant all on table public.qna_posts to service_role;
revoke all on sequence public.qna_posts_number_seq from public, anon, authenticated;

alter table public.qna_attachments enable row level security;
revoke all on table public.qna_attachments from public, anon, authenticated;
grant all on table public.qna_attachments to service_role;

create or replace trigger trg_qa_admin_write_block before insert or delete or update on public.qna_posts for each statement execute function public.fn_block_qa_admin_write();
create or replace trigger trg_qa_admin_write_block before insert or delete or update on public.qna_attachments for each statement execute function public.fn_block_qa_admin_write();

-- 관리자 동작은 화면이 받은 updated_at 과 같을 때만 쓴다. 어느 경로로 쓰든 이 트리거가 값을 바꾼다.
create or replace function public.fn_qna_posts_touch_updated_at() returns trigger
  language plpgsql
  set search_path to ''
  as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

revoke all on function public.fn_qna_posts_touch_updated_at() from public, anon, authenticated;

create or replace trigger trg_qna_posts_updated_at before update on public.qna_posts for each row execute function public.fn_qna_posts_touch_updated_at();
