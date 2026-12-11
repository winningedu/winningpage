-- 매출조정과 매출취소(REV-05). 조정은 매출 줄(주문 항목)의 판매금액과 감면액을 고치고, 이력은 지우지 않고 쌓는다.
-- 오류 코드: WC180 이미 취소된 매출 건, WC181 조정 전 금액이 달라짐,
-- WC183 열린 환불 신청 있음, WC184 돌려줄 금액 없음. WC010 은 대상 매출 줄이나 주문 없음, 22023 은 입력값 오류다.

-- 1. 매출조정 이력. 줄의 지금 금액은 가장 늦은 행(id)의 after_* 값이다.
create table public.sale_adjustments (
  id bigint generated always as identity primary key,
  order_id text not null references public.orders (id),
  order_item_id bigint not null references public.order_items (id),
  adjust_type text not null constraint sale_adjustments_type_check check (adjust_type in ('특수사항', '기타사항', '업무실수')),
  before_list integer not null,
  before_discount integer not null,
  before_paid integer not null,
  after_list integer not null,
  after_discount integer not null,
  after_paid integer not null,
  detail text not null constraint sale_adjustments_detail_check check (btrim(detail) <> ''),
  processor_name text not null constraint sale_adjustments_processor_check check (btrim(processor_name) <> ''),
  created_by uuid not null,
  created_at timestamp with time zone not null,
  constraint sale_adjustments_amounts_check check (
    after_discount >= 0 and after_paid >= 0 and after_paid = after_list - after_discount and before_paid = before_list - before_discount)
);

create index sale_adjustments_order_item_idx on public.sale_adjustments (order_item_id, id desc);

comment on table public.sale_adjustments is '매출조정 이력(REV-05#4, #9). 고치거나 지우지 않는다. 쓰기는 fn_adjust_sale 만 한다.';

alter table public.sale_adjustments enable row level security;
revoke all on table public.sale_adjustments from anon;
revoke all on table public.sale_adjustments from authenticated;
revoke all on table public.sale_adjustments from service_role;
grant select on table public.sale_adjustments to service_role;
create trigger trg_qa_admin_write_block before insert or delete or update on public.sale_adjustments for each statement execute function public.fn_block_qa_admin_write();

-- 매출취소 명단(REV-05#5, #6). 결제 건(주문) 단위라 주문마다 한 행이다. PG 결제취소는 부르지 않는다.
create table public.sale_cancellations (
  order_id text primary key references public.orders (id),
  amount integer not null constraint sale_cancellations_amount_check check (amount >= 0),
  cancel_type text not null constraint sale_cancellations_type_check check (cancel_type in ('특수사항', '기타사항', '업무실수')),
  detail text not null constraint sale_cancellations_detail_check check (btrim(detail) <> ''),
  processor_name text not null constraint sale_cancellations_processor_check check (btrim(processor_name) <> ''),
  created_by uuid not null,
  created_at timestamp with time zone not null,
  refund_request_id bigint references public.refund_requests (id)
);

comment on table public.sale_cancellations is '매출취소 명단(REV-05#6, #9). 고치거나 지우지 않는다. 쓰기는 fn_cancel_sale 만 한다.';

alter table public.sale_cancellations enable row level security;
revoke all on table public.sale_cancellations from anon;
revoke all on table public.sale_cancellations from authenticated;
revoke all on table public.sale_cancellations from service_role;
grant select on table public.sale_cancellations to service_role;
create trigger trg_qa_admin_write_block before insert or delete or update on public.sale_cancellations for each statement execute function public.fn_block_qa_admin_write();

-- 2. 매출 상세 뷰. 직전 정의(20261211035415_revenue_view_payer_phone.sql)에서 판매금액(list_amount)과 감면액(discount_amount)을
-- 그 줄의 가장 늦은 조정값으로 바꾼다. 실납부금액과 순매출액이 따라 바뀐다.
-- 매출취소한 주문의 상태 말(정산상태)은 "매출취소"다. 취소는 금액을 바꾸지 않는다(REV-05#6). 권한은 CREATE OR REPLACE 가 유지한다.
CREATE OR REPLACE VIEW "public"."admin_revenue_items" WITH ("security_invoker"='on') AS
 WITH "item_base" AS (
         SELECT "oi"."id" AS "order_item_id",
            "oi"."order_id",
            "oi"."service_key",
            "oi"."name" AS "item_name",
            COALESCE("oi"."quantity", 1) AS "quantity",
            (COALESCE("oi"."list_price", "oi"."price", 0) * COALESCE("oi"."quantity", 1)) AS "list_amount",
            "o"."user_id" AS "payer_profile_id",
            "o"."student_profile_id",
            "o"."discount_amount" AS "order_discount_amount",
            "o"."paid_at",
            "o"."status" AS "order_status",
            "o"."method",
            "o"."raw",
            "sum"((COALESCE("oi"."list_price", "oi"."price", 0) * COALESCE("oi"."quantity", 1))) OVER (PARTITION BY "oi"."order_id") AS "order_list_total",
            min("oi"."id") OVER (PARTITION BY "oi"."order_id") AS "first_order_item_id"
           FROM ("public"."order_items" "oi"
             JOIN "public"."orders" "o" ON (("o"."id" = "oi"."order_id")))
          WHERE (NOT "public"."fn_test_payment_held"("o"."is_test_payment"))
        ), "item_amounts" AS (
         SELECT "b"."order_item_id",
            "b"."order_id",
            "b"."service_key",
            "b"."item_name",
            "b"."quantity",
            COALESCE("adj"."after_list", "b"."list_amount") AS "list_amount",
            "b"."payer_profile_id",
            "b"."student_profile_id",
            "b"."order_discount_amount",
            "b"."paid_at",
            "b"."order_status",
            "b"."method",
            "b"."raw",
            "b"."order_list_total",
            "b"."first_order_item_id",
                COALESCE(("adj"."after_discount")::numeric,
                CASE
                    WHEN ("b"."order_list_total" > 0) THEN "round"(((("b"."order_discount_amount")::numeric * ("b"."list_amount")::numeric) / ("b"."order_list_total")::numeric))
                    ELSE (0)::numeric
                END) AS "discount_amount"
           FROM ("item_base" "b"
             LEFT JOIN LATERAL ( SELECT "sa"."after_list",
                    "sa"."after_discount"
                   FROM "public"."sale_adjustments" "sa"
                  WHERE ("sa"."order_item_id" = "b"."order_item_id")
                  ORDER BY "sa"."id" DESC
                 LIMIT 1) "adj" ON (true))
        ), "order_words" AS MATERIALIZED (
         SELECT "d"."order_id",
            CASE
                WHEN (EXISTS ( SELECT 1
                   FROM "public"."sale_cancellations" "sc"
                  WHERE ("sc"."order_id" = "d"."order_id"))) THEN '매출취소'::"text"
                ELSE "s"."status_word"
            END AS "status_word",
            (("s"."partial") AND (NOT (EXISTS ( SELECT 1
                   FROM "public"."sale_cancellations" "sc"
                  WHERE ("sc"."order_id" = "d"."order_id"))))) AS "partial"
           FROM ( SELECT DISTINCT "order_id"
                   FROM "item_amounts") "d"
             CROSS JOIN LATERAL "public"."fn_order_status_words"("d"."order_id") "s"("status_word", "partial")
        )
 SELECT "a"."order_item_id",
    "a"."order_id",
    "a"."paid_at",
    "a"."order_status",
    "a"."method",
    "a"."payer_profile_id",
    "payer"."name" AS "payer_name",
    "payer"."email" AS "payer_email",
    "a"."student_profile_id",
    "student"."name" AS "student_name",
    "a"."service_key",
    "a"."item_name",
    "a"."quantity",
    "a"."list_amount",
    "a"."discount_amount",
    (("a"."list_amount")::numeric - "a"."discount_amount") AS "paid_amount",
    COALESCE("refund"."refunded_amount", (0)::bigint) AS "refunded_amount",
        CASE
            WHEN (COALESCE("refund"."refunded_amount", (0)::bigint) > 0) THEN 'refunded'::"text"
            ELSE 'normal'::"text"
        END AS "revenue_status",
    ((("a"."list_amount")::numeric - "a"."discount_amount") - (COALESCE("refund"."refunded_amount", (0)::bigint))::numeric) AS "net_amount",
    ("a"."raw" -> 'card' ->> 'issuerCode') AS "card_issuer_code",
    ("a"."raw" -> 'card' ->> 'approveNo') AS "approve_no",
    ("a"."raw" -> 'easyPay' ->> 'provider') AS "easy_pay_provider",
    "public"."fn_manual_refund_available"("a"."order_id") AS "manual_refund_available",
    "os"."order_refunded_amount" AS "order_refunded_amount",
    "public"."fn_order_has_open_refund_request"("a"."order_id") AS "has_open_request",
    "public"."fn_order_processable_refund_request"("a"."order_id") AS "open_refund_request_id",
    "os"."has_ledger_row" AS "has_ledger_row",
    "os"."has_cash_pending" AS "has_cash_pending",
    "public"."fn_order_has_live_pass"("a"."order_id") AS "has_live_pass",
    "public"."fn_order_all_passes_revoked"("a"."order_id") AS "all_passes_revoked",
    "public"."fn_refund_max_amount"("a"."order_id") AS "max_refund_amount",
    "ow"."status_word" AS "status_word",
    "ow"."partial" AS "status_partial",
    ("pr"."window_key" IS NOT NULL) AS "has_processing_manual_refund",
    "pr"."window_key" AS "processing_manual_refund_window_key",
    "payer"."phone" AS "payer_phone"
   FROM (((((("item_amounts" "a"
     LEFT JOIN "public"."profiles" "payer" ON (("payer"."id" = "a"."payer_profile_id")))
     LEFT JOIN "public"."profiles" "student" ON (("student"."id" = "a"."student_profile_id")))
     LEFT JOIN LATERAL ( SELECT (COALESCE(( SELECT "sum"("r"."amount") AS "sum"
                   FROM "public"."refund_requests" "r"
                  WHERE (("r"."order_item_id" = "a"."order_item_id") AND ("r"."status" = 'completed'::"text"))), (0)::bigint) + CASE
                    WHEN ("a"."order_item_id" = "a"."first_order_item_id") THEN COALESCE(( SELECT "sum"("m"."amount") AS "sum"
                       FROM "public"."manual_refunds" "m"
                      WHERE (("m"."order_id" = "a"."order_id") AND ("m"."status" = 'completed'::"text"))), (0)::bigint)
                    ELSE (0)::bigint
                END) AS "refunded_amount") "refund" ON (true))
     LEFT JOIN LATERAL ( SELECT ((COALESCE(( SELECT "sum"("rr"."amount") AS "sum"
                   FROM "public"."refund_requests" "rr"
                  WHERE (("rr"."order_id" = "a"."order_id") AND ("rr"."status" = 'completed'::"text"))), (0)::bigint) + COALESCE(( SELECT "sum"("mm"."amount") AS "sum"
                   FROM "public"."manual_refunds" "mm"
                  WHERE (("mm"."order_id" = "a"."order_id") AND ("mm"."status" = 'completed'::"text"))), (0)::bigint)))::integer AS "order_refunded_amount",
            (EXISTS ( SELECT 1
                   FROM "public"."refund_requests" "rl"
                  WHERE (("rl"."order_id" = "a"."order_id") AND ("rl"."status" = ANY (ARRAY['completed'::"text", 'cash_pending'::"text"])))) OR EXISTS ( SELECT 1
                   FROM "public"."manual_refunds" "ml"
                  WHERE (("ml"."order_id" = "a"."order_id") AND ("ml"."status" = ANY (ARRAY['completed'::"text", 'cash_pending'::"text"]))))) AS "has_ledger_row",
            (EXISTS ( SELECT 1
                   FROM "public"."refund_requests" "rc"
                  WHERE (("rc"."order_id" = "a"."order_id") AND ("rc"."status" = 'cash_pending'::"text"))) OR EXISTS ( SELECT 1
                   FROM "public"."manual_refunds" "mc"
                  WHERE (("mc"."order_id" = "a"."order_id") AND ("mc"."status" = 'cash_pending'::"text")))) AS "has_cash_pending") "os" ON (true))
     LEFT JOIN "order_words" "ow" ON (("ow"."order_id" = "a"."order_id")))
     LEFT JOIN LATERAL ( SELECT "pm"."window_key"
           FROM "public"."manual_refunds" "pm"
          WHERE (("pm"."order_id" = "a"."order_id") AND ("pm"."status" = 'processing'::"text"))
         LIMIT 1) "pr" ON (true))
  WHERE (("a"."order_status" = ANY (ARRAY['paid'::"text", 'refunded'::"text"])) OR (EXISTS ( SELECT 1
           FROM "public"."refund_requests" "sr"
          WHERE (("sr"."order_id" = "a"."order_id") AND "sr"."created_by_system"))));

-- 3. 매출조정 등록(REV-05#3, #4). 관리자 본인 토큰으로 부른다. 결재 없이 바로 반영한다.
-- 락 순서는 환불 함수들과 같다: advisory(주문), 주문 행.
create function public.fn_adjust_sale(
  p_order_item_id bigint, p_type text, p_before_amount integer, p_after_amount integer, p_detail text, p_processor text default null)
  returns public.sale_adjustments
  language plpgsql security definer
  set search_path to 'public', 'pg_temp'
  as $$
declare
  v_order_id text;
  v_list     integer;
  v_discount integer;
  v_paid     integer;
  v_row      public.sale_adjustments;
begin
  if not public.fn_admin_can('revenue', 'edit') then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  if p_type is null or p_type not in ('특수사항', '기타사항', '업무실수')
     or coalesce(btrim(p_detail), '') = '' or p_after_amount is null or p_after_amount < 0 then
    raise exception 'invalid_sale_adjustment' using errcode = '22023';
  end if;

  select oi.order_id into v_order_id from public.order_items oi where oi.id = p_order_item_id;
  if v_order_id is null then
    raise exception 'sale_not_found' using errcode = 'WC010';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_order_id, 100));
  perform 1 from public.orders o where o.id = v_order_id for update;

  if exists (select 1 from public.sale_cancellations c where c.order_id = v_order_id) then
    raise exception 'sale_already_cancelled' using errcode = 'WC180';
  end if;

  select i.list_amount, i.discount_amount, i.paid_amount into v_list, v_discount, v_paid
    from public.admin_revenue_items i
   where i.order_item_id = p_order_item_id
     and i.order_status in ('paid', 'refunded');
  if not found then
    raise exception 'sale_not_found' using errcode = 'WC010';
  end if;

  if v_paid is distinct from p_before_amount then
    raise exception 'sale_amount_changed' using errcode = 'WC181';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('settlement_closing', 0));

  insert into public.sale_adjustments (
    order_id, order_item_id, adjust_type, before_list, before_discount, before_paid,
    after_list, after_discount, after_paid, detail, processor_name, created_by, created_at
  ) values (
    v_order_id, p_order_item_id, p_type, v_list, v_discount, v_paid,
    -- 판매금액보다 크면 판매금액을 바꾸고, 작으면 차액을 감면액으로 넣는다(REV-05#4).
    greatest(v_list, p_after_amount), greatest(v_list - p_after_amount, 0), p_after_amount,
    btrim(p_detail), coalesce(nullif(btrim(p_processor), ''), '관리자'), auth.uid(), clock_timestamp()
  )
  returning * into v_row;

  return v_row;
end;
$$;

revoke all on function public.fn_adjust_sale(bigint, text, integer, integer, text, text) from public;
revoke all on function public.fn_adjust_sale(bigint, text, integer, integer, text, text) from anon;
grant execute on function public.fn_adjust_sale(bigint, text, integer, integer, text, text) to authenticated;
grant execute on function public.fn_adjust_sale(bigint, text, integer, integer, text, text) to service_role;

-- 4. 매출취소 등록(REV-05#5, #6). 취소 금액은 그 주문의 지금 실납부금액 합이다. 금액과 정산은 바꾸지 않는다.
create function public.fn_cancel_sale(
  p_order_id text, p_type text, p_detail text, p_processor text default null, p_refund_needed boolean default false)
  returns public.sale_cancellations
  language plpgsql security definer
  set search_path to 'public', 'pg_temp'
  as $$
declare
  v_amount     integer;
  v_refundable integer;
  v_refund_id  bigint;
  v_order      public.orders;
  v_row        public.sale_cancellations;
begin
  if not public.fn_admin_can('revenue', 'edit') then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  if p_type is null or p_type not in ('특수사항', '기타사항', '업무실수')
     or coalesce(btrim(p_detail), '') = '' or p_refund_needed is null then
    raise exception 'invalid_sale_cancellation' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_order_id, 100));
  select o.* into v_order from public.orders o where o.id = p_order_id for update;

  if exists (select 1 from public.sale_cancellations c where c.order_id = p_order_id) then
    raise exception 'sale_already_cancelled' using errcode = 'WC180';
  end if;

  select sum(i.paid_amount)::integer into v_amount
    from public.admin_revenue_items i
   where i.order_id = p_order_id
     and i.order_status in ('paid', 'refunded');
  if v_amount is null then
    raise exception 'sale_not_found' using errcode = 'WC010';
  end if;

  -- 고객 환불이 필요하면 검토 없이 환불 금액 계산(REV-01-2)으로 가는 승인 상태의 신청을 같은 트랜잭션에서 만든다(REV-05#6).
  -- 반환비율을 쓰지 않는 정정이라(REV-05#1) 아직 돌려주지 않은 금액 전부를 신청한다.
  if p_refund_needed then
    v_refundable := public.fn_refund_max_amount(p_order_id);
    if v_refundable < 1 then
      raise exception 'nothing_to_refund' using errcode = 'WC184';
    end if;
    begin
      insert into public.refund_requests (
        user_id, order_id, order_name, amount, reason, status, student_profile_id, parent_profile_id,
        requested_by, approval_status, approval_responded_at, gross_amount, terms_version
      ) values (
        v_order.user_id, v_order.id, v_order.order_name, v_refundable, '[매출조정/매출취소 연계] ' || btrim(p_detail), 'approved',
        v_order.student_profile_id, v_order.parent_profile_id, v_order.user_id, 'approved', now(), v_order.amount, 'v10'
      )
      returning id into v_refund_id;
    exception when unique_violation then
      -- 주문 전체의 열린 환불 신청은 한 건이다(refund_requests_open_order_uniq).
      raise exception 'refund_request_open' using errcode = 'WC183';
    end;
  end if;

  insert into public.sale_cancellations (order_id, amount, cancel_type, detail, processor_name, created_by, created_at, refund_request_id)
  values (p_order_id, v_amount, p_type, btrim(p_detail), coalesce(nullif(btrim(p_processor), ''), '관리자'), auth.uid(), clock_timestamp(), v_refund_id)
  returning * into v_row;

  return v_row;
end;
$$;

revoke all on function public.fn_cancel_sale(text, text, text, text, boolean) from public;
revoke all on function public.fn_cancel_sale(text, text, text, text, boolean) from anon;
grant execute on function public.fn_cancel_sale(text, text, text, text, boolean) to authenticated;
grant execute on function public.fn_cancel_sale(text, text, text, text, boolean) to service_role;

-- 5. 일일 정산의 조정 반영(REV-05#4, REV-06#1). 직전 정의는 20261207142150_settlement_closed_days.sql 이다.
-- 결제는 원래 금액으로 세고, 조정마다 차이를 한 줄로 센다. 마감과 조정은 advisory 락 'settlement_closing' 으로 순서를 정해
-- sale_adjustments.created_at 과 settlement_closings.closed_at 의 앞뒤가 "마감 뒤의 조정인가"를 그대로 나타낸다.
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
           greatest(
             public.fn_local_date(i.paid_at, p_tz),
             public.fn_local_date(coalesce(o.paid_recorded_at, i.paid_at), p_tz)
           ) as saved_day,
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
  ), money_open_months as (
    select distinct to_char(m.natural_day, 'YYYY-MM') as m
      from money m
     where to_char(m.saved_day, 'YYYY-MM') = to_char(m.natural_day, 'YYYY-MM')
       and not exists (
         select 1 from public.settlement_closings c where c.settlement_date = m.natural_day
       )
  ), payment_days as (
    -- 그 결제가 일일 정산에 세어진 날. 아래 routed 와 같은 규칙이다.
    select p.order_item_id,
           case when (exists (select 1 from public.settlement_closings c where c.settlement_date = p.natural_day)
             or (to_char(p.natural_day, 'YYYY-MM') < to_char(t.d, 'YYYY-MM')
                 and not exists (select 1 from money_open_months om where om.m = to_char(p.natural_day, 'YYYY-MM')))) then p.saved_day else p.natural_day end as counted_on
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

comment on function public.fn_settlement_days(text, date, date) is '일일 정산 일자별 합계(REV-06#1). 결제는 admin_revenue_items 의 조정 전 금액을 결제일로, 환불은 admin_refund_ledger 를 대장에 올라간 날로 p_tz 의 날짜에 모은다. 매출조정 차이(sale_adjustments)는 그 결제가 세어진 날에, 조정 때 그 날이 마감돼 있었으면 처리한 날에 센다. 세어지는 날이 닫힌 날(마감한 날, 마감 완료인 달의 날)이면 기록을 저장된 날로 옮겨 센다. 마감한 날은 settlement_closings 의 찍어 둔 값을 돌려준다. 서버 전용.';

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

  -- 같은 락을 fn_adjust_sale 이 잡는다. 합계에 들어간 조정은 closed_at 보다 먼저, 빠진 조정은 나중이다.
  perform pg_advisory_xact_lock(hashtextextended('settlement_closing', 0));

  return query
  insert into public.settlement_closings as sc
    (settlement_date, sale_amount, discount_amount, paid_amount, refund_amount, net_amount, closed_by, closed_at)
  select p_date,
         coalesce(sum(d.sale_amount), 0),
         coalesce(sum(d.discount_amount), 0),
         coalesce(sum(d.paid_amount), 0),
         coalesce(sum(d.refund_amount), 0),
         coalesce(sum(d.net_amount), 0),
         p_admin,
         clock_timestamp()
    from public.fn_settlement_days(p_tz, p_date, p_date) d
  returning sc.settlement_date, sc.sale_amount, sc.discount_amount, sc.paid_amount, sc.refund_amount, sc.net_amount, sc.closed_at;
end;
$$;

