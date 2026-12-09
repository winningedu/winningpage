-- 매출 상세 줄이 수동처리 가능 여부(fn_manual_refund_available)를 싣는다(REV-01#17). 칸을 맨 끝에 붙여 직전 뷰와 칸 순서가 같다.
-- 직전 정의(20261207050908_auto_cancel_refund.sql)에서 칸 하나만 더했다.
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
    "public"."fn_manual_refund_available"("a"."order_id") AS "manual_refund_available"
   FROM ((("item_amounts" "a"
     LEFT JOIN "public"."profiles" "payer" ON (("payer"."id" = "a"."payer_profile_id")))
     LEFT JOIN "public"."profiles" "student" ON (("student"."id" = "a"."student_profile_id")))
     LEFT JOIN LATERAL ( SELECT "sum"("r"."amount") AS "refunded_amount"
           FROM "public"."refund_requests" "r"
          WHERE (("r"."order_item_id" = "a"."order_item_id") AND ("r"."status" = 'completed'::"text"))) "refund" ON (true))
  WHERE (("a"."order_status" = ANY (ARRAY['paid'::"text", 'refunded'::"text"])) OR (EXISTS ( SELECT 1
           FROM "public"."refund_requests" "sr"
          WHERE (("sr"."order_id" = "a"."order_id") AND "sr"."created_by_system"))));
