-- 환불 처리 대장 정정(REV-04#8). 송금하지 못한 "현금처리중" 줄은 그 줄의 음수 금액인 정정 줄 하나로만 거둔다.
-- 원래 줄은 금액, 계좌, 올라간 날을 그대로 두고 상태만 정정으로 보이며, 원래 줄과 정정 줄은 다른 대장 줄과 같이 대장 뷰에 오른다.
-- 신청에서 온 줄이면 그 신청은 승인으로 돌아가 다시 환불처리할 수 있어, 원래 줄은 정정할 때 이 표에 그대로 찍어 둔다(신청 행은 다시 처리하면 값이 바뀐다).
-- 수동처리 줄은 manual_refunds 의 상태를 corrected 로 옮겨 현금 완료와 최대 환불 금액에서 빠진다.
-- 최대 환불 금액(fn_refund_max_amount)은 현금처리중과 처리완료만 빼므로 원래 줄이 빠지는 것으로 정정 줄의 음수와 같은 값이 된다.

-- 1. 정정 줄 표. 쓰기는 서버 함수(fn_correct_refund_ledger_line)로만 하고 브라우저 토큰은 관리자 조회만 한다.
create table public.refund_ledger_corrections (
  id bigint generated always as identity primary key,
  source text not null check (source in ('request', 'manual')),
  source_id bigint not null,
  order_id text not null references public.orders (id),
  amount integer not null check (amount > 0),
  refund_method text,
  original_processed_at timestamp with time zone not null,
  original_processed_by uuid references public.profiles (id) on delete set null,
  original_reason text,
  original_admin_memo text,
  original_request_date date,
  student_profile_id uuid references public.profiles (id) on delete set null,
  payer_user_id uuid references public.profiles (id) on delete set null,
  program_name text,
  service_key text,
  refund_bank text,
  refund_account text,
  refund_holder text,
  account_parent_named boolean not null default false,
  reason text not null check (char_length(btrim(reason)) between 1 and 200),
  corrected_by uuid references public.profiles (id) on delete set null,
  created_at timestamp with time zone not null default now()
);

comment on table public.refund_ledger_corrections is '환불 처리 대장 정정 줄(REV-04#8). 한 줄은 정정한 현금처리중 줄의 원래 값(original_*, 금액, 계좌)이고 amount 는 거둔 금액의 양수다. 대장 뷰가 원래 줄(상태 정정)과 음수 정정 줄 둘로 싣는다. 서버 함수만 쓴다.';
comment on column public.refund_ledger_corrections.reason is '정정 사유. 꼭 받는다(200자까지).';
comment on column public.refund_ledger_corrections.corrected_by is '정정한 관리자. 시각은 created_at 이고 정정 줄이 대장에 올라간 시각이다.';
comment on column public.refund_ledger_corrections.original_processed_at is '원래 줄이 현금처리중으로 대장에 올라간 시각이다. 대장 뷰의 원래 줄이 이 날로 센다.';

create index refund_ledger_corrections_source_idx on public.refund_ledger_corrections (source, source_id);
create index refund_ledger_corrections_order_idx on public.refund_ledger_corrections (order_id);

alter table public.refund_ledger_corrections enable row level security;

create policy refund_ledger_corrections_admin_select on public.refund_ledger_corrections for select to authenticated using (public.is_admin());

revoke all on table public.refund_ledger_corrections from public, anon, authenticated;
grant select on table public.refund_ledger_corrections to authenticated;
grant all on table public.refund_ledger_corrections to service_role;

create or replace trigger trg_qa_admin_write_block before insert or delete or update on public.refund_ledger_corrections for each statement execute function public.fn_block_qa_admin_write();

-- 2. 수동처리 줄은 정정하면 corrected 로 옮긴다.
alter table public.manual_refunds drop constraint manual_refunds_status_check;
alter table public.manual_refunds add constraint manual_refunds_status_check check (status in ('processing', 'completed', 'cash_pending', 'failed', 'corrected'));

-- 3. 정정 함수. 행을 잠근 뒤 현금처리중일 때만 원래 줄을 찍고 신청은 승인으로 돌린다. 현금처리중이 아니면(처리완료, 이미 정정) WC036 이다.
create or replace function public.fn_correct_refund_ledger_line(p_source text, p_id bigint, p_reason text)
 returns bigint
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $$
declare
  v_reason text := btrim(coalesce(p_reason, ''));
  v_req    public.refund_requests;
  v_man    public.manual_refunds;
  v_id     bigint;
begin
  if not public.fn_admin_can('refundRequests', 'edit') then
    raise exception 'not_authorized' using errcode = '42501';
  end if;

  if p_source not in ('request', 'manual') or p_id is null then
    raise exception 'refund_correction_source_invalid' using errcode = '22023';
  end if;

  if btrim(coalesce(p_reason, '')) = '' or char_length(v_reason) > 200 then
    raise exception 'refund_correction_reason_required' using errcode = '22023';
  end if;

  if p_source = 'request' then
    select * into v_req from public.refund_requests where id = p_id for update;
    if not found then
      raise exception 'refund_request_not_found' using errcode = 'WC026';
    end if;
    if v_req.status <> 'cash_pending' then
      raise exception 'refund_correction_not_allowed'
        using errcode = 'WC036',
              detail  = format('refund_request_id=%s status=%s', p_id, v_req.status);
    end if;

    insert into public.refund_ledger_corrections (
      source, source_id, order_id, amount, refund_method, original_processed_at, original_processed_by,
      original_reason, original_admin_memo, student_profile_id, payer_user_id, program_name, service_key,
      refund_bank, refund_account, refund_holder, account_parent_named, reason, corrected_by
    ) values (
      'request', v_req.id, v_req.order_id, v_req.amount, v_req.refund_method, v_req.cash_pending_at, v_req.processed_by,
      v_req.reason, v_req.admin_memo, v_req.student_profile_id, v_req.user_id, v_req.order_name,
      (select oi.service_key from public.order_items oi where oi.id = v_req.order_item_id),
      v_req.refund_bank, v_req.refund_account, v_req.refund_holder, v_req.account_parent_named, v_reason, auth.uid()
    ) returning id into v_id;

    -- 신청은 승인으로 돌아가 다시 환불처리할 수 있다. 받은 계좌는 미리 채움으로 남긴다.
    update public.refund_requests
       set status          = 'approved',
           refund_method   = null,
           cash_pending_at = null
     where id = v_req.id;
  else
    select * into v_man from public.manual_refunds where id = p_id for update;
    if not found then
      raise exception 'refund_request_not_found' using errcode = 'WC026';
    end if;
    if v_man.status <> 'cash_pending' then
      raise exception 'refund_correction_not_allowed'
        using errcode = 'WC036',
              detail  = format('manual_refund_id=%s status=%s', p_id, v_man.status);
    end if;

    insert into public.refund_ledger_corrections (
      source, source_id, order_id, amount, refund_method, original_processed_at, original_processed_by,
      original_reason, original_request_date, student_profile_id, payer_user_id, program_name, service_key,
      refund_bank, refund_account, refund_holder, account_parent_named, reason, corrected_by
    ) values (
      'manual', v_man.id, v_man.order_id, v_man.amount, v_man.refund_method, v_man.cash_pending_at, v_man.processed_by,
      v_man.reason, v_man.request_date,
      (select o.student_profile_id from public.orders o where o.id = v_man.order_id),
      v_man.payer_user_id,
      (select o.order_name from public.orders o where o.id = v_man.order_id),
      (select oi.service_key from public.order_items oi where oi.order_id = v_man.order_id order by oi.id limit 1),
      v_man.refund_bank, v_man.refund_account, v_man.refund_holder, v_man.account_parent_named, v_reason, auth.uid()
    ) returning id into v_id;

    update public.manual_refunds set status = 'corrected' where id = v_man.id;
  end if;

  return v_id;
end;
$$;

comment on function public.fn_correct_refund_ledger_line(text, bigint, text) is '환불 처리 대장 정정(REV-04#8). 환불처리 권한(refundRequests edit)이 있는 관리자가 사유와 함께 현금처리중 줄 하나를 거둔다. 원래 줄을 정정 표에 찍고 신청은 승인으로, 수동처리 줄은 corrected 로 옮긴다. 현금처리중이 아닌 줄은 WC036, 사유가 비면 22023, 정정 표의 id 를 돌려준다.';

revoke all on function public.fn_correct_refund_ledger_line(text, bigint, text) from public, anon;
grant execute on function public.fn_correct_refund_ledger_line(text, bigint, text) to authenticated;

-- 4. 대장 뷰. 직전 정의(20261211080825_refund_ledger_service_key.sql)에 원래 줄(정정)과 음수 정정 줄 두 갈래를 더했다. 열은 그대로다.
-- 원래 줄은 올라간 시각과 금액을 그대로 두고 상태만 corrected 이며 source 는 corrected, 정정 줄은 올라간 시각이 정정한 시각이고 source 는 correction 이다.
-- 줄은 (source, id)로 가른다. 정정 표의 id 를 두 줄이 같이 쓰되 source 가 달라 겹치지 않는다.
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
    concat_ws(' ', "r"."reason", ('(온라인 신청 #' || "r"."id" || ' 연계)')) AS "reason_label",
    'request'::"text" AS "source",
    NULL::"date" AS "request_date",
    ( SELECT "oi"."service_key"
           FROM "public"."order_items" "oi"
          WHERE ("oi"."id" = "r"."order_item_id")) AS "service_key"
   FROM ((((("public"."refund_requests" "r"
     LEFT JOIN "public"."orders" "o" ON (("o"."id" = "r"."order_id")))
     LEFT JOIN "public"."profiles" "student" ON (("student"."id" = "r"."student_profile_id")))
     LEFT JOIN "public"."profiles" "payer" ON (("payer"."id" = "r"."user_id")))
     LEFT JOIN "public"."profiles" "handler" ON (("handler"."id" = "r"."processed_by")))
     LEFT JOIN "public"."tenants" "tenant" ON (("tenant"."id" = COALESCE("student"."tenant_id", "payer"."tenant_id"))))
  WHERE (("r"."status" = ANY (ARRAY['completed'::"text", 'cash_pending'::"text"])) AND (NOT "public"."fn_test_payment_held"("o"."is_test_payment")))
UNION ALL
 SELECT "m"."id",
    "m"."completed_at",
    "m"."order_id",
    COALESCE("student"."name", "payer"."name") AS "student_name",
    COALESCE("student"."org_code", "payer"."org_code") AS "org_code",
    "o"."order_name" AS "program_name",
    "o"."amount" AS "paid_amount",
    "m"."amount" AS "refund_amount",
    "m"."refund_method",
    "handler"."name" AS "processed_by_name",
    "m"."reason",
    NULL::"text" AS "admin_memo",
    "m"."status",
    "tenant"."name" AS "tenant_name",
    COALESCE("m"."cash_pending_at", "m"."completed_at") AS "processed_at",
    ("m"."toss_cancel" ->> 'transactionKey'::"text") AS "transaction_key",
    "m"."transfer_proof",
    concat_ws(' ', "m"."reason", '(수기 접수)') AS "reason_label",
    'manual'::"text" AS "source",
    "m"."request_date" AS "request_date",
    ( SELECT "oi"."service_key"
           FROM "public"."order_items" "oi"
          WHERE ("oi"."order_id" = "m"."order_id")
          ORDER BY "oi"."id"
         LIMIT 1) AS "service_key"
   FROM ((((("public"."manual_refunds" "m"
     LEFT JOIN "public"."orders" "o" ON (("o"."id" = "m"."order_id")))
     LEFT JOIN "public"."profiles" "student" ON (("student"."id" = "o"."student_profile_id")))
     LEFT JOIN "public"."profiles" "payer" ON (("payer"."id" = "m"."payer_user_id")))
     LEFT JOIN "public"."profiles" "handler" ON (("handler"."id" = "m"."processed_by")))
     LEFT JOIN "public"."tenants" "tenant" ON (("tenant"."id" = COALESCE("student"."tenant_id", "payer"."tenant_id"))))
  WHERE (("m"."status" = ANY (ARRAY['completed'::"text", 'cash_pending'::"text"])) AND (NOT "public"."fn_test_payment_held"("o"."is_test_payment")))
UNION ALL
 SELECT "c"."id",
    NULL::timestamp with time zone AS "completed_at",
    "c"."order_id",
    COALESCE("student"."name", "payer"."name") AS "student_name",
    COALESCE("student"."org_code", "payer"."org_code") AS "org_code",
    "c"."program_name",
    "o"."amount" AS "paid_amount",
    "c"."amount" AS "refund_amount",
    "c"."refund_method",
    "handler"."name" AS "processed_by_name",
    "c"."original_reason" AS "reason",
    "c"."original_admin_memo" AS "admin_memo",
    'corrected'::"text" AS "status",
    "tenant"."name" AS "tenant_name",
    "c"."original_processed_at" AS "processed_at",
    NULL::"text" AS "transaction_key",
    NULL::"text" AS "transfer_proof",
    CASE
        WHEN ("c"."source" = 'request'::"text") THEN concat_ws(' ', "c"."original_reason", ('(온라인 신청 #' || "c"."source_id" || ' 연계)'))
        ELSE concat_ws(' ', "c"."original_reason", '(수기 접수)')
    END AS "reason_label",
    'corrected'::"text" AS "source",
    "c"."original_request_date" AS "request_date",
    "c"."service_key"
   FROM ((((("public"."refund_ledger_corrections" "c"
     LEFT JOIN "public"."orders" "o" ON (("o"."id" = "c"."order_id")))
     LEFT JOIN "public"."profiles" "student" ON (("student"."id" = "c"."student_profile_id")))
     LEFT JOIN "public"."profiles" "payer" ON (("payer"."id" = "c"."payer_user_id")))
     LEFT JOIN "public"."profiles" "handler" ON (("handler"."id" = "c"."original_processed_by")))
     LEFT JOIN "public"."tenants" "tenant" ON (("tenant"."id" = COALESCE("student"."tenant_id", "payer"."tenant_id"))))
  WHERE (NOT "public"."fn_test_payment_held"("o"."is_test_payment"))
UNION ALL
 SELECT "c"."id",
    NULL::timestamp with time zone AS "completed_at",
    "c"."order_id",
    COALESCE("student"."name", "payer"."name") AS "student_name",
    COALESCE("student"."org_code", "payer"."org_code") AS "org_code",
    "c"."program_name",
    "o"."amount" AS "paid_amount",
    -"c"."amount" AS "refund_amount",
    "c"."refund_method",
    "handler"."name" AS "processed_by_name",
    "c"."reason",
    NULL::"text" AS "admin_memo",
    'corrected'::"text" AS "status",
    "tenant"."name" AS "tenant_name",
    "c"."created_at" AS "processed_at",
    NULL::"text" AS "transaction_key",
    NULL::"text" AS "transfer_proof",
    concat_ws(' ', "c"."reason", ('(정정, 원래 줄 ' || CASE WHEN ("c"."source" = 'request'::"text") THEN '신청 #' ELSE '수동처리 #' END || "c"."source_id" || ')')) AS "reason_label",
    'correction'::"text" AS "source",
    NULL::"date" AS "request_date",
    "c"."service_key"
   FROM ((((("public"."refund_ledger_corrections" "c"
     LEFT JOIN "public"."orders" "o" ON (("o"."id" = "c"."order_id")))
     LEFT JOIN "public"."profiles" "student" ON (("student"."id" = "c"."student_profile_id")))
     LEFT JOIN "public"."profiles" "payer" ON (("payer"."id" = "c"."payer_user_id")))
     LEFT JOIN "public"."profiles" "handler" ON (("handler"."id" = "c"."corrected_by")))
     LEFT JOIN "public"."tenants" "tenant" ON (("tenant"."id" = COALESCE("student"."tenant_id", "payer"."tenant_id"))))
  WHERE (NOT "public"."fn_test_payment_held"("o"."is_test_payment"));
