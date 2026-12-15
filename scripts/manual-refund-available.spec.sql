-- =====================================================================
-- 수동처리 가능 여부 SQL 스펙: fn_manual_refund_available (REV-01#17)
--
-- 실행: 마이그레이션이 전부 적용된 스택에서
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f scripts/manual-refund-available.spec.sql
--
-- 전체가 한 트랜잭션이고 마지막에 ROLLBACK 한다. 어떤 데이터도 남기지 않는다.
-- =====================================================================
begin;

create function pg_temp.expect_bool(t text, got boolean, want boolean) returns void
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

create function pg_temp.mk_user(p_id uuid, p_email text, p_member_type text) returns void
language plpgsql as $$
begin
  insert into auth.users (
    id, instance_id, aud, role, email, encrypted_password,
    created_at, updated_at, raw_app_meta_data, raw_user_meta_data
  ) values (
    p_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
    p_email, 'x', now(), now(),
    '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb
  );
  insert into public.profiles (id, name, role, member_type, email, time_zone)
  values (p_id, p_email, 'user', p_member_type, p_email, 'Asia/Seoul')
  on conflict (id) do update
    set role = excluded.role, member_type = excluded.member_type, name = excluded.name;
end $$;

select pg_temp.mk_user('00000000-0000-0000-0000-00000000f001', 'mra-parent@t.local', 'parent');
select pg_temp.mk_user('00000000-0000-0000-0000-00000000f002', 'mra-student@t.local', 'student');
select pg_temp.mk_user('00000000-0000-0000-0000-00000000f004', 'mra-admin@t.local', 'teacher');

insert into public.parent_child_links (parent_id, student_id, status, responded_at)
values ('00000000-0000-0000-0000-00000000f001', '00000000-0000-0000-0000-00000000f002', 'approved', now());

insert into public.admin_resources (key, group_title, label)
values ('salesAdjust', 'mra-spec', '매출조정/매출취소')
on conflict (key) do nothing;
insert into public.admin_members (profile_id, status)
values ('00000000-0000-0000-0000-00000000f004', 'active');
insert into public.admin_member_permissions (profile_id, resource_key, level)
values ('00000000-0000-0000-0000-00000000f004', 'salesAdjust', 'edit');

create function pg_temp.mk_order(p_id text, p_list integer) returns void
language plpgsql as $$
begin
  insert into public.orders (
    id, user_id, status, order_name, list_amount, discount_amount, amount, customer_email,
    paid_at, student_profile_id, parent_profile_id,
    approval_status, requested_at, responded_at, approval_method, raw
  ) values (
    p_id, '00000000-0000-0000-0000-00000000f001', 'paid', p_id, p_list, 0, p_list,
    'mra-spec@test.local', now(),
    '00000000-0000-0000-0000-00000000f002', '00000000-0000-0000-0000-00000000f001',
    'approved', now(), now(), 'parent_pays', '{"card":{"approveNo":"AP-1"}}'::jsonb
  );
  insert into public.order_items (order_id, service_key, name, list_price, price, quantity)
  values (p_id, 'goal', p_id, p_list, p_list, 1);
end $$;

-- REV-01#17.1 - 매출취소는 결제사에 취소를 보내지 않으므로 취소한 주문의 돈은 그대로 있고 수동처리로 돌려줄 수 있다.
select pg_temp.mk_order('mra-cancel', 50000);
select pg_temp.expect_bool('결제가 끝난 주문에는 수동처리가 있다',
  public.fn_manual_refund_available('mra-cancel'), true);

select pg_temp.as_user('00000000-0000-0000-0000-00000000f004');
select public.fn_cancel_sale('mra-cancel', '업무실수', '중복 등록', null, false);
select pg_temp.expect_bool('매출취소한 주문에도 수동처리가 있다',
  public.fn_manual_refund_available('mra-cancel'), true);
select pg_temp.expect_bool('매출취소는 주문의 결제 상태를 바꾸지 않는다(결제사 취소를 보내지 않는다)',
  (select o.status = 'paid' from public.orders o where o.id = 'mra-cancel'), true);

rollback;
