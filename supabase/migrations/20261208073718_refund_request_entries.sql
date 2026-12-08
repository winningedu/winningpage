-- 환불 신청 내역 목록의 원천 뷰(REV-02#5). 신청 행 전체에 그 주문을 학생이 결제했는지(student_paid)를 더한다.
-- 학생이 결제한 주문의 7일 안 청약철회 신청이 학부모 승인을 기다리는 동안 접수 상태에서도 "반려"를 보이는 판정(fn_admin_transition_refund)에 쓴다.
-- r.* 는 만든 시점의 칸을 고정한다. security_invoker 라 refund_requests 와 orders 의 RLS 가 그대로 적용된다.

create or replace view public.admin_refund_request_entries
  with (security_invoker = on) as
  select r.*,
         o.user_id = o.student_profile_id
           as student_paid
    from public.refund_requests r
    left join public.orders o on o.id = r.order_id;

comment on view public.admin_refund_request_entries is '「환불 신청 내역」 화면의 원천(REV-02#5). refund_requests 행 전체와 student_paid(그 주문을 결제한 사람이 이용 학생 본인인지)를 싣는다. 읽기 전용이다. 쓰기는 refund_requests 로 한다. security_invoker=on 이라 원 표의 RLS 가 그대로 적용된다.';

revoke all on public.admin_refund_request_entries from public;
revoke all on public.admin_refund_request_entries from anon;
grant select on public.admin_refund_request_entries to authenticated;
grant select on public.admin_refund_request_entries to service_role;
