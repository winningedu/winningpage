-- 상태 말(fn_order_status_words)이 보는 열린 신청에 현금처리중을 넣는다(REV-01#12 의 "열린 신청" 줄).
-- 정본의 열린 신청은 접수, 검토중, 승인, 현금처리중이고 학부모가 반려한 신청은 뺀다. 그 신청이 있는 주문은 앞서 일부 환불했더라도 환불대기다.
-- 직전 정의는 20261209070404_order_status_words_cash_pending.sql 이다. 시그니처가 같아 create or replace 가 기존 권한 회수를 그대로 둔다.
-- 수동처리의 현금처리중(manual_refunds)은 신청이 아니라 결제완료에 남는다(REV-01#12).

create or replace function public.fn_order_status_open_refund_request(p_order_id text) returns boolean
  language sql stable security definer
  set search_path to 'public', 'pg_temp'
  as $$
  select exists (
    select 1
      from public.refund_requests r
     where r.order_id = p_order_id
       and r.approval_status <> 'rejected'
       and r.status in ('requested', 'reviewing', 'approved', 'processing', 'cash_pending'));
$$;

comment on function public.fn_order_status_open_refund_request(text) is '상태 말이 환불대기로 보는 열린 신청이 있는지(REV-01#12). 접수, 검토중, 승인, 처리중, 현금처리중이고 학부모가 반려하지 않은 신청이다. 서버 함수와 뷰 안에서만 부른다.';

comment on function public.fn_order_status_words(text) is '주문 하나의 상태 말(REV-01#12). status_word 는 결제대기, 결제완료, 환불대기, 환불완료, 결제취소, 입금기한만료 중 하나이고 partial 은 처리완료 환불이 있는 결제완료(일부 환불)다. 현금처리중 신청은 열린 신청이라 환불대기이고, 신청 없는 수동처리 현금처리중은 결제완료다. 없는 주문은 줄이 없다. 서버 함수와 뷰 안에서만 부른다.';
