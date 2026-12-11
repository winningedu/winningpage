-- 통합: 매출 상세 줄의 할인금액 정본 식(20261211080334)에 매출조정과 매출취소 반영(20261211062917)을 합친다.
-- 20261211080334 는 매출조정 이전의 뷰(20261211035415)에서 갈라져 매출조정(sale_adjustments)과
-- 매출취소(sale_cancellations)의 반영이 빠져 있다. 두 정의를 하나로 합친 뷰다.
-- 열과 타입은 그대로라 CREATE OR REPLACE 가 권한을 유지한다.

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
            ("oi"."price" * COALESCE("oi"."quantity", 1)) AS "price_amount",
            -- 쿠폰을 나누는 개별 정가. 패키지 줄은 구성 개별 정가의 합이다(fn_order_paid_split 과 같은 식).
            (COALESCE(( SELECT "sum"(COALESCE(("c"."value" ->> 'list_price')::bigint, ("oi"."list_price")::bigint))
                   FROM "jsonb_array_elements"(
                          CASE
                              WHEN ("jsonb_typeof"("t"."components") = 'array'::"text") THEN "t"."components"
                              ELSE '[]'::"jsonb"
                          END) "c"("value")), ("oi"."list_price")::bigint, (0)::bigint) * COALESCE("oi"."quantity", 1)) AS "list_weight",
            "o"."amount" AS "order_amount",
            "o"."paid_at",
            "o"."status" AS "order_status",
            "o"."method",
            "o"."raw",
            min("oi"."id") OVER (PARTITION BY "oi"."order_id") AS "first_order_item_id"
           FROM (("public"."order_items" "oi"
             JOIN "public"."orders" "o" ON (("o"."id" = "oi"."order_id")))
             LEFT JOIN LATERAL ( SELECT (COALESCE("oi"."entitlement_snapshot", "public"."fn_product_entitlement_terms"("p"."id")) -> 'components'::"text") AS "components"
                   FROM (( SELECT 1) "one"
                     LEFT JOIN "public"."products" "p" ON ((("p"."id" = "oi"."product_id") OR (("oi"."product_id" IS NULL) AND ("p"."slug" = "oi"."product_slug")))))
                 LIMIT 1) "t" ON (true))
          WHERE (NOT "public"."fn_test_payment_held"("o"."is_test_payment"))
        ), "order_totals" AS (
         SELECT "b".*,
            GREATEST(("sum"("b"."price_amount") OVER (PARTITION BY "b"."order_id") - "b"."order_amount"), (0)::bigint) AS "coupon_discount",
            "sum"("b"."list_weight") OVER (PARTITION BY "b"."order_id") AS "order_weight_total"
           FROM "item_base" "b"
        ), "item_amounts" AS (
         SELECT "t".order_item_id, "t".order_id, "t".service_key, "t".item_name, "t".quantity,
            COALESCE("adj"."after_list", "t"."list_amount") AS "list_amount",
            "t".payer_profile_id, "t".student_profile_id, "t".price_amount, "t".list_weight, "t".order_amount,
            "t".paid_at, "t".order_status, "t".method, "t".raw, "t".first_order_item_id,
            "t".coupon_discount, "t".order_weight_total,
            -- 매출조정이 있으면 조정한 할인금액이 우선한다. 없으면 상품 자체 할인은 그 줄에 두고, 쿠폰 할인만 개별 정가 비율로 나눠 원 미만을 버린다.
            COALESCE(("adj"."after_discount")::numeric,
                (("t"."list_amount" - "t"."price_amount")::numeric + COALESCE("div"(("t"."coupon_discount")::numeric * ("t"."list_weight")::numeric, NULLIF("t"."order_weight_total", (0)::numeric)), (0)::numeric))) AS "discount_amount"
           FROM "order_totals" "t"
             LEFT JOIN LATERAL ( SELECT "sa"."after_list",
                    "sa"."after_discount"
                   FROM "public"."sale_adjustments" "sa"
                  WHERE ("sa"."order_item_id" = "t"."order_item_id")
                  ORDER BY "sa"."id" DESC
                 LIMIT 1) "adj" ON (true)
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
