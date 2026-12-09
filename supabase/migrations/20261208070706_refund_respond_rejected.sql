-- 관리자가 학부모 승인 전에 반려한 신청(status rejected)에는 학부모가 승인도 반려도 하지 못한다(REV-02#5, WC155 이미 반려된 신청입니다.).
-- 직전 정의(20261207030010_refund_parent_named_account.sql)에 이 가드 하나만 더했다. 서명, 소유자, 권한은 그대로다.

CREATE OR REPLACE FUNCTION "public"."fn_respond_refund"("p_refund_request_id" bigint, "p_approve" boolean, "p_reject_reason" "text" DEFAULT NULL::"text", "p_refund_bank" "text" DEFAULT NULL::"text", "p_refund_account" "text" DEFAULT NULL::"text", "p_refund_holder" "text" DEFAULT NULL::"text", "p_account_parent_named" boolean DEFAULT NULL::boolean) RETURNS "public"."refund_requests"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_row                public.refund_requests;
  v_order              public.orders;
  v_is_virtual_account boolean;
  v_normalized_account "text";
begin
  select * into v_row from public.refund_requests where id = p_refund_request_id for update;
  if not found then
    raise exception 'refund_request_not_found' using errcode = 'WC026';
  end if;

  if v_row.parent_profile_id is distinct from auth.uid() then
    raise exception 'not_refund_parent' using errcode = 'WC027';
  end if;

  -- 관리자가 학부모 승인 전에 반려한 신청(fn_admin_transition_refund, 학생 결제 7일 안 청약철회)은 학부모가 더 응답하지 못한다.
  if v_row.status = 'rejected' then
    raise exception '이미 반려된 신청입니다.' using errcode = 'WC155';
  end if;

  if v_row.approval_status <> 'requested' then
    raise exception 'refund_not_pending' using errcode = 'WC028';
  end if;

  if p_approve then
    -- 신규(WC058), 가상계좌 결제 건은 환불계좌 없이는 실제로 돈을 돌려줄
    -- 수단이 없다(토스 결제취소 API가 가상계좌 취소에 refundReceiveAccount를
    -- 요구한다, api/complete-refund.ts). 화면(RefundApprovalModal)이 이미
    -- 필수 입력으로 막지만, 화면과 DB가 다른 답을 하면 안 된다는 이 저장소의
    -- 원칙(fn_refund_quote 주석 참고)에 따라 서버도 같은 판정을 반복한다.
    --
    -- 계좌번호는 숫자만 남긴 뒤 빈 값인지 판정한다(fn_request_refund와 동일
    -- 판정, 20260822000002), 하이픈만 입력해도 btrim 만으로는 "값이 있다"로
    -- 오판된다. 저장도 이 정규화된 값으로 한다, 판정에 쓴 값과 실제로
    -- 저장되는 값이 다르면(예: 판정은 숫자만 보고 통과시켰는데 하이픈 섞인
    -- 원본을 그대로 저장) api/complete-refund.ts가 나중에 다시 걸러야 하는
    -- 불일치가 생긴다.
    select * into v_order from public.orders where id = v_row.order_id;
    v_is_virtual_account := (v_order.raw -> 'virtualAccount') is not null
      and (v_order.raw -> 'virtualAccount') <> 'null'::jsonb;
    v_normalized_account := regexp_replace(p_refund_account, '[^0-9]', '', 'g');

    if v_is_virtual_account
       and (coalesce(btrim(p_refund_bank), '') = ''
            or coalesce(v_normalized_account, '') = ''
            or coalesce(btrim(p_refund_holder), '') = '') then
      raise exception 'refund_account_required_for_virtual_account'
        using errcode = 'WC058';
    end if;

    -- 학생 명의 계좌가 없다는 선택은 학생이 결제한 가상계좌 주문에만 있다. 신청 때 학생이 고른 값을 학부모가 승인하면서 바꿀 수 있다.
    if coalesce(p_account_parent_named, v_row.account_parent_named)
       and not (v_is_virtual_account and v_order.user_id = v_order.student_profile_id) then
      raise exception 'account_parent_named_not_allowed' using errcode = 'WC131';
    end if;

    update public.refund_requests
       set approval_status        = 'approved',
           approval_responded_at  = now(),
           refund_bank            = coalesce(p_refund_bank, refund_bank),
           refund_account         = coalesce(nullif(v_normalized_account, ''), refund_account),
           refund_holder          = coalesce(p_refund_holder, refund_holder),
           account_parent_named   = coalesce(p_account_parent_named, account_parent_named)
     where id = p_refund_request_id
    returning * into v_row;
  else
    if coalesce(btrim(p_reject_reason), '') = '' then
      raise exception 'reject_reason_required' using errcode = 'WC029';
    end if;

    update public.refund_requests
       set approval_status         = 'rejected',
           approval_responded_at   = now(),
           approval_reject_reason  = p_reject_reason
       -- status(어드민 처리축)는 건드리지 않는다, refund_requests_approval_
       -- before_processing_check 상 이미 'requested' 로 고정돼 있고, 학생은
       -- 3)절 부분 유니크 인덱스 대상에서 이 행이 빠지는 즉시(approval_status
       -- <> 'requested' 가 되는 순간) 같은 주문으로 재신청할 수 있다.
     where id = p_refund_request_id
    returning * into v_row;
  end if;

  return v_row;
end;
$$;

alter function public.fn_respond_refund(bigint, boolean, text, text, text, text, boolean) owner to postgres;

comment on function public.fn_respond_refund(bigint, boolean, text, text, text, text, boolean) is '학부모가 학생이 신청한 환불에 응답한다. 승인할 때 가상계좌 주문이면 환불계좌 3필드가 필수다(WC058). p_account_parent_named 로 학부모 명의 계좌 표시를 바꿀 수 있다(WC131 은 학생이 결제한 가상계좌 주문이 아닐 때). 관리자가 먼저 반려한 신청(status rejected)은 WC155.';

revoke all on function public.fn_respond_refund(bigint, boolean, text, text, text, text, boolean) from public, anon;
grant execute on function public.fn_respond_refund(bigint, boolean, text, text, text, text, boolean) to authenticated, service_role;
