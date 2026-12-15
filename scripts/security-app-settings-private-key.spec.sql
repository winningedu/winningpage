-- =====================================================================
-- app_settings 비공개 키 SQL 스펙
--   consult_alert_recipient_ids(문의 알림 받을 직원 id 목록)는 anon 과 일반 로그인 사용자가 읽지 못한다.
--   다른 키(signup_enabled)는 그대로 읽힌다. service_role 은 둘 다 읽는다.
--
-- 실행: psql "$db_url" -v ON_ERROR_STOP=1 -f scripts/security-app-settings-private-key.spec.sql
-- 전체가 한 트랜잭션이고 마지막에 ROLLBACK 한다. 단언 실패는 예외로 터진다.
-- =====================================================================
begin;

create function pg_temp.expect_text(t text, got text, want text) returns void
language plpgsql as $$
begin
  if got is distinct from want then
    raise exception '[FAIL] %: got %, want %', t, got, want;
  end if;
  raise notice '[PASS] % = %', t, want;
end $$;

grant execute on function pg_temp.expect_text(text, text, text) to public;

insert into public.app_settings (key, value)
values ('consult_alert_recipient_ids', '[]'::jsonb), ('signup_enabled', 'true'::jsonb)
on conflict (key) do update set value = excluded.value;

create function pg_temp.mk_member(p_email text) returns uuid
language plpgsql as $$
declare
  v_id uuid := gen_random_uuid();
begin
  insert into auth.users (
    id, instance_id, aud, role, email, encrypted_password,
    created_at, updated_at, raw_app_meta_data, raw_user_meta_data
  ) values (
    v_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
    p_email, '', now(), now(),
    '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb
  );
  insert into public.profiles (id, name, role, email, member_type, time_zone)
  values (v_id, p_email, 'user', p_email, 'student', 'Asia/Seoul');
  return v_id;
end $$;

select set_config('spec.member', pg_temp.mk_member('app-settings-spec@example.com')::text, true);

-- anon
set local role anon;
select pg_temp.expect_text('anon 은 알림 수신자 키를 못 읽는다',
  (select count(*)::text from public.app_settings where key = 'consult_alert_recipient_ids'), '0');
select pg_temp.expect_text('anon 은 signup_enabled 를 읽는다',
  (select count(*)::text from public.app_settings where key = 'signup_enabled'), '1');
reset role;

-- authenticated (일반 회원)
select set_config('request.jwt.claim.sub', current_setting('spec.member'), true);
select set_config('request.jwt.claim.role', 'authenticated', true);
set local role authenticated;
select pg_temp.expect_text('authenticated 는 알림 수신자 키를 못 읽는다',
  (select count(*)::text from public.app_settings where key = 'consult_alert_recipient_ids'), '0');
select pg_temp.expect_text('authenticated 는 signup_enabled 를 읽는다',
  (select count(*)::text from public.app_settings where key = 'signup_enabled'), '1');
reset role;

-- service_role
set local role service_role;
select pg_temp.expect_text('service_role 은 알림 수신자 키를 읽는다',
  (select count(*)::text from public.app_settings where key = 'consult_alert_recipient_ids'), '1');
select pg_temp.expect_text('service_role 은 signup_enabled 를 읽는다',
  (select count(*)::text from public.app_settings where key = 'signup_enabled'), '1');
reset role;

rollback;
