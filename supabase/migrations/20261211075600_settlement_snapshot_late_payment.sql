-- 일일 정산(REV-06#1.5): 마감에 들어간 결제를 저장된 날에 다시 세지 않는다.
-- 결제일과 저장된 날이 다른 결제(자정을 넘긴 저장 등)를 결제일의 마감이 합계에 넣었으면 그 결제는 닫힌 날의 금액이다.
-- 들어갔는지는 저장된 시각과 closed_at 의 앞뒤로 안다.

-- 1. 마감(fn_close_settlement)은 'settlement_closing' 배타 락을 잡은 뒤 합계를 읽고 closed_at 을 찍는다.
-- 결제 저장이 같은 키의 공유 락을 잡고 시각을 찍으면, 합계에 들어간 결제는 closed_at 보다 앞이고 빠진 결제는 뒤다.
create or replace function public.fn_orders_stamp_paid_recorded_at() returns trigger
  language plpgsql
  set search_path to ''
  as $$
begin
  if new.paid_at is null or new.paid_recorded_at is not null then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    if old.paid_at is not null then
      return new;
    end if;
  end if;
  perform pg_advisory_xact_lock_shared(hashtextextended('settlement_closing', 0));
  new.paid_recorded_at := clock_timestamp();
  return new;
end;
$$;

-- 2. 직전 정의에서 payments.saved_day 와 달 판정(open_months)만 바꿨다.
-- 결제일의 마감보다 먼저 저장된 결제는 결제일에 남고, 달 판정은 CTE 하나를 조정 차이와 일자 합계가 같이 쓴다.
create or replace function public.fn_settlement_days(p_tz text, p_from date, p_to date)
returns table (
  settlement_date date,
  sale_amount numeric,
  discount_amount numeric,
  paid_amount numeric,
  refund_amount numeric,
  net_amount numeric,
  closed_at timestamp with time zone
)
language sql stable
set search_path to ''
as $$
  with today as (
    select public.fn_local_date(now(), p_tz) as d
  ), adjusted_items as (
    select a.order_item_id,
           sum(a.after_list - a.before_list) as list_delta,
           sum(a.after_discount - a.before_discount) as discount_delta,
           sum(a.after_paid - a.before_paid) as paid_delta
      from public.sale_adjustments a
     group by a.order_item_id
  ), payments as (
    -- 뷰는 조정이 반영된 지금 금액이라, 결제일 줄은 조정 차이를 뺀 원래 금액으로 만든다. 조정 차이는 아래 adjustments 가 센다.
    select i.order_item_id,
           public.fn_local_date(i.paid_at, p_tz) as natural_day,
           -- 결제일의 마감에 이미 들어간 결제는 저장된 날로 옮기지 않는다. 옮기면 같은 결제를 두 번 센다.
           case when exists (
             select 1 from public.settlement_closings c
              where c.settlement_date = public.fn_local_date(i.paid_at, p_tz)
                and c.closed_at >= coalesce(o.paid_recorded_at, i.paid_at)
           ) then public.fn_local_date(i.paid_at, p_tz) else greatest(
             public.fn_local_date(i.paid_at, p_tz),
             public.fn_local_date(coalesce(o.paid_recorded_at, i.paid_at), p_tz)
           ) end as saved_day,
           i.list_amount::numeric - coalesce(d.list_delta, 0) as sale_amount,
           i.discount_amount::numeric - coalesce(d.discount_delta, 0) as discount_amount,
           i.paid_amount::numeric - coalesce(d.paid_delta, 0) as paid_amount
      from public.admin_revenue_items i
      join public.orders o on o.id = i.order_id
      left join adjusted_items d on d.order_item_id = i.order_item_id
     where i.paid_at is not null
  ), money as (
    select p.natural_day, p.saved_day, p.sale_amount, p.discount_amount, p.paid_amount, 0::numeric as refund_amount
      from payments p
    union all
    select public.fn_local_date(l.processed_at, p_tz),
           public.fn_local_date(l.processed_at, p_tz),
           0::numeric,
           0::numeric,
           0::numeric,
           l.refund_amount::numeric
      from public.admin_refund_ledger l
     where l.processed_at is not null
  ), natural_open_months as (
    select to_char(e.natural_day, 'YYYY-MM') as m
      from money e
     where to_char(e.saved_day, 'YYYY-MM') = to_char(e.natural_day, 'YYYY-MM')
       and not exists (
         select 1 from public.settlement_closings c where c.settlement_date = e.natural_day
       )
  ), open_months as (
    -- 미마감 날이 남은 달. 결제일과 조정 차이가 같은 판정을 쓴다.
    select n.m from natural_open_months n
    union
    -- 결제일이 닫힌 날이라 처리한 날에 센 기록. 처리한 날의 달이 지나도 그 줄이 남아야 마감할 수 있다.
    select to_char(m.saved_day, 'YYYY-MM')
      from money m
     where m.saved_day <> m.natural_day
       and not exists (
         select 1 from public.settlement_closings c where c.settlement_date = m.saved_day
       )
       and (exists (select 1 from public.settlement_closings c where c.settlement_date = m.natural_day)
         or to_char(m.natural_day, 'YYYY-MM') not in (select n.m from natural_open_months n))
    union
    -- 마감 뒤에 한 매출조정은 처리한 날에 센다.
    select to_char(public.fn_local_date(a.created_at, p_tz), 'YYYY-MM')
      from public.sale_adjustments a
      join payments p on p.order_item_id = a.order_item_id
     where (a.after_list <> a.before_list or a.after_discount <> a.before_discount)
       and exists (
         select 1 from public.settlement_closings c
          where c.settlement_date in (p.natural_day, p.saved_day) and c.closed_at <= a.created_at
       )
       and not exists (
         select 1 from public.settlement_closings c
          where c.settlement_date = public.fn_local_date(a.created_at, p_tz)
       )
  ), payment_days as (
    -- 그 결제가 일일 정산에 세어진 날. 아래 routed 와 같은 규칙이다.
    select p.order_item_id,
           case when (exists (select 1 from public.settlement_closings c where c.settlement_date = p.natural_day)
             or (to_char(p.natural_day, 'YYYY-MM') < to_char(t.d, 'YYYY-MM')
                 and not exists (select 1 from open_months om where om.m = to_char(p.natural_day, 'YYYY-MM')))) then p.saved_day else p.natural_day end as counted_on
      from payments p
     cross join today t
  ), adjustments as (
    -- 조정 차이(REV-05#4). 조정할 때 그 결제가 세어진 날이 이미 마감돼 있었으면 처리한 날에, 아니면 세어진 날에 센다.
    select case when exists (
             select 1 from public.settlement_closings c
              where c.settlement_date = p.counted_on and c.closed_at <= a.created_at
           ) then public.fn_local_date(a.created_at, p_tz) else p.counted_on end as day,
           (a.after_list - a.before_list)::numeric as sale_amount,
           (a.after_discount - a.before_discount)::numeric as discount_amount,
           (a.after_paid - a.before_paid)::numeric as paid_amount
      from public.sale_adjustments a
      join payment_days p on p.order_item_id = a.order_item_id
     where a.after_list <> a.before_list or a.after_discount <> a.before_discount
  ), events as (
    select m.natural_day, m.saved_day, m.sale_amount, m.discount_amount, m.paid_amount, m.refund_amount
      from money m
    union all
    select j.day, j.day, j.sale_amount, j.discount_amount, j.paid_amount, 0::numeric
      from adjustments j
  ), routed as (
    select case when (exists (select 1 from public.settlement_closings c where c.settlement_date = e.natural_day)
            or (to_char(e.natural_day, 'YYYY-MM') < to_char(t.d, 'YYYY-MM')
                and not exists (select 1 from open_months om where om.m = to_char(e.natural_day, 'YYYY-MM')))) then e.saved_day else e.natural_day end as settled_on,
           e.sale_amount, e.discount_amount, e.paid_amount, e.refund_amount
      from events e
     cross join today t
  ), live as (
    select r.settled_on,
           sum(r.sale_amount) as sale_amount,
           sum(r.discount_amount) as discount_amount,
           sum(r.paid_amount) as paid_amount,
           sum(r.refund_amount) as refund_amount,
           sum(r.paid_amount) - sum(r.refund_amount) as net_amount
      from routed r
     group by r.settled_on
  )
  select c.settlement_date, c.sale_amount, c.discount_amount, c.paid_amount, c.refund_amount, c.net_amount, c.closed_at
    from public.settlement_closings c
   where (p_from is null or c.settlement_date >= p_from)
     and (p_to is null or c.settlement_date <= p_to)
  union all
  select l.settled_on, l.sale_amount, l.discount_amount, l.paid_amount, l.refund_amount, l.net_amount, null::timestamp with time zone
    from live l
   cross join today t
   where not (exists (select 1 from public.settlement_closings c where c.settlement_date = l.settled_on)
            or (to_char(l.settled_on, 'YYYY-MM') < to_char(t.d, 'YYYY-MM')
                and not exists (select 1 from open_months om where om.m = to_char(l.settled_on, 'YYYY-MM'))))
     and (p_from is null or l.settled_on >= p_from)
     and (p_to is null or l.settled_on <= p_to);
$$;