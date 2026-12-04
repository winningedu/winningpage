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

-- 글 등록 한 트랜잭션(service_role 전용). 회원마다 잠그고, 최근 1시간 글(삭제 글 포함)이 이미 5건이면 WC111.
-- 글을 넣고 대기 첨부를 붙인다. 붙일 수 있는 것은 그 회원의 것, 아직 글에 안 붙은 것, 버리지 않은 것, 23시간 안의 것이다
-- (24시간 정리 크론과 겹치지 않는다). 붙은 수가 목록 길이와 다르면 WC112. 붙인 뒤 글의 첨부가 5개 또는 합계 30MB(31457280 바이트,
-- shared/qna/uploads.ts 와 같은 값)를 넘으면 WC113. 예외가 나면 글도 연결도 남지 않는다. 상태는 도입이면 received, 아니면 waiting.
create or replace function public.fn_qna_create_post(p_author_id uuid, p_author_name text, p_author_org text, p_kind text, p_title text, p_body text, p_is_secret boolean, p_org_name text, p_org_type text, p_contact_name text, p_expected_users integer, p_attachment_ids uuid[]) returns public.qna_posts
  language plpgsql security definer
  set search_path to ''
  as $$
declare
  v_ids uuid[] := coalesce(p_attachment_ids, '{}'::uuid[]);
  v_post public.qna_posts;
  v_count integer;
  v_linked integer;
  v_bytes bigint;
begin
  if p_author_id is null then
    raise exception 'author required' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('qna_post:' || p_author_id::text, 0));

  select count(*) into v_count from public.qna_posts p
   where p.author_id = p_author_id and p.created_at > now() - interval '1 hour';
  if v_count >= 5 then
    raise exception 'qna_post_rate_limited' using errcode = 'WC111';
  end if;

  insert into public.qna_posts (author_id, author_name, author_org, kind, org_name, org_type, contact_name, expected_users, title, body, is_secret, status)
  values (p_author_id, p_author_name, p_author_org, p_kind, p_org_name, p_org_type, p_contact_name, p_expected_users, p_title, p_body, p_is_secret, case when p_kind = 'intro' then 'received' else 'waiting' end)
  returning * into v_post;

  update public.qna_attachments a set post_id = v_post.id
   where a.id = any(v_ids) and a.owner_id = p_author_id and a.post_id is null and a.discarded_at is null and a.created_at > now() - interval '23 hours';
  get diagnostics v_linked = row_count;
  if v_linked <> cardinality(v_ids) then
    raise exception 'qna_attachment_invalid' using errcode = 'WC112';
  end if;

  select count(*), coalesce(sum(a.byte_size), 0) into v_count, v_bytes from public.qna_attachments a
   where a.post_id = v_post.id and a.detached_at is null;
  if v_count > 5 or v_bytes > 31457280 then
    raise exception 'qna_attachment_limit' using errcode = 'WC113';
  end if;

  return v_post;
end;
$$;

comment on function public.fn_qna_create_post(uuid, text, text, text, text, text, boolean, text, text, text, integer, uuid[]) is '온라인문의 글 등록(service_role 전용). 회원별 잠금, 최근 1시간 5건이면 WC111, 첨부 연결 수 불일치 WC112, 연결 뒤 5개 30MB 초과 WC113, 작성자 없음 22023. 한 트랜잭션이라 실패하면 아무것도 남지 않는다.';

revoke all on function public.fn_qna_create_post(uuid, text, text, text, text, text, boolean, text, text, text, integer, uuid[]) from public, anon, authenticated;
grant execute on function public.fn_qna_create_post(uuid, text, text, text, text, text, boolean, text, text, text, integer, uuid[]) to service_role;

-- 작성자 글 수정 한 트랜잭션(service_role 전용). p_attachment_ids 는 수정 뒤 남을 첨부 전체 목록이다. kind 는 바꾸지 않는다.
-- (1) 본인 글이고 답변 전, 삭제 전, 가리기 전, 상태가 waiting 또는 received 일 때만 고친다. 0행이면 WC114(라우트가 한 번 읽어 404, 409 를 가른다).
-- (2) 목록에 없는 붙은 첨부에 detached_at 을 찍는다(행과 파일은 남는다).
-- (3) 목록 중 이 글에 아직 안 붙은 id 를 등록과 같은 조건으로 붙인다. 수가 다르면 WC112(뺀 첨부, 다른 글 첨부도 여기서 걸린다).
-- (4) 붙은 첨부가 5개 또는 합계 30MB 를 넘으면 WC113.
create or replace function public.fn_qna_update_post(p_post_id uuid, p_author_id uuid, p_title text, p_body text, p_is_secret boolean, p_org_name text, p_org_type text, p_contact_name text, p_expected_users integer, p_attachment_ids uuid[]) returns public.qna_posts
  language plpgsql security definer
  set search_path to ''
  as $$
declare
  v_ids uuid[] := coalesce(p_attachment_ids, '{}'::uuid[]);
  v_post public.qna_posts;
  v_expected integer;
  v_linked integer;
  v_count integer;
  v_bytes bigint;
begin
  update public.qna_posts p
     set title = p_title, body = p_body, is_secret = p_is_secret, org_name = p_org_name, org_type = p_org_type, contact_name = p_contact_name, expected_users = p_expected_users
   where p.id = p_post_id and p.author_id = p_author_id and p.answered_at is null and p.deleted_at is null and p.redacted_at is null and p.status in ('waiting', 'received')
  returning * into v_post;
  if not found then
    raise exception 'qna_post_not_editable' using errcode = 'WC114';
  end if;

  update public.qna_attachments a set detached_at = now()
   where a.post_id = p_post_id and a.detached_at is null and a.id <> all(v_ids);

  select count(*) into v_expected from unnest(v_ids) as u(id)
   where not exists (select 1 from public.qna_attachments a where a.id = u.id and a.post_id = p_post_id and a.detached_at is null);

  update public.qna_attachments a set post_id = p_post_id
   where a.id = any(v_ids) and a.owner_id = p_author_id and a.post_id is null and a.discarded_at is null and a.created_at > now() - interval '23 hours';
  get diagnostics v_linked = row_count;
  if v_linked <> v_expected then
    raise exception 'qna_attachment_invalid' using errcode = 'WC112';
  end if;

  select count(*), coalesce(sum(a.byte_size), 0) into v_count, v_bytes from public.qna_attachments a
   where a.post_id = p_post_id and a.detached_at is null;
  if v_count > 5 or v_bytes > 31457280 then
    raise exception 'qna_attachment_limit' using errcode = 'WC113';
  end if;

  return v_post;
end;
$$;

comment on function public.fn_qna_update_post(uuid, uuid, text, text, boolean, text, text, text, integer, uuid[]) is '온라인문의 작성자 글 수정(service_role 전용). p_attachment_ids 는 남을 첨부 전체. 고칠 수 없는 글 WC114, 첨부 연결 수 불일치 WC112, 5개 30MB 초과 WC113. 한 트랜잭션이라 실패하면 아무것도 바뀌지 않는다.';

revoke all on function public.fn_qna_update_post(uuid, uuid, text, text, boolean, text, text, text, integer, uuid[]) from public, anon, authenticated;
grant execute on function public.fn_qna_update_post(uuid, uuid, text, text, boolean, text, text, text, integer, uuid[]) to service_role;
