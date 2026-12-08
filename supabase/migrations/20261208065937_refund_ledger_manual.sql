-- 환불 처리 대장(REV-04)이 온라인 신청 줄과 수동처리 줄(manual_refunds)을 합쳐 싣는다. 직전 정의(20261207142150_settlement_closed_days.sql)의 칸 이름과 형은 그대로고
-- source('request' 또는 'manual')와 request_date(수동처리만 값이 있고 온라인 신청은 null)를 맨 끝에 붙였다.
-- 두 원천의 id 는 겹칠 수 있으니 줄은 (source, id)로 가른다. 수동처리 줄은 처리완료와 현금처리중만 싣는다(처리 중 예약과 결제사가 거절한 건은 싣지 않는다).
-- 처리일(processed_at)은 온라인 신청과 같은 규칙이다. fn_settlement_days 는 이 뷰를 처리일로 모으므로 고치지 않아도 수동처리 줄이 같은 날에 센다.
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
    NULL::"date" AS "request_date"
   FROM ((((("public"."refund_requests" "r"
     LEFT JOIN "public"."orders" "o" ON (("o"."id" = "r"."order_id")))
     LEFT JOIN "public"."profiles" "student" ON (("student"."id" = "r"."student_profile_id")))
     LEFT JOIN "public"."profiles" "payer" ON (("payer"."id" = "r"."user_id")))
     LEFT JOIN "public"."profiles" "handler" ON (("handler"."id" = "r"."processed_by")))
     LEFT JOIN "public"."tenants" "tenant" ON (("tenant"."id" = COALESCE("student"."tenant_id", "payer"."tenant_id"))))
  WHERE ("r"."status" = ANY (ARRAY['completed'::"text", 'cash_pending'::"text"]))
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
    "m"."request_date" AS "request_date"
   FROM ((((("public"."manual_refunds" "m"
     LEFT JOIN "public"."orders" "o" ON (("o"."id" = "m"."order_id")))
     LEFT JOIN "public"."profiles" "student" ON (("student"."id" = "o"."student_profile_id")))
     LEFT JOIN "public"."profiles" "payer" ON (("payer"."id" = "m"."payer_user_id")))
     LEFT JOIN "public"."profiles" "handler" ON (("handler"."id" = "m"."processed_by")))
     LEFT JOIN "public"."tenants" "tenant" ON (("tenant"."id" = COALESCE("student"."tenant_id", "payer"."tenant_id"))))
  WHERE ("m"."status" = ANY (ARRAY['completed'::"text", 'cash_pending'::"text"]));

comment on view public.admin_refund_ledger is '「환불 처리 대장」 화면의 원천(REV-04). 온라인 신청 줄(source = request)과 수동처리 줄(source = manual)을 합친다. 완료 건과 진행 중인 현금처리중 건을 함께 싣는다. 처리일(processed_at)은 대장에 올라간 시각이다. 현금 환급은 현금처리중으로 넘긴 시각이고 완료해도 바뀌지 않으며, 카드 환불은 완료 시각이다. 결제사 거래번호는 토스 취소 응답의 transactionKey, 송금 증빙은 transfer_proof. reason_label 은 사유에 접수 경로 꼬리표를 붙인 값이다(수동처리는 (수기 접수)). request_date 는 수동처리의 요청일이다. 두 원천의 id 가 겹칠 수 있어 줄은 (source, id)로 가른다. security_invoker=on 이라 refund_requests 와 manual_refunds 의 RLS 가 그대로 적용된다.';
