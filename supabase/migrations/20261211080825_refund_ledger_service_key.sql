-- 환불 처리 대장에 서비스 열을 더한다. 매출 화면의 환불, 환불예정 카드가 서비스 탭으로 거른다(REV-01#6.7).
-- 온라인 신청 줄은 그 신청의 상품 줄, 수동처리 줄은 매출 상세 뷰처럼 주문의 첫 줄을 따른다.
-- 직전 정의(20261210212500_test_payment_sandbox.sql)에서 마지막 열 service_key 만 더했다. 권한은 CREATE OR REPLACE 가 유지한다.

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
  WHERE (("m"."status" = ANY (ARRAY['completed'::"text", 'cash_pending'::"text"])) AND (NOT "public"."fn_test_payment_held"("o"."is_test_payment")));
