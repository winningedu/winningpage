-- 카카오 로그인 연결 표와 비밀번호 유무 함수. 카카오 OAuth 는 우리 서버(api/_routes/auth/kakao/)가 처리하고 Supabase 카카오 provider 는 쓰지 않는다.
-- 카카오 회원번호(kakao_id)로만 회원을 찾는다(이메일, 휴대폰으로 찾지 않는다). 회원 하나에 카카오 하나, 카카오 하나에 회원 하나다.
-- 서버 전용 표다: RLS 를 켜고 정책을 두지 않으며 service_role 만 접근한다. 회원(auth.users)이 지워지면 연결도 지워진다.
-- 한 문장을 한 줄에 쓴다 (supabase/grants/functionGrants.test.ts 가 줄 단위로 읽는다).

create table public.kakao_links (
  user_id uuid primary key references auth.users(id) on delete cascade,
  kakao_id bigint not null unique,
  created_at timestamptz not null default now()
);

alter table public.kakao_links enable row level security;
revoke all on table public.kakao_links from public, anon, authenticated;
grant all on table public.kakao_links to service_role;

create or replace trigger trg_qa_admin_write_block before insert or delete or update on public.kakao_links for each statement execute function public.fn_block_qa_admin_write();

-- 카카오로만 가입한 회원은 비밀번호가 없다(createUser 에 password 를 주지 않는다). 마이페이지가 비밀번호, 이메일 변경과 카카오 연결 해제를 막는 데 쓴다.
create or replace function public.fn_user_has_password(p_user_id uuid) returns boolean
  language sql stable security definer
  set search_path to ''
  as $$
  select coalesce((select coalesce(u.encrypted_password, '') <> '' from auth.users u where u.id = p_user_id), false);
$$;

revoke all on function public.fn_user_has_password(uuid) from public, anon, authenticated;
grant execute on function public.fn_user_has_password(uuid) to service_role;
