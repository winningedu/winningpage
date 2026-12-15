-- 늦게 온 결제를 시스템이 자동 취소했을 때 결제한 사람에게 보낸 "결제 자동 취소 안내"의 결과를 주문에 남긴다(REV-02#1.16).
-- 휴대폰이 없거나 보내지 못한 때(no_phone, failed)를 마이페이지 결제 내역에 보이기 위해서다. 값이 없으면 안내 대상이 아니거나 아직 보내지 않았다.

ALTER TABLE "public"."orders"
  ADD COLUMN "payer_notice_state" text
  CONSTRAINT "orders_payer_notice_state_check" CHECK ("payer_notice_state" IN ('sent', 'failed', 'no_phone'));

COMMENT ON COLUMN "public"."orders"."payer_notice_state" IS '결제 자동 취소 안내 알림톡 결과. sent 보냄, failed 보내지 못함, no_phone 결제한 사람 휴대폰이 없음. null 은 해당 없음.';
