-- =====================================================================
-- 초대 수락(fn_activate_admin_member)은 상태가 실제로 바뀐 때만 접근 기록 한 줄을 남긴다(AUD-B)
--
-- 실행: 마이그레이션이 전부 적용된 스택에서
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f scripts/admin-activate-audit.spec.sql
--
-- 전체가 한 트랜잭션이고 마지막에 ROLLBACK 한다.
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

create function pg_temp.as_user(p_uid uuid) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', p_uid::text, true);
end $$;

create function pg_temp.mk_user(p_email text, p_member_type text) returns uuid
language plpgsql as $$
declare
  v_id uuid := gen_random_uuid();
begin
  insert into auth.users (
    id, instance_id, aud, role, email, encrypted_password,
    created_at, updated_at, raw_app_meta_data, raw_user_meta_data
  ) values (
    v_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
    p_email, 'x', now(), now(),
    '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb
  );
  insert into public.profiles (id, name, role, member_type, email, time_zone)
  values (v_id, p_email, 'user', p_member_type, p_email, 'Asia/Seoul')
  on conflict (id) do update
    set member_type = excluded.member_type, time_zone = excluded.time_zone;
  return v_id;
end $$;

create function pg_temp.mk_admin(p_email text, p_status text) returns uuid
language plpgsql as $$
declare
  v_id uuid := pg_temp.mk_user(p_email, 'student');
begin
  insert into public.admin_members (profile_id, status) values (v_id, p_status);
  return v_id;
end $$;

create temp table fx (k text primary key, v uuid) on commit drop;
insert into fx values
  ('invited', pg_temp.mk_admin('aud-b-invited@t.local', 'invited')),
  ('active', pg_temp.mk_admin('aud-b-active@t.local', 'active')),
  ('suspended', pg_temp.mk_admin('aud-b-suspended@t.local', 'suspended')),
  ('qa', pg_temp.mk_admin('aud-b-qa@t.local', 'invited'));

create function pg_temp.logs(p_who text) returns bigint
language sql as $$
  select count(*) from public.admin_access_logs
   where profile_id = (select v from fx where k = p_who) and meta ->> 'route' = 'fn_activate_admin_member'
$$;

select pg_temp.as_user((select v from fx where k = 'invited'));
select public.fn_activate_admin_member();
select pg_temp.expect_text('AUD-B 초대 수락 뒤 상태', (select status from public.admin_members where profile_id = (select v from fx where k = 'invited')), 'active');
select pg_temp.expect_text('AUD-B 초대 수락은 접근 기록 한 줄', pg_temp.logs('invited')::text, '1');
select pg_temp.expect_text('AUD-B 기록 필드',
  (select concat_ws('|', l.actor_email, l.actor_kind, l.action, l.resource_key, l.target_id = l.profile_id, l.reason,
      l.meta #>> '{before,status}', l.meta #>> '{after,status}', l.meta #>> '{target,email}', l.meta #>> '{target,name}')
     from public.admin_access_logs l where l.meta ->> 'route' = 'fn_activate_admin_member'
      and l.profile_id = (select v from fx where k = 'invited')),
  'aud-b-invited@t.local|hq|update|adminMembers|t|초대 수락|invited|active|aud-b-invited@t.local|aud-b-invited@t.local');

select public.fn_activate_admin_member();
select pg_temp.expect_text('AUD-B 두 번째 호출은 기록을 더하지 않는다', pg_temp.logs('invited')::text, '1');

select pg_temp.as_user((select v from fx where k = 'active'));
select public.fn_activate_admin_member();
select pg_temp.expect_text('AUD-B 이미 활성이면 기록이 없다', pg_temp.logs('active')::text, '0');

select pg_temp.as_user((select v from fx where k = 'suspended'));
select public.fn_activate_admin_member();
select pg_temp.expect_text('AUD-B 정지면 기록이 없다', pg_temp.logs('suspended')::text, '0');
select pg_temp.expect_text('AUD-B 정지는 되살아나지 않는다', (select status from public.admin_members where profile_id = (select v from fx where k = 'suspended')), 'suspended');

-- QA 계정은 초대 수락으로 활성이 되는 순간부터 쓰기가 막힌다(WC104).
insert into public.qa_accounts (profile_id) select v from fx where k = 'qa';
insert into public.app_settings (key, value) values ('qa_account_guard_enabled', 'true'::jsonb)
  on conflict (key) do update set value = 'true'::jsonb;
select pg_temp.as_user((select v from fx where k = 'qa'));
do $$
declare v_state text;
begin
  begin
    perform public.fn_activate_admin_member();
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate;
    if v_state <> 'WC104' then raise exception '[FAIL] AUD-B QA 계정: sqlstate %, want WC104', v_state; end if;
    raise notice '[PASS] AUD-B QA 계정은 WC104 로 막힌다';
    return;
  end;
  raise exception '[FAIL] AUD-B QA 계정: 예외가 나지 않았다';
end $$;

rollback;
