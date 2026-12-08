-- 수동처리 가능 여부(REV-01#17). 결제가 끝나고 최대 환불 금액이 1원 이상이며 열린 신청이 없는 주문이면 참이다.
-- 열린 신청은 환불 신청(refund_requests)의 접수, 검토중, 승인, 처리중, 현금처리중이다. 학부모가 반려한 신청은 처리 상태가 접수여도 열린 신청으로 보지 않고,
-- 학부모 승인을 기다리는 신청(approval_status = requested)은 열린 신청으로 본다. 처리 중인 수동처리 예약도 막는다(다른 창이 같은 돈을 또 돌려주지 못하게).
-- 신청 없이 현금처리중인 수동처리 건은 막지 않는다.
-- 매출취소(REV-05)는 아직 저장하는 곳이 없어 주문 상태 paid, refunded 만 본다. 저장하는 곳이 생기면 이 함수에 조건을 더한다.
-- 매출 상세 뷰(admin_revenue_items)가 서버 키로 읽으므로 관리자 확인을 하지 않는다.

create or replace function public.fn_manual_refund_available(p_order_id text) returns boolean
  language sql stable security definer
  set search_path to 'public', 'pg_temp'
  as $$
  select coalesce((
    select o.status in ('paid', 'refunded')
           and public.fn_refund_max_amount(o.id) >= 1
           and not exists (
             select 1
               from public.refund_requests r
              where r.order_id = o.id
                and r.status in ('requested', 'reviewing', 'approved', 'processing', 'cash_pending')
                and r.approval_status <> 'rejected')
           and not exists (
             select 1
               from public.manual_refunds m
              where m.order_id = o.id
                and m.status = 'processing')
      from public.orders o
     where o.id = p_order_id
  ), false);
$$;

comment on function public.fn_manual_refund_available(text) is '수동처리 가능 여부(REV-01#17). 결제 끝난 주문, 최대 환불 금액 1원 이상, 열린 신청 없음(학부모 반려 신청 제외, 학부모 승인 대기 신청 포함, 처리 중 수동처리 예약 포함). 서버 함수와 매출 상세 뷰 안에서만 부른다.';

revoke all on function public.fn_manual_refund_available(text) from public, anon, authenticated;
