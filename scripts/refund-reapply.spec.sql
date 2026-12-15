-- =====================================================================
-- 자동 취소 실패 신청을 다시 신청하면 실제로 다시 신청한 사람이 신청자로 남는다
--   fn_reapply_system_refund 는 반려된 시스템 신청을 학생이나 그 학부모가 다시 신청하게 한다.
--   새 신청의 requested_by 와 user_id 는 옛 행이 아니라 호출한 사람이다.
--
-- 실행: 마이그레이션이 전부 적용된 스택에서
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f scripts/refund-reapply.spec.sql
--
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

-- 학부모 P, 학생 S.
select pg_temp.mk_user('00000000-0000-0000-0000-00000000a001', 'ra-parent@t.local', 'parent');
select pg_temp.mk_user('00000000-0000-0000-0000-00000000a002', 'ra-student@t.local', 'student');

insert into public.parent_child_links (parent_id, student_id, status, responded_at)
values ('00000000-0000-0000-0000-00000000a001', '00000000-0000-0000-0000-00000000a002', 'approved', now());

-- 학생이 결제한 주문(학부모는 동의만 했다)이 늦게 온 결제로 시스템 신청을 만들고, 그 신청을 관리자가 반려한 상태.
create function pg_temp.mk_rejected_system(p_order_id text) returns bigint
language plpgsql as $$
declare v_id bigint;
begin
  insert into public.orders (
    id, user_id, status, order_name, list_amount, discount_amount, amount, customer_email,
    paid_at, student_profile_id, parent_profile_id,
    approval_status, requested_at, responded_at,
    approval_method, consented_by, consented_at
  ) values (
    p_order_id, '00000000-0000-0000-0000-00000000a002', 'canceled', p_order_id, 40000, 0, 40000, 'ra-spec@test.local',
    now(), '00000000-0000-0000-0000-00000000a002', '00000000-0000-0000-0000-00000000a001',
    'approved', now(), now(),
    'consent_only', '00000000-0000-0000-0000-00000000a001', now()
  );
  update public.orders set approval_status = 'rejected', reject_reason = '거절' where id = p_order_id;
  select r.id into v_id from public.fn_open_auto_cancel_refund(
    p_order_id, 'virtual_account_deposit', now(), '가상계좌', 'pk-' || p_order_id, '{}'::jsonb) r;
  update public.refund_requests set status = 'rejected', reject_reason = '계좌 확인 안 됨' where id = v_id;
  return v_id;
end $$;

create temp table ra (k text, id bigint);
grant select, insert on ra to authenticated;
insert into ra values
  ('old-p', pg_temp.mk_rejected_system('ra-order-p')),
  ('old-s', pg_temp.mk_rejected_system('ra-order-s'));

select pg_temp.expect_text('전제: 옛 신청은 학생이 신청한 것으로 남아 있다',
  (select r.requested_by::text from public.refund_requests r where r.id = (select id from ra where k = 'old-p')),
  '00000000-0000-0000-0000-00000000a002');

-- 학부모가 다시 신청한다.
select pg_temp.as_user('00000000-0000-0000-0000-00000000a001');
set local role authenticated;
insert into ra select 'new-p', public.fn_reapply_system_refund((select id from ra where k = 'old-p'));
reset role;

select pg_temp.expect_text('학부모가 다시 신청하면 requested_by 는 학부모다',
  (select r.requested_by::text from public.refund_requests r where r.id = (select id from ra where k = 'new-p')),
  '00000000-0000-0000-0000-00000000a001');
select pg_temp.expect_text('학부모가 다시 신청하면 user_id 도 학부모다(user_id 는 requested_by 와 같아야 한다)',
  (select r.user_id::text from public.refund_requests r where r.id = (select id from ra where k = 'new-p')),
  '00000000-0000-0000-0000-00000000a001');

-- 학생이 다시 신청한다.
select pg_temp.as_user('00000000-0000-0000-0000-00000000a002');
set local role authenticated;
insert into ra select 'new-s', public.fn_reapply_system_refund((select id from ra where k = 'old-s'));
reset role;

select pg_temp.expect_text('학생이 다시 신청하면 requested_by 는 학생이다',
  (select r.requested_by::text from public.refund_requests r where r.id = (select id from ra where k = 'new-s')),
  '00000000-0000-0000-0000-00000000a002');

do $$ begin raise notice '=== refund-reapply.spec: 전체 통과 ==='; end $$;

rollback;
