-- 환불 신청 상세와 대장 상세에 지연배상금을 남긴다(REV-02#1.17, REV-02#1.18).
-- 1. card_bill_paid_on: 카드와 간편결제 건에서 관리자가 넣는, 결제한 사람이 카드 대금을 낸 날(날짜로 저장한다).
-- 2. late_compensation: 회사 계좌에서 보낸 지연배상금 기록(금액, 송금 시각, 계좌, 처리자). 환불이 아니라 따로 보내는 돈이라
--    amount 와 대장의 환불금액에 넣지 않는다. 자동 취소 실패 신청에만 둔다.
-- 3. 대장 뷰: 직전 정의(20261211140512_refund_ledger_correction.sql)에 열 late_compensation 을 맨 끝에 더했다. 계좌번호는 끝 네 자리만 남기고 가리며 처리자는 이름으로 바꾼다.

alter table public.refund_requests
  add column card_bill_paid_on date,
  add column late_compensation jsonb;

alter table public.refund_requests
  add constraint refund_requests_late_compensation_system_check
  check (late_compensation is null or created_by_system);

alter table public.refund_requests
  add constraint refund_requests_card_bill_paid_on_system_check
  check (card_bill_paid_on is null or created_by_system);

comment on column public.refund_requests.card_bill_paid_on is '카드와 간편결제 자동 취소 실패 신청에서 결제한 사람이 카드 대금을 낸 날(관리자가 넣는다). 지연배상금 셈의 시작일이다.';
comment on column public.refund_requests.late_compensation is '지연배상금 송금 기록 {amount, late_days, sent_at, bank, account, holder, by}. 환불이 아니라 회사가 따로 보내는 돈이라 amount 열과 대장 환불금액에 넣지 않는다.';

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
          WHERE ("oi"."id" = "r"."order_item_id")) AS "service_key",
    CASE
        WHEN "r"."late_compensation" IS NULL THEN NULL::"jsonb"
        ELSE ("r"."late_compensation" - 'account' - 'by') || "jsonb_build_object"(
            'account_masked', repeat('*', greatest(char_length("r"."late_compensation" ->> 'account') - 4, 0)) || right("r"."late_compensation" ->> 'account', 4),
            'by_name', ( SELECT "p"."name" FROM "public"."profiles" "p" WHERE "p"."id" = ("r"."late_compensation" ->> 'by')::"uuid"))
    END AS "late_compensation"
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
         LIMIT 1) AS "service_key",
    NULL::"jsonb" AS "late_compensation"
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
    "c"."service_key",
    NULL::"jsonb" AS "late_compensation"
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
    "c"."service_key",
    NULL::"jsonb" AS "late_compensation"
   FROM ((((("public"."refund_ledger_corrections" "c"
     LEFT JOIN "public"."orders" "o" ON (("o"."id" = "c"."order_id")))
     LEFT JOIN "public"."profiles" "student" ON (("student"."id" = "c"."student_profile_id")))
     LEFT JOIN "public"."profiles" "payer" ON (("payer"."id" = "c"."payer_user_id")))
     LEFT JOIN "public"."profiles" "handler" ON (("handler"."id" = "c"."corrected_by")))
     LEFT JOIN "public"."tenants" "tenant" ON (("tenant"."id" = COALESCE("student"."tenant_id", "payer"."tenant_id"))))
  WHERE (NOT "public"."fn_test_payment_held"("o"."is_test_payment"));
