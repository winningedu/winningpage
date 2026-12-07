-- 늦은 승인 자동 취소가 토스로 나가기 전에 취소해도 되는지 주문 잠금 아래에서 판정한다.
-- 첫 자동 취소가 실패해 시스템 환불 신청이 열렸고 그 뒤 토스 거절 기록, 현금 환급, 토스 취소 기록 중 하나가 생겼다면
-- 웹훅 재전송이나 결제 승인 재시도가 토스 취소를 다시 보내 카드와 현금으로 두 번 돌려주면 안 된다.
create or replace function public.fn_late_cancel_blocked(p_order_id text) returns boolean
  language plpgsql security definer
  set search_path to 'public', 'pg_temp'
  as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(p_order_id, 100));

  return exists (
    select 1
      from public.refund_requests r
     where r.order_id = p_order_id
       and r.created_by_system
       and (r.card_cancel_refused_at is not null
            or r.status in ('cash_pending', 'completed')
            or r.toss_cancel is not null)
  );
end;
$$;

alter function public.fn_late_cancel_blocked(text) owner to postgres;

comment on function public.fn_late_cancel_blocked(text) is '늦은 승인 자동 취소 전 판정. 시스템 환불 신청이 토스 거절, 현금 처리, 완료, 토스 취소 기록 중 하나라도 있으면 true(토스 취소를 내보내지 않는다). 주문 advisory 잠금 아래에서 읽는다.';

revoke all on function public.fn_late_cancel_blocked(text) from public, anon, authenticated;
grant execute on function public.fn_late_cancel_blocked(text) to service_role;
