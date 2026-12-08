-- 학생이 결제한 주문의 7일 안 청약철회 신청은 학부모 승인을 기다리는 동안에도 관리자가 반려할 수 있다(REV-02#5, REV-01-2#10).
-- 직전 정의(20261204100139_refund_admin_states.sql)에서 반려의 출발 상태 판정만 넓혔다. 그 밖의 반려, 검토 시작, 승인은 그대로다(승인은 학부모 승인 먼저, WC035).
-- 소유자와 권한은 그대로다.

CREATE OR REPLACE FUNCTION "public"."fn_admin_transition_refund"("p_refund_request_id" bigint, "p_action" "text", "p_reason" "text" DEFAULT NULL::"text") RETURNS "public"."refund_requests"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_row    public.refund_requests;
  v_order  public.orders;
  v_from   text;
  v_to     text;
  v_reason text;
  v_student_waiting boolean;
begin
  if not public.is_admin() then
    raise exception 'not_authorized' using errcode = '42501';
  end if;

  v_from := case p_action
    when 'start_review' then 'requested'
    when 'approve' then 'reviewing'
    when 'reject' then 'reviewing'
  end;
  v_to := case p_action
    when 'start_review' then 'reviewing'
    when 'approve' then 'approved'
    when 'reject' then 'rejected'
  end;
  if v_to is null then
    raise exception 'refund_transition_unknown' using errcode = '22023';
  end if;

  select * into v_row from public.refund_requests where id = p_refund_request_id for update;
  if not found then
    raise exception 'refund_request_not_found' using errcode = 'WC026';
  end if;

  select * into v_order from public.orders where id = v_row.order_id;
  if not found then
    raise exception 'order_not_found' using errcode = 'WC010';
  end if;

  -- 학생이 결제한 주문의 7일 안 청약철회 신청이 학부모 승인을 기다리는 동안은 접수 상태에서도 승인 없이 반려할 수 있다(REV-02#5, REV-01-2#10).
  -- 학부모 승인 축(approval_status)은 그대로 requested 라 refund_requests_approval_before_processing_check 와 반려 짝 제약을 지킨다.
  -- 반려 뒤에는 status 가 rejected 라 fn_respond_refund 가 학부모 응답을 막고, 열린 신청 판정(상태 목록)에서도 빠진다.
  v_student_waiting := p_action = 'reject'
    and v_row.status = 'requested'
    and v_row.approval_status = 'requested'
    and v_row.requested_by = v_row.student_profile_id
    and coalesce(v_row.within_withdrawal, false)
    and v_order.user_id = v_order.student_profile_id;

  -- 지금 상태가 출발 상태일 때만 바꾼다. 행 잠금 아래 판정이라 두 관리자가 동시에 눌러도 한 번만 바뀐다.
  if v_row.status <> v_from and not v_student_waiting then
    raise exception 'refund_transition_not_allowed'
      using errcode = 'WC036',
            detail  = format('refund_request_id=%s status=%s action=%s', p_refund_request_id, v_row.status, p_action);
  end if;

  -- 학생 신청은 학부모 승인이 먼저다(refund_requests_approval_before_processing_check 와 같은 축).
  if p_action = 'approve' and v_row.approval_status <> 'approved' then
    raise exception 'refund_not_approved_by_parent' using errcode = 'WC035';
  end if;

  if p_action = 'reject' then
    v_reason := coalesce(nullif(btrim(p_reason), ''), '사유 미입력');
  end if;

  update public.refund_requests
     set status        = v_to,
         reject_reason = case when v_to = 'rejected' then v_reason else reject_reason end
   where id = p_refund_request_id
  returning * into v_row;

  return v_row;
end;
$$;

COMMENT ON FUNCTION "public"."fn_admin_transition_refund"("p_refund_request_id" bigint, "p_action" "text", "p_reason" "text") IS '관리자 환불 신청 상태 전이(REV-02#3, #5, #6). start_review 접수 to 검토중, approve 검토중 to 승인(학부모 승인 필요, WC035), reject 검토중 to 반려(빈 사유는 사유 미입력). 예외로 학생이 결제한 주문의 7일 안 청약철회 신청이 학부모 승인 대기(approval_status requested)인 동안은 접수 상태에서 반려할 수 있다. 그 밖의 출발 상태는 WC036. 환불완료는 이 함수로 가지 않는다(fn_complete_refund 전용).';
