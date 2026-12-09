-- 일일 정산의 닫힌 날 규칙(REV-06#1, REV-07#2, REV-04#2). 마감한 날과 월 정산 마감 완료인 달의 날은 금액을 고치지 않고, 그 날로 잡히는 기록은 처리한 날에 센다.
-- 날짜는 호출하는 서버가 app_settings.settlement_time_zone 에서 읽어 넘기는 IANA 시간대(p_tz)로 자른다. 이 파일은 시간대 이름을 모른다.

-- 1. 결제가 저장된 시각. 결제일(paid_at)은 가상계좌 입금일처럼 결제사가 알려 준 시각이라 저장된 시각과 다를 수 있다.
-- 결제일이 처음 채워질 때 서버 시각을 한 번 찍는다. 이 칸이 비어 있는 이전 줄은 결제일을 저장된 시각으로 본다.
alter table public.orders
  add column paid_recorded_at timestamp with time zone;

comment on column public.orders.paid_recorded_at is '결제일(paid_at)이 처음 채워진 서버 시각. 일일 정산(fn_settlement_days)이 닫힌 날의 결제를 옮겨 셀 "처리한 날"이다. 비어 있으면 paid_at 을 쓴다. 트리거가 채운다.';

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
  new.paid_recorded_at := now();
  return new;
end;
$$;

comment on function public.fn_orders_stamp_paid_recorded_at() is 'orders.paid_at 이 처음 채워질 때 paid_recorded_at 에 서버 시각을 찍는다(일일 정산의 처리한 날).';

revoke all on function public.fn_orders_stamp_paid_recorded_at() from public, anon, authenticated;

create or replace trigger trg_orders_stamp_paid_recorded_at before insert or update of paid_at on public.orders for each row execute function public.fn_orders_stamp_paid_recorded_at();

-- 2. 환불 처리 대장의 처리일(REV-04#2). 현금 환급은 현금처리중으로 올린 시각이 처리일이고 완료 처리해도 바뀌지 않는다.
-- 직전 정의와 같고 processed_at 만 coalesce 순서를 바꿨다.
CREATE OR REPLACE VIEW "public"."admin_refund_ledger" WITH ("security_invoker"='on') AS
 SELECT "r"."id",
    "r"."completed_at",
    "r"."order_id",
    COALESCE("student"."name", "payer"."name") AS "student_name",
    COALESCE("student"."org_code", "payer"."org_code") AS "org_code",
    "r"."order_name" AS "program_name",
    "o"."amount" AS "paid_amount",
    "r"."amount" AS "refund_amount",
    "r"."refund_method",
        CASE
            WHEN ("r"."created_by_system" AND ("r"."processed_by" IS NULL)) THEN '시스템'::"text"
            ELSE "handler"."name"
        END AS "processed_by_name",
    "r"."reason",
    "r"."admin_memo",
    "r"."status",
    "tenant"."name" AS "tenant_name",
    COALESCE("r"."cash_pending_at", "r"."completed_at") AS "processed_at",
    ("r"."toss_cancel" ->> 'transactionKey'::"text") AS "transaction_key",
    "r"."transfer_proof",
    concat_ws(' ', "r"."reason", ('(온라인 신청 #' || "r"."id" || ' 연계)')) AS "reason_label"
   FROM ((((("public"."refund_requests" "r"
     LEFT JOIN "public"."orders" "o" ON (("o"."id" = "r"."order_id")))
     LEFT JOIN "public"."profiles" "student" ON (("student"."id" = "r"."student_profile_id")))
     LEFT JOIN "public"."profiles" "payer" ON (("payer"."id" = "r"."user_id")))
     LEFT JOIN "public"."profiles" "handler" ON (("handler"."id" = "r"."processed_by")))
     LEFT JOIN "public"."tenants" "tenant" ON (("tenant"."id" = COALESCE("student"."tenant_id", "payer"."tenant_id"))))
  WHERE ("r"."status" = ANY (ARRAY['completed'::"text", 'cash_pending'::"text"]));

comment on view public.admin_refund_ledger is '「환불 처리 대장」 화면의 원천(REV-04). 완료 건과 진행 중인 현금처리중 건을 함께 싣는다. 처리일(processed_at)은 대장에 올라간 시각이다. 현금 환급은 현금처리중으로 넘긴 시각이고 완료해도 바뀌지 않으며, 카드 환불은 완료 시각이다. 결제사 거래번호는 토스 취소 응답의 transactionKey, 송금 증빙은 transfer_proof. reason_label 은 사유에 접수 경로 꼬리표를 붙인 값이다. security_invoker=on 이라 refund_requests 의 RLS 가 그대로 적용된다.';

-- 3. 일자별 합계(REV-06#1). 기록마다 두 날을 구한다. 세어지는 날(natural_day)은 결제와 환불을 각각 결제일과 대장에 올라간 날로 자른 날이고,
-- 저장된 날(saved_day)은 그 기록이 저장된 시각을 자른 날이다(결제는 orders.paid_recorded_at, 환불은 대장에 올라간 날과 같다).
-- 세어지는 날이 닫힌 날이면 그 날을 고치지 않고 저장된 날로 센다. 닫히지 않은 지난 날은 기록을 제 날 그대로 받는다.
-- 닫힌 날은 마감한 날이거나, 이번 달 전의 달 가운데 마감하지 않은 날이 없는 달에 속한 날이다(줄이 하나도 없는 지난 달 포함).
-- 달의 판정은 그 달이 끝나기 전에 저장된 기록만 본다. 달이 끝난 뒤에 늦게 온 기록이 완료한 달을 되돌리지 못하게 하려는 것이다.
-- 줄은 기록이 하나라도 있는 날에만 생기고, 닫힌 날에는 마감할 때 찍어 둔 줄만 있다. 기간 양끝(p_from, p_to)은 정산일 기준 포함이고 null 이면 그쪽 끝을 두지 않는다.
-- 달 판정에 모든 기록이 필요해 기간으로 먼저 좁히지 않는다. 순매출액은 실납부금액에서 환불금액을 뺀 값이다.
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
  ), events as (
    select public.fn_local_date(i.paid_at, p_tz) as natural_day,
           greatest(
             public.fn_local_date(i.paid_at, p_tz),
             public.fn_local_date(coalesce(o.paid_recorded_at, i.paid_at), p_tz)
           ) as saved_day,
           i.list_amount::numeric as sale_amount,
           i.discount_amount::numeric as discount_amount,
           i.paid_amount::numeric as paid_amount,
           0::numeric as refund_amount
      from public.admin_revenue_items i
      join public.orders o on o.id = i.order_id
     where i.paid_at is not null
    union all
    select public.fn_local_date(l.processed_at, p_tz),
           public.fn_local_date(l.processed_at, p_tz),
           0::numeric,
           0::numeric,
           0::numeric,
           l.refund_amount::numeric
      from public.admin_refund_ledger l
     where l.processed_at is not null
  ), open_months as (
    select distinct to_char(e.natural_day, 'YYYY-MM') as m
      from events e
     where to_char(e.saved_day, 'YYYY-MM') = to_char(e.natural_day, 'YYYY-MM')
       and not exists (
         select 1 from public.settlement_closings c where c.settlement_date = e.natural_day
       )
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

comment on function public.fn_settlement_days(text, date, date) is '일일 정산 일자별 합계(REV-06#1). 결제는 admin_revenue_items 를 결제일로, 환불은 admin_refund_ledger 를 대장에 올라간 날로 p_tz 의 날짜에 모은다. 세어지는 날이 닫힌 날(마감한 날, 마감 완료인 달의 날)이면 기록을 저장된 날로 옮겨 센다. 마감한 날은 settlement_closings 의 찍어 둔 값을 돌려준다. 서버 전용.';
