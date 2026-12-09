-- 마이페이지 결제 내역이 주문별 상태 말, 환불한 금액, 최대 환불 금액을 서버 기준으로 읽는 함수(REV-01#12, 소유자 결정 2026-12-09).
-- 매출 상세와 같은 규칙(fn_order_status_words)을 쓰고 마이페이지는 띄어 쓴 말로 보인다. 일부 환불은 결제 완료 대신 "일부 환불"로 돌려준다.
-- 보는 사람이 결제자, 학생, 학부모인 주문만 돌려준다. 마이페이지 주문 조회(GET /api/mypage/orders)와 같은 상태 범위다.
-- refunded_amount 는 처리완료 환불 신청과 처리완료 수동처리의 합이고 max_refund_amount 는 REV-01-2#5의 최대 환불 금액이다(0이면 환불 신청을 보이지 않는다).
-- 읽기 전용이다. 로그인한 사용자만 부른다.

create or replace function public.fn_my_order_status(p_order_ids text[]) returns table (order_id text, status_word text, refunded_amount integer, max_refund_amount integer)
  language sql stable security definer
  set search_path to 'public', 'pg_temp'
  as $$
  select o.id,
         case
           when s.status_word = '결제완료' and s.partial then '일부 환불'
           when s.status_word = '결제완료' then '결제 완료'
           when s.status_word = '환불완료' then '환불 완료'
           when s.status_word = '환불대기' then '환불 대기'
           when s.status_word = '결제취소' then '결제 취소'
           when s.status_word = '입금기한만료' then '입금 기한 만료'
           when s.status_word = '결제대기' then '결제 대기'
         end,
         public.fn_order_completed_refund_amount(o.id),
         public.fn_refund_max_amount(o.id)
    from public.orders o
   cross join lateral public.fn_order_status_words(o.id) s
   where o.id = any(p_order_ids)
     and (o.user_id = auth.uid()
          or o.student_profile_id = auth.uid()
          or o.parent_profile_id = auth.uid())
     and o.status in ('pending', 'paid', 'waiting_deposit', 'canceled', 'refunded');
$$;

comment on function public.fn_my_order_status(text[]) is '마이페이지 결제 내역의 주문별 상태 말(띄어 쓴 말), 처리완료 환불 합계, 최대 환불 금액. 결제자, 학생, 학부모인 주문만 돌려준다. 상태 규칙은 fn_order_status_words 다.';

revoke all on function public.fn_my_order_status(text[]) from public, anon, authenticated;
grant execute on function public.fn_my_order_status(text[]) to authenticated;
