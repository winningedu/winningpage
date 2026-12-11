-- =====================================================================
-- 코드 발행 쿠폰의 무작위 코드(CPN-05 1, 2, 3, 4)
--
-- 실행: 마이그레이션이 전부 적용된 스택에서
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f scripts/coupon-code.spec.sql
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

create function pg_temp.expect_check(t text, p_sql text) returns void
language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when check_violation then
    raise notice '[PASS] %', t;
    return;
  end;
  raise exception '[FAIL] %: 저장됐다', t;
end $$;

create function pg_temp.codes(p_slug text) returns text
language sql as $$
  select format('%s %s', count(cc.code), count(distinct cc.code))
    from public.coupons c
    left join public.coupon_codes cc on cc.coupon_id = c.id
   where c.slug = p_slug
$$;

-- 임시저장은 코드를 만들지 않고, 등록하면 발행 수량만큼 만든다.
insert into public.coupons (title, discount_amount, slug, grant_type, code_shape, max_redemptions, max_uses_per_user, is_draft, is_active)
values ('cd-draft', 1000, 'cd-draft', 'auto', 'random', 5, null, true, false);
select pg_temp.expect_text('CPN-05#1.5 임시저장은 코드를 만들지 않는다', pg_temp.codes('cd-draft'), '0 0');

update public.coupons set is_draft = false, is_active = true where slug = 'cd-draft';
select pg_temp.expect_text('CPN-05#1.5 CPN-05#2.3 등록하면 발행 수량만큼 서로 다른 코드를 만든다', pg_temp.codes('cd-draft'), '5 5');

insert into public.coupons (title, discount_amount, slug, grant_type, code_shape, max_redemptions, max_uses_per_user)
values ('cd-new', 1000, 'cd-new', 'auto', 'random', 300, null);
select pg_temp.expect_text('CPN-05#2.3 바로 등록해도 만든다', pg_temp.codes('cd-new'), '300 300');
select pg_temp.expect_text('CPN-05#2.3 코드는 헷갈리는 글자 없는 영문과 숫자 16자리다',
  (select count(*)::text from public.coupon_codes cc join public.coupons c on c.id = cc.coupon_id
    where c.slug = 'cd-new' and cc.code !~ '^[2-9A-HJ-NP-Z]{4}(-[2-9A-HJ-NP-Z]{4}){3}$'), '0');

update public.coupons set title = 'cd-new 2' where slug = 'cd-new';
select pg_temp.expect_text('CPN-05#1.5 등록 뒤에 고쳐도 코드를 더 만들지 않는다', pg_temp.codes('cd-new'), '300 300');

insert into public.coupons (title, discount_amount, slug, grant_type, code, max_redemptions)
values ('cd-shared', 1000, 'cd-shared', 'auto', 'CDSHARED', 10);
select pg_temp.expect_text('모양이 없는 쿠폰은 코드를 만들지 않는다', pg_temp.codes('cd-shared'), '0 0');

select pg_temp.expect_check('등록한 쿠폰의 발행 수량은 바꾸지 못한다',
  $q$update public.coupons set max_redemptions = 6 where slug = 'cd-draft'$q$);
select pg_temp.expect_check('등록한 쿠폰은 임시저장으로 되돌리지 못한다',
  $q$update public.coupons set is_draft = true, is_active = false where slug = 'cd-draft'$q$);
select pg_temp.expect_check('등록한 쿠폰의 코드 모양은 바꾸지 못한다',
  $q$update public.coupons set code_shape = null where slug = 'cd-draft'$q$);
select pg_temp.expect_check('등록하지 않은 쿠폰을 무작위 코드로 바꾸지 못한다',
  $q$update public.coupons set code_shape = 'random', code = null where slug = 'cd-shared'$q$);

select pg_temp.expect_check('발행 수량 없이 등록하지 못한다',
  $q$insert into public.coupons (title, discount_amount, slug, grant_type, code_shape, max_uses_per_user)
     values ('x', 1000, 'cd-x', 'auto', 'random', null)$q$);
select pg_temp.expect_check('코드가 10000개를 넘지 못한다',
  $q$insert into public.coupons (title, discount_amount, slug, grant_type, code_shape, max_redemptions, max_uses_per_user)
     values ('x', 1000, 'cd-x', 'auto', 'random', 10001, null)$q$);
select pg_temp.expect_check('공용 코드 칸과 함께 쓰지 못한다',
  $q$insert into public.coupons (title, discount_amount, slug, grant_type, code, code_shape, max_redemptions, max_uses_per_user)
     values ('x', 1000, 'cd-x', 'auto', 'XCODE', 'random', 1, null)$q$);
select pg_temp.expect_check('지급형과 함께 쓰지 못한다',
  $q$insert into public.coupons (title, discount_amount, slug, grant_type, code_shape, max_redemptions)
     values ('x', 1000, 'cd-x', 'granted', 'random', 1)$q$);

select pg_temp.expect_text('코드 표는 브라우저 역할이 읽지 못한다',
  format('%s %s',
    has_table_privilege('anon', 'public.coupon_codes', 'select'),
    has_table_privilege('authenticated', 'public.coupon_codes', 'select')), 'f f');

rollback;
