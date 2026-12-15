-- =====================================================================
-- 관리자 권한 단계 SQL 스펙 (REV-01#18 다운로드는 조회와 따로 막는다)
-- view < download < edit. none 은 무엇을 갖고 있든 잠근다.
--
-- 실행: 마이그레이션이 전부 적용된 스택에서
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f scripts/security-admin-permission-levels.spec.sql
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

create function pg_temp.mk_user(p_email text) returns uuid language plpgsql as $$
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
  insert into public.profiles (id, name, role, email, time_zone)
  values (v_id, p_email, 'user', p_email, 'Asia/Seoul')
  on conflict (id) do nothing;
  return v_id;
end $$;

create temp table fx (k text primary key, v uuid);
insert into fx values
  ('admin', pg_temp.mk_user('lv-admin@t.local')),
  ('role', gen_random_uuid());
create function pg_temp.fx(p_k text) returns uuid language sql as $$ select v from fx where k = p_k $$;

insert into public.admin_resources (key, group_title, label, sort_order, is_active)
  values ('lvMenu', '시험', '시험 메뉴', 999, true),
         ('teacherConsoleProxy', '서비스 관리', '교사 콘솔 대리 접속', 603, true)
  on conflict (key) do nothing;
insert into public.admin_roles (id, name) values (pg_temp.fx('role'), 'lv-role');
insert into public.admin_members (profile_id, role_id, status)
  values (pg_temp.fx('admin'), pg_temp.fx('role'), 'active');

-- 묶음 권한과 개별 권한을 갈아 끼운다. null 은 그 쪽에 항목이 없다는 뜻이다.
create function pg_temp.grant_levels(p_key text, p_role text, p_member text) returns void
language plpgsql as $$
begin
  delete from public.admin_role_permissions where role_id = pg_temp.fx('role') and resource_key = p_key;
  delete from public.admin_member_permissions where profile_id = pg_temp.fx('admin') and resource_key = p_key;
  if p_role is not null then
    insert into public.admin_role_permissions (role_id, resource_key, level)
      values (pg_temp.fx('role'), p_key, p_role);
  end if;
  if p_member is not null then
    insert into public.admin_member_permissions (profile_id, resource_key, level)
      values (pg_temp.fx('admin'), p_key, p_member);
  end if;
end $$;

create function pg_temp.effective(p_key text) returns text language sql as $$
  select coalesce((select level from public.fn_admin_effective_permissions(pg_temp.fx('admin'))
                    where resource_key = p_key), '-')
$$;

-- view, download, edit 요구를 채우는지 "t/f/f" 모양으로 본다.
create function pg_temp.can_s(p_key text) returns text language sql as $$
  select concat_ws('/', public.fn_admin_can(p_key, 'view'),
                   public.fn_admin_can(p_key, 'download'),
                   public.fn_admin_can(p_key, 'edit'))
$$;

select set_config('request.jwt.claims',
  json_build_object('sub', pg_temp.fx('admin'), 'role', 'authenticated')::text, true);

select pg_temp.grant_levels('lvMenu', 'download', null);
select pg_temp.expect_text('묶음의 download 를 저장하고 그대로 판정한다', pg_temp.effective('lvMenu'), 'download');
select pg_temp.expect_text('download 는 조회와 다운로드를 채우고 수정은 못 채운다', pg_temp.can_s('lvMenu'), 't/t/f');

select pg_temp.grant_levels('lvMenu', 'view', null);
select pg_temp.expect_text('view 는 다운로드를 못 채운다', pg_temp.can_s('lvMenu'), 't/f/f');

select pg_temp.grant_levels('lvMenu', 'view', 'download');
select pg_temp.expect_text('view 와 download 중 높은 download', pg_temp.effective('lvMenu'), 'download');
select pg_temp.grant_levels('lvMenu', 'edit', 'download');
select pg_temp.expect_text('download 와 edit 중 높은 edit', pg_temp.effective('lvMenu'), 'edit');
select pg_temp.expect_text('edit 는 다운로드를 포함한다', pg_temp.can_s('lvMenu'), 't/t/t');

select pg_temp.grant_levels('lvMenu', 'none', 'download');
select pg_temp.expect_text('none 은 download 보다 앞선다', pg_temp.effective('lvMenu'), 'none');
select pg_temp.expect_text('none 은 아무것도 못 채운다', pg_temp.can_s('lvMenu'), 'f/f/f');

-- 읽기 전용 대행: download 권한은 view 를 포함하므로 대행이고, 다른 사유는 edit 가 있어야 한다.
insert into public.tenants (code, name, region, org_type, tier, time_zone, school_year)
  values ('T7DDDDDD', 'lv', '서울', '학교', 'B', 'Asia/Seoul', public.fn_school_year(now(), 'Asia/Seoul')); -- tz-literal-ok: 테스트 기관의 시간대
create function pg_temp.actor_kind() returns text language sql as $$
  select kind from public.fn_console_actor(pg_temp.fx('admin'))
$$;
select pg_temp.grant_levels('teacherConsoleProxy', null, 'download');
select public.fn_proxy_start(pg_temp.fx('admin'),
  (select id from public.tenants where code = 'T7DDDDDD'), 'read_only');
select pg_temp.expect_text('download 권한의 읽기 전용 대행은 hq_proxy', pg_temp.actor_kind(), 'hq_proxy');
select public.fn_proxy_start(pg_temp.fx('admin'),
  (select id from public.tenants where code = 'T7DDDDDD'), 'roster_proxy');
select pg_temp.expect_text('download 권한의 쓰기 대행은 none', pg_temp.actor_kind(), 'none');

rollback;
