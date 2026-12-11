-- 쿠폰 주문 3건의 구성별 결제액(program_access_grants.paid_amount)을 쿠폰 뒤 실제 결제액의 몫으로 고친다.
-- 목적: 옛 부여 함수는 판매가를 개별 정가 비율로 나눠 쿠폰 할인 5,000원이 빠지지 않았다. 구성 몫의 합이 실제 결제액보다
--       5,000원 많아 관리자 화면(회원 상세, 본사 현황)의 납부액이 틀린다. 몫은 fn_order_paid_split(20261211035638)이
--       정하고 환불 산정(fn_refund_quote, 20261211053656)과 같은 값이다. 손으로 계산한 값은 쓰지 않는다.
-- 근거: implementation-plan.md 5절 P4 결정(소유자 2026-12-11 "새 주문만 + 쿠폰 3건 보정"), 정본 REV 202, 462줄, 약관 제33조의3.
-- 대상 DB: Winning prod. 세 주문은 Winning prod 에만 있다. dev 와 Schoolmentor prod 에서는 대상이 없어 아무것도 바꾸지 않는다.
-- 멱등: 값이 이미 같은 행은 고치지 않는다. 다시 실행하면 0행이다.
-- 안전 가드: 주문마다 fn_order_paid_split 의 (order_item_id, program_key) 묶음과 결제 부여 묶음이 정확히 같고 묶음마다 부여가
--           한 행일 때만 고친다. 옛 주문은 스냅숏이 없어 지금 상품 구성으로 나누므로, 그 뒤 구성이 바뀌었으면 중단한다.

begin;

do $$
declare
  v_order text;
  v_bad   integer;
begin
  foreach v_order in array array[
    'order_1787041710368_42a9c30a',  -- 2026-08-18
    'order_1787099369740_36ad8247',  -- 2026-08-20 QA
    'order_1787381255090_84fd2f26'   -- 2026-08-22
  ] loop
    continue when not exists (select 1 from public.orders o where o.id = v_order);

    select count(*) into v_bad
      from (
        select s.order_item_id, s.program_key from public.fn_order_paid_split(v_order) s
        except
        select g.order_item_id, g.program_key from public.program_access_grants g
         where g.order_id = v_order and g.granted_by = 'payment'
      ) x;
    if v_bad > 0 then
      raise exception 'coupon fix: % 의 지금 상품 구성에 부여가 없는 몫이 % 개 있다', v_order, v_bad;
    end if;

    select count(*) into v_bad
      from (
        select g.order_item_id, g.program_key from public.program_access_grants g
         where g.order_id = v_order and g.granted_by = 'payment'
        except
        select s.order_item_id, s.program_key from public.fn_order_paid_split(v_order) s
      ) x;
    if v_bad > 0 then
      raise exception 'coupon fix: % 의 부여 중 몫이 없는 것이 % 개 있다', v_order, v_bad;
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

with target as (
  select g.id, g.order_id, g.order_item_id, g.program_key, g.paid_amount as before_amount, s.paid_amount as after_amount
    from unnest(array[
           'order_1787041710368_42a9c30a',
           'order_1787099369740_36ad8247',
           'order_1787381255090_84fd2f26']) as t(order_id)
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
