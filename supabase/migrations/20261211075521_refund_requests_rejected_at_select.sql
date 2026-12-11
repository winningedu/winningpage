-- 20261211060735_refund_request_memo.sql 의 칸 단위 SELECT 권한 뒤에 더한 refund_account_rejected_at 을 마이페이지 결제 내역(api/_routes/mypage/orders.ts)이 호출자 토큰으로 읽는다.
grant select (refund_account_rejected_at) on table public.refund_requests to authenticated;
