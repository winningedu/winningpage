-- 매출 상세 줄의 상태 말(REV-01#12)에 필요한 주문 단위 값을 뷰에 싣는다. 칸은 직전 정의(20261208065715_revenue_manual_refund_available.sql) 맨 끝에 붙여 칸 순서가 같다.
-- 읽기 전용이다. 열린 신청과 이용권이 남은 항목의 정의는 아래 함수 하나씩에만 두고 수동처리 가능 여부, 환불 창 컨텍스트, 뷰가 같이 쓴다.
-- order_refunded_amount 는 처리완료 환불 신청과 처리완료 수동처리의 합이다. 현금처리중은 환불로 세지 않는다(결제완료에 머문다).
-- has_ledger_row 는 환불 처리 대장에 오르는 줄(처리완료, 현금처리중)이 두 원천 중 하나에라도 있는 주문이다. has_cash_pending 은 그중 현금처리중이 있는 주문이다.
-- open_refund_request_id 는 학부모 승인이 끝나 관리자가 처리할 수 있는 열린 신청의 id 다(매출 줄의 승인하기가 환불 금액 계산 창을 연다). 학부모 승인을 기다리는 신청은 싣지 않는다(남은 질문).
-- all_passes_revoked 는 이 주문 이용권이 있고 모두 거둔 주문이다(REV-01#12 첫 문장). max_refund_amount 는 REV-01-2#5의 최대 환불 금액이다.

create or replace function public.fn_order_has_open_refund_request(p_order_id text) returns boolean
  language sql stable security definer
  set search_path to 'public', 'pg_temp'
  as $$
  select exists (
    select 1
      from public.refund_requests r
     where r.order_id = p_order_id
       and r.status in ('requested', 'reviewing', 'approved', 'processing', 'cash_pending')
       and r.approval_status <> 'rejected');
$$;

comment on function public.fn_order_has_open_refund_request(text) is '열린 환불 신청이 있는지(REV-01#17). 접수, 검토중, 승인, 처리중, 현금처리중이고 학부모가 반려하지 않은 신청이다. 학부모 승인을 기다리는 신청은 열린 신청이다. 서버 함수와 매출 상세 뷰 안에서만 부른다.';

revoke all on function public.fn_order_has_open_refund_request(text) from public, anon, authenticated;

create or replace function public.fn_order_processable_refund_request(p_order_id text) returns bigint
  language sql stable security definer
  set search_path to 'public', 'pg_temp'
  as $$
  select r.id
    from public.refund_requests r
   where r.order_id = p_order_id
     and r.status in ('approved', 'processing', 'cash_pending')
     and r.approval_status = 'approved'
   order by r.id desc
   limit 1;
$$;

comment on function public.fn_order_processable_refund_request(text) is '열린 신청 가운데 학부모 승인이 끝나 관리자가 환불 금액 계산 창에서 처리할 수 있는 신청의 id. 없으면 null. 서버 함수와 매출 상세 뷰 안에서만 부른다.';

revoke all on function public.fn_order_processable_refund_request(text) from public, anon, authenticated;

create or replace function public.fn_order_item_live(p_order_item_id bigint) returns boolean
  language sql stable security definer
  set search_path to 'public', 'pg_temp'
  as $$
  select exists (
    select 1
      from public.program_access_grants g
     where g.order_item_id = p_order_item_id
       and g.revoked_at is null
       and case
             when g.granted_sessions is not null
               then g.granted_sessions - coalesce((
                      select sum(-l.delta)
                        from public.performance_credit_ledger l
                       where l.grant_id = g.id), 0) > 0
             else g.expires_at is null or g.expires_at > now()
           end);
$$;

comment on function public.fn_order_item_live(bigint) is '거두지 않은 이용권 가운데 남은 것이 있는 주문 항목인지(REV-01-2#10). 회차가 있으면 부여 회차에서 쓴 회차를 뺀 값이 1 이상, 회차가 없는 기간제는 만료 전이다. 예약 표가 이 저장소에 없어 아직 진행하지 않은 예약에 묶인 회차는 세지 않는다. 서버 함수와 매출 상세 뷰 안에서만 부른다.';

revoke all on function public.fn_order_item_live(bigint) from public, anon, authenticated;

create or replace function public.fn_order_has_live_pass(p_order_id text) returns boolean
  language sql stable security definer
  set search_path to 'public', 'pg_temp'
  as $$
  select exists (
    select 1
      from public.order_items oi
     where oi.order_id = p_order_id
       and public.fn_order_item_live(oi.id));
$$;

comment on function public.fn_order_has_live_pass(text) is '이용권이 남은 항목이 하나라도 있는 주문인지(REV-01-2#10). 서버 함수와 매출 상세 뷰 안에서만 부른다.';

revoke all on function public.fn_order_has_live_pass(text) from public, anon, authenticated;

create or replace function public.fn_order_all_passes_revoked(p_order_id text) returns boolean
  language sql stable security definer
  set search_path to 'public', 'pg_temp'
  as $$
  select exists (
    select 1
      from public.program_access_grants g
      join public.order_items oi on oi.id = g.order_item_id
     where oi.order_id = p_order_id)
    and not exists (
    select 1
      from public.program_access_grants g
      join public.order_items oi on oi.id = g.order_item_id
     where oi.order_id = p_order_id
       and g.revoked_at is null);
$$;

comment on function public.fn_order_all_passes_revoked(text) is '주문의 이용권이 있고 모두 거둔 주문인지(REV-01#12). 서버 함수와 매출 상세 뷰 안에서만 부른다.';

revoke all on function public.fn_order_all_passes_revoked(text) from public, anon, authenticated;

create or replace function public.fn_manual_refund_available(p_order_id text) returns boolean
  language sql stable security definer
  set search_path to 'public', 'pg_temp'
  as $$
  select coalesce((
    select o.status in ('paid', 'refunded')
           and public.fn_refund_max_amount(o.id) >= 1
           and not public.fn_order_has_open_refund_request(o.id)
           and not exists (
             select 1
               from public.manual_refunds m
              where m.order_id = o.id
                and m.status = 'processing')
      from public.orders o
     where o.id = p_order_id
  ), false);
$$;

create or replace function public.fn_manual_refund_context(p_order_id text) returns jsonb
  language plpgsql stable security definer
  set search_path to 'public', 'pg_temp'
  as $$
declare
  v_order        public.orders;
  v_payer_name   text;
  v_student_name text;
  v_tz           text;
  v_student_paid boolean;
  v_virtual      boolean;
  v_hint         jsonb;
  v_items        jsonb;
begin
  if not public.is_admin() then
    raise exception 'not_authorized' using errcode = '42501';
  end if;

  select * into v_order from public.orders where id = p_order_id;
  if not found then
    raise exception 'order_not_found' using errcode = 'WC010';
  end if;

  select p.name, nullif(btrim(p.time_zone), '') into v_payer_name, v_tz
    from public.profiles p
   where p.id = v_order.user_id;

  select p.name into v_student_name
    from public.profiles p
   where p.id = v_order.student_profile_id;

  v_student_paid := v_order.approval_method = 'consent_only';
  v_virtual := (v_order.raw -> 'virtualAccount') is not null
    and (v_order.raw -> 'virtualAccount') <> 'null'::jsonb;

  if v_student_paid then
    select jsonb_build_object(
             'bank', r.refund_bank,
             'account', r.refund_account,
             'holder', r.refund_holder,
             'parent_named', r.account_parent_named)
      into v_hint
      from public.refund_requests r
     where r.order_id = p_order_id
       and coalesce(btrim(r.refund_account), '') <> ''
     order by r.account_parent_named, r.id desc
     limit 1;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'order_item_id', oi.id,
           'name', oi.name,
           'live', public.fn_order_item_live(oi.id),
           'revoked', exists (
                        select 1 from public.program_access_grants g where g.order_item_id = oi.id)
                      and not exists (
                        select 1 from public.program_access_grants g
                         where g.order_item_id = oi.id and g.revoked_at is null)
         ) order by oi.id), '[]'::jsonb)
    into v_items
    from public.order_items oi
   where oi.order_id = p_order_id;

  return jsonb_build_object(
    'available', public.fn_manual_refund_available(p_order_id),
    'max_refund', public.fn_refund_max_amount(p_order_id),
    'order_status', v_order.status,
    'paid_at', v_order.paid_at,
    'list_amount', v_order.list_amount,
    'discount_amount', v_order.discount_amount,
    'amount', v_order.amount,
    'payer_name', v_payer_name,
    'student_name', v_student_name,
    'payer_time_zone', v_tz,
    'time_zone_missing', v_tz is null,
    'today_in_payer_zone', case when v_tz is null then null
                                else to_char(public.fn_local_date(now(), v_tz), 'YYYY-MM-DD') end,
    'paid_date_in_payer_zone', case when v_tz is null or v_order.paid_at is null then null
                                    else to_char(public.fn_local_date(v_order.paid_at, v_tz), 'YYYY-MM-DD') end,
    'is_virtual_account', v_virtual,
    'student_paid', v_student_paid,
    'refund_account_hint', v_hint,
    'has_live_pass', exists (
      select 1 from jsonb_array_elements(v_items) e where (e ->> 'live')::boolean),
    'items', v_items
  );
end;
$$;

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
            "sum"((COALESCE("oi"."list_price", "oi"."price", 0) * COALESCE("oi"."quantity", 1))) OVER (PARTITION BY "oi"."order_id") AS "order_list_total"
           FROM ("public"."order_items" "oi"
             JOIN "public"."orders" "o" ON (("o"."id" = "oi"."order_id")))
        ), "item_amounts" AS (
         SELECT "b"."order_item_id",
            "b"."order_id",
            "b"."service_key",
            "b"."item_name",
            "b"."quantity",
            "b"."list_amount",
            "b"."payer_profile_id",
            "b"."student_profile_id",
            "b"."order_discount_amount",
            "b"."paid_at",
            "b"."order_status",
            "b"."method",
            "b"."raw",
            "b"."order_list_total",
                CASE
                    WHEN ("b"."order_list_total" > 0) THEN "round"(((("b"."order_discount_amount")::numeric * ("b"."list_amount")::numeric) / ("b"."order_list_total")::numeric))
                    ELSE (0)::numeric
                END AS "discount_amount"
           FROM "item_base" "b"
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
    "public"."fn_refund_max_amount"("a"."order_id") AS "max_refund_amount"
   FROM (((("item_amounts" "a"
     LEFT JOIN "public"."profiles" "payer" ON (("payer"."id" = "a"."payer_profile_id")))
     LEFT JOIN "public"."profiles" "student" ON (("student"."id" = "a"."student_profile_id")))
     LEFT JOIN LATERAL ( SELECT "sum"("r"."amount") AS "refunded_amount"
           FROM "public"."refund_requests" "r"
          WHERE (("r"."order_item_id" = "a"."order_item_id") AND ("r"."status" = 'completed'::"text"))) "refund" ON (true))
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
  WHERE (("a"."order_status" = ANY (ARRAY['paid'::"text", 'refunded'::"text"])) OR (EXISTS ( SELECT 1
           FROM "public"."refund_requests" "sr"
          WHERE (("sr"."order_id" = "a"."order_id") AND "sr"."created_by_system"))));
