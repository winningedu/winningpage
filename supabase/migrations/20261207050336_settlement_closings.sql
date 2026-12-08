-- 일일 정산 마감(REV-06#1, #4). 마감한 날의 합계를 찍어 두는 표와, 일자별 합계 함수, 마감 함수를 만든다.
-- 날짜는 호출하는 서버가 app_settings.settlement_time_zone 에서 읽어 넘기는 IANA 시간대(p_tz)로 자른다(소유자 결정 2026-12-07). 이 파일은 시간대 이름을 모른다.
-- 예전 수기 장부 daily_settlements 는 건드리지 않는다(운영 DB 에 손으로 적은 기록이 있을 수 있다).

create table public.settlement_closings (
  settlement_date date primary key,
  sale_amount numeric not null,
  discount_amount numeric not null,
  paid_amount numeric not null,
  refund_amount numeric not null,
  net_amount numeric not null,
  closed_by uuid references public.profiles (id) on delete set null,
  closed_at timestamp with time zone not null default now()
);

comment on table public.settlement_closings is '일일 정산 마감 기록(REV-06#4). 정산일 하나에 한 줄이고(기본 키), 마감 때 합계를 찍어 두어 그 뒤로 바뀌지 않는다. 되돌리기는 없다. 서버(service_role)만 읽고 쓴다.';

alter table public.settlement_closings enable row level security;

create or replace trigger trg_qa_admin_write_block before insert or delete or update on public.settlement_closings for each statement execute function public.fn_block_qa_admin_write();

-- 일자별 합계(REV-06#1). 판매금액, 감면액, 실납부금액은 매출 화면과 같은 admin_revenue_items 뷰를 결제일(paid_at)로,
-- 환불금액은 환불 처리 대장 admin_refund_ledger 뷰를 처리일(processed_at)로 모은다. 순매출액은 실납부금액에서 환불금액을 뺀 값이다.
-- 항목이 있거나 마감 기록이 있는 날만 돌려준다. 마감한 날은 찍어 둔 값과 마감 시각을, 나머지는 지금 값과 null 을 돌려준다.
-- 기간 양끝(p_from, p_to)은 포함이고 null 이면 그쪽 끝을 두지 않는다.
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
  with sales as (
    select public.fn_local_date(i.paid_at, p_tz) as settled_on,
           sum(i.list_amount)::numeric as sale_amount,
           sum(i.discount_amount)::numeric as discount_amount,
           sum(i.paid_amount)::numeric as paid_amount
      from public.admin_revenue_items i
     where i.paid_at is not null
       and (p_from is null or i.paid_at >= public.fn_day_start(p_from, p_tz))
       and (p_to is null or i.paid_at < public.fn_day_start(p_to + 1, p_tz))
     group by 1
  ), refunds as (
    select public.fn_local_date(l.processed_at, p_tz) as settled_on,
           sum(l.refund_amount)::numeric as refund_amount
      from public.admin_refund_ledger l
     where l.processed_at is not null
       and (p_from is null or l.processed_at >= public.fn_day_start(p_from, p_tz))
       and (p_to is null or l.processed_at < public.fn_day_start(p_to + 1, p_tz))
     group by 1
  ), live as (
    select coalesce(s.settled_on, r.settled_on) as settled_on,
           coalesce(s.sale_amount, 0) as sale_amount,
           coalesce(s.discount_amount, 0) as discount_amount,
           coalesce(s.paid_amount, 0) as paid_amount,
           coalesce(r.refund_amount, 0) as refund_amount,
           coalesce(s.paid_amount, 0) - coalesce(r.refund_amount, 0) as net_amount
      from sales s
      full join refunds r on r.settled_on = s.settled_on
  )
  select c.settlement_date, c.sale_amount, c.discount_amount, c.paid_amount, c.refund_amount, c.net_amount, c.closed_at
    from public.settlement_closings c
   where (p_from is null or c.settlement_date >= p_from)
     and (p_to is null or c.settlement_date <= p_to)
  union all
  select l.settled_on, l.sale_amount, l.discount_amount, l.paid_amount, l.refund_amount, l.net_amount, null::timestamp with time zone
    from live l
   where not exists (
     select 1 from public.settlement_closings c where c.settlement_date = l.settled_on
   );
$$;

comment on function public.fn_settlement_days(text, date, date) is '일일 정산 일자별 합계(REV-06#1). 매출은 admin_revenue_items 를 결제일로, 환불은 admin_refund_ledger 를 처리일로 p_tz 의 날짜에 모은다. 마감한 날은 settlement_closings 의 찍어 둔 값을 돌려준다. 서버 전용.';

-- 마감(REV-06#4). 오늘과 앞날은 WC140 으로 막는다. 그 날의 합계 계산과 기록이 한 INSERT 문이라 한 트랜잭션이고,
-- 이미 마감한 날은 기본 키 충돌(23505)로 끝나 두 번째 마감이 기록을 바꾸지 못한다. 항목이 없는 날을 마감하면 0으로 찍는다.
create or replace function public.fn_close_settlement(p_tz text, p_date date, p_admin uuid)
returns table (
  settlement_date date,
  sale_amount numeric,
  discount_amount numeric,
  paid_amount numeric,
  refund_amount numeric,
  net_amount numeric,
  closed_at timestamp with time zone
)
language plpgsql
set search_path to ''
as $$
#variable_conflict use_column
begin
  if p_date >= public.fn_local_date(now(), p_tz) then
    raise exception 'settlement date % is not closable yet', p_date using errcode = 'WC140';
  end if;

  return query
  insert into public.settlement_closings as sc
    (settlement_date, sale_amount, discount_amount, paid_amount, refund_amount, net_amount, closed_by)
  select p_date,
         coalesce(sum(d.sale_amount), 0),
         coalesce(sum(d.discount_amount), 0),
         coalesce(sum(d.paid_amount), 0),
         coalesce(sum(d.refund_amount), 0),
         coalesce(sum(d.net_amount), 0),
         p_admin
    from public.fn_settlement_days(p_tz, p_date, p_date) d
  returning sc.settlement_date, sc.sale_amount, sc.discount_amount, sc.paid_amount, sc.refund_amount, sc.net_amount, sc.closed_at;
end;
$$;

comment on function public.fn_close_settlement(text, date, uuid) is '일일 정산 마감(REV-06#4). p_tz 의 오늘과 앞날은 WC140, 이미 마감한 날은 23505. 서버 전용(p_admin 은 서버가 확인한 관리자 id).';

revoke all on function public.fn_settlement_days(text, date, date) from public;
revoke all on function public.fn_settlement_days(text, date, date) from anon, authenticated;
grant execute on function public.fn_settlement_days(text, date, date) to service_role;
revoke all on function public.fn_close_settlement(text, date, uuid) from public;
revoke all on function public.fn_close_settlement(text, date, uuid) from anon, authenticated;
grant execute on function public.fn_close_settlement(text, date, uuid) to service_role;
