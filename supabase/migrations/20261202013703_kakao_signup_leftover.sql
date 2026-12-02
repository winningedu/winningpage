-- 카카오 가입이 지워도 되는 이메일 가입 잔여물인지 정한다(카카오 로그인 K1 보안 검토 BLOCK 1).
-- check_email_signup_state 의 resumable_* 는 "회원 유형이 있는 프로필이 없다"는 뜻일 뿐이라, 관리자 초대 계정(회원 유형 없는 프로필)도 들어온다.
-- 이 함수가 auth.users 행을 잠그고 관리자, 선생님, 가입을 마친 프로필, 기본값(user)이 아닌 role 중 하나라도 있으면 refused 를 준다.
-- 서버는 ok 일 때만 그 Auth 사용자를 지우고, refused 면 그 이메일로 카카오 가입을 열지 않는다.

create or replace function public.fn_kakao_signup_leftover(p_email text) returns jsonb
  language plpgsql security definer
  set search_path to ''
  as $$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
  v_user_id uuid;
begin
  if v_email = '' then
    return jsonb_build_object('outcome', 'none');
  end if;

  select u.id into v_user_id from auth.users u where lower(trim(u.email)) = v_email order by u.created_at limit 1 for update;

  if v_user_id is null then
    return jsonb_build_object('outcome', 'none');
  end if;

  if exists (select 1 from public.admin_members m where m.profile_id = v_user_id)
     or exists (select 1 from public.teachers t where t.profile_id = v_user_id)
     or exists (select 1 from public.profiles p where p.id = v_user_id and (p.member_type is not null or p.role <> 'user'))
     or exists (select 1 from public.profiles p where lower(trim(p.email)) = v_email and p.member_type is not null)
  then
    return jsonb_build_object('outcome', 'refused');
  end if;

  return jsonb_build_object('outcome', 'ok', 'user_id', v_user_id);
end;
$$;

revoke all on function public.fn_kakao_signup_leftover(text) from public, anon, authenticated;
grant execute on function public.fn_kakao_signup_leftover(text) to service_role;
