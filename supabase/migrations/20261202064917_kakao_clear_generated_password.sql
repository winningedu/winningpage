-- createUser 에 password 를 주지 않으면 Auth(GoTrue)가 아무도 모르는 무작위 비밀번호를 만들어 encrypted_password 에 넣는다.
-- 카카오 연결이 있는 회원의 그 값을 비워 "비밀번호 없음"(빈 문자열)으로 돌린다. 연결 행이 없는 회원은 건드리지 않는다.
create or replace function public.fn_kakao_clear_generated_password(p_user_id uuid) returns boolean
  language sql security definer
  set search_path to ''
  as $$
  with cleared as (
    update auth.users u set encrypted_password = ''
    where u.id = p_user_id
      and exists (select 1 from public.kakao_links k where k.user_id = p_user_id)
    returning 1
  )
  select exists (select 1 from cleared);
$$;

revoke all on function public.fn_kakao_clear_generated_password(uuid) from public, anon, authenticated;
grant execute on function public.fn_kakao_clear_generated_password(uuid) to service_role;
