-- 환불 표의 관리자 RLS 를 환불 처리 권한(REV-01#19)으로 맞춘다. 조회는 view, 쓰기는 edit 다. is_admin 만으로는 열지 않는다.
-- 환불 처리 대장 뷰(admin_refund_ledger)와 매출 뷰가 security_invoker 라 이 정책을 그대로 따른다.
-- 직전 정의: refund_requests 세 정책과 refunds_admin_all 은 20261123153447, manual_refunds_admin_select 는 20261208065524.

alter policy "refund_requests select own" on public.refund_requests
  using (auth.uid() = student_profile_id or auth.uid() = parent_profile_id or public.fn_admin_can('refundRequests', 'view'));

alter policy refund_requests_admin_select_all on public.refund_requests
  using (public.fn_admin_can('refundRequests', 'view'));

alter policy refund_requests_admin_update_all on public.refund_requests
  using (public.fn_admin_can('refundRequests', 'edit'))
  with check (public.fn_admin_can('refundRequests', 'edit'));

alter policy refunds_admin_all on public.refunds
  using (public.fn_admin_can('refundRequests', 'edit'))
  with check (public.fn_admin_can('refundRequests', 'edit'));

alter policy manual_refunds_admin_select on public.manual_refunds
  using (public.fn_admin_can('refundRequests', 'view'));
