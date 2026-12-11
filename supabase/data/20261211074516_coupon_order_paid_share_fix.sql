-- 쿠폰 주문 3건의 구성별 결제액(program_access_grants.paid_amount)을 쿠폰 뒤 실제 결제액의 몫으로 고친다.
-- 목적: 옛 부여 함수는 판매가를 개별 정가 비율로 나눠 쿠폰 할인이 빠지지 않았다. 구성 몫의 합이 실제 결제액보다
--       5,000원 많아 관리자 화면(회원 상세, 본사 현황)의 납부액이 틀린다. 몫은 fn_order_paid_split(20261211035638)이
--       정하고 환불 산정(fn_refund_quote, 20261211053656)과 같은 값이다. 손으로 계산한 값은 쓰지 않는다.
-- 산 때의 조건: 세 주문의 목표관리 줄(goal-1m, goal-3m, goal-12m)은 결제 때 단일 상품이었고, 2026-10-21
--       busan-oct-goal-gift-data.sql 이 뒤에 번들(target 개별 정가 25,000, 67,500, 180,000)로 바꿨다. 스냅숏이 없으면
--       함수가 지금 번들 정가로 줄 가중치를 잡아 산 때의 정가(order_items.list_price)와 다른 몫이 나온다. 그래서 먼저
--       이 줄의 entitlement_snapshot 을 산 때의 조건으로 채운다(PRD-04#5.10, 소유자 결정 2026-12-11 "B").
--       증정 부여가 있는 줄은 지금 구성을 두고 정가 있는 구성 하나의 정가만 주문 줄 정가로 바꾼다(증정은 그대로 0원).
--       증정 부여가 없는 줄은 단일 상품으로 남아 있으므로 components 를 null 로 둔다.
-- 근거: implementation-plan.md 5절 P4 결정(소유자 2026-12-11 "새 주문만 + 쿠폰 3건 보정"), 정본 REV 202, 462줄, 약관 제33조의3.
-- 대상 DB: Winning prod. 세 주문은 Winning prod 에만 있다. dev 와 Schoolmentor prod 에서는 대상이 없어 아무것도 바꾸지 않는다.
-- 멱등: 스냅숏은 비어 있는 줄만 채우고, 결제액은 값이 다른 행만 고친다. 다시 실행하면 둘 다 0행이다.
-- 안전 가드(하나라도 걸리면 raise 하고 전부 롤백): 번들 줄의 정가 있는 구성이 하나가 아니다, 줄의 결제 부여가 상품 하나나
--       구성 전부와 맞지 않는다, 스냅숏 뒤 몫 묶음과 결제 부여 묶음이 다르다, 같은 구성의 결제 부여가 여러 행이다,
--       몫 합이 실제 결제액보다 작다.

begin;

create temporary table coupon_fix_orders (order_id text primary key) on commit drop;
insert into coupon_fix_orders values
  ('order_1787041710368_42a9c30a'),  -- 2026-08-18
  ('order_1787099369740_36ad8247'),  -- 2026-08-20 QA
  ('order_1787381255090_84fd2f26');  -- 2026-08-22

-- 1. 스냅숏이 없는 번들 줄의 산 때 조건을 정한다.
create temporary table coupon_fix_lines on commit drop as
select oi.id as order_item_id, oi.list_price, p.program_key, t.terms,
       (select count(*) from jsonb_array_elements(t.terms -> 'components') c
         where (c ->> 'list_price')::int > 0) as priced_components,
       (select array_agg(c ->> 'program_key' order by c ->> 'program_key')
          from jsonb_array_elements(t.terms -> 'components') c) as component_keys,
       (select array_agg(g.program_key order by g.program_key)
          from public.program_access_grants g
         where g.order_item_id = oi.id and g.granted_by = 'payment') as grant_keys
  from public.order_items oi
  join coupon_fix_orders o on o.order_id = oi.order_id
  join public.products p
    on p.id = oi.product_id
    or (oi.product_id is null and p.slug = oi.product_slug)
  cross join lateral (select public.fn_product_entitlement_terms(p.id) as terms) t
 where oi.entitlement_snapshot is null
   and jsonb_typeof(t.terms -> 'components') = 'array';

do $$
declare
  v_bad text;
begin
  select string_agg(order_item_id::text, ',') into v_bad
    from coupon_fix_lines
   where priced_components <> 1
      or grant_keys is null
      or not (grant_keys = component_keys or grant_keys = array[program_key]);
  if v_bad is not null then
    raise exception 'coupon fix: 산 때 구성을 정할 수 없는 주문 줄 %', v_bad;
  end if;
end $$;

update public.order_items oi
   set entitlement_snapshot = case
         when l.grant_keys = l.component_keys then jsonb_set(l.terms, '{components}', (
           select jsonb_agg(case when (c ->> 'list_price')::int > 0
                                 then jsonb_set(c, '{list_price}', to_jsonb(l.list_price))
                                 else c end
                            order by c ->> 'program_key')
             from jsonb_array_elements(l.terms -> 'components') c))
         else jsonb_set(l.terms, '{components}', 'null'::jsonb)
       end
  from coupon_fix_lines l
 where oi.id = l.order_item_id
   and oi.entitlement_snapshot is null
returning oi.order_id, oi.id as order_item_id, oi.entitlement_snapshot -> 'components' as components;

-- 2. 스냅숏 뒤 몫과 결제 부여가 맞는지 본다.
do $$
declare
  v_order text;
  v_bad   integer;
begin
  for v_order in select order_id from coupon_fix_orders loop
    continue when not exists (select 1 from public.orders o where o.id = v_order);

    select count(*) into v_bad
      from (
        select s.order_item_id, s.program_key from public.fn_order_paid_split(v_order) s
        except
        select g.order_item_id, g.program_key from public.program_access_grants g
         where g.order_id = v_order and g.granted_by = 'payment'
      ) x;
    if v_bad > 0 then
      raise exception 'coupon fix: % 의 몫 가운데 부여가 없는 것이 % 개 있다', v_order, v_bad;
    end if;

    select count(*) into v_bad
      from (
        select g.order_item_id, g.program_key from public.program_access_grants g
         where g.order_id = v_order and g.granted_by = 'payment'
        except
        select s.order_item_id, s.program_key from public.fn_order_paid_split(v_order) s
      ) x;
    if v_bad > 0 then
      raise exception 'coupon fix: % 의 부여 가운데 몫이 없는 것이 % 개 있다', v_order, v_bad;
    end if;

    select count(*) into v_bad
      from (
        select g.order_item_id, g.program_key from public.program_access_grants g
         where g.order_id = v_order and g.granted_by = 'payment'
         group by g.order_item_id, g.program_key
        having count(*) > 1
      ) x;
    if v_bad > 0 then
      raise exception 'coupon fix: % 에 같은 구성의 결제 부여가 여러 행이다', v_order;
    end if;

    if (select sum(s.paid_amount) from public.fn_order_paid_split(v_order) s)
       < (select o.amount from public.orders o where o.id = v_order) then
      raise exception 'coupon fix: % 의 몫 합이 실제 결제액보다 작다', v_order;
    end if;
  end loop;
end $$;

-- 3. 결제액을 몫으로 고친다.
with target as (
  select g.id, g.order_id, g.order_item_id, g.program_key,
         g.paid_amount as before_amount, s.paid_amount as after_amount
    from coupon_fix_orders t
    cross join lateral public.fn_order_paid_split(t.order_id) s
    join public.program_access_grants g
      on g.order_id = t.order_id
     and g.granted_by = 'payment'
     and g.order_item_id = s.order_item_id
     and g.program_key = s.program_key
   where g.paid_amount is distinct from s.paid_amount
)
update public.program_access_grants g
   set paid_amount = t.after_amount,
       updated_at = now()
  from target t
 where g.id = t.id
returning t.order_id, t.order_item_id, t.program_key, t.before_amount, t.after_amount;

commit;

-- 실행 기록
-- 2026-12-11 dev(gjowqdiopinhixfivnkx): 대상 주문 0건, exit 0, 바뀐 행 없음.
-- 2026-12-11 Winning prod(ykrpjcsubmbenfcnwlzd), 소유자 승인 뒤: rollback 시험에서 8행 확인, 운영 값 그대로였음.
--   commit 실행: 스냅숏 3행(317 단일, 323 과 325 target 정가 360000, 90000), 결제액 8행.
--   315 mentor 50000 > 47006, 316 suhaeng 3500 > 3291, 317 target 30000 > 28204 (합 78501 / 결제 78500)
--   322 mentor 50000 > 49469, 323 target 216000 > 212171, 324 suhaeng 42000 > 41362 (합 303002 / 결제 303000)
--   325 target 81000 > 76715, 326 suhaeng 13500 > 12786 (합 89501 / 결제 89500)
--   다시 실행: 0행, exit 0.
