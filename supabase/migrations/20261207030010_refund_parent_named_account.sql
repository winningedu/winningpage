-- 학생이 결제한 가상계좌 주문의 환불: 학생 명의 계좌가 없으면 학부모 명의 계좌로 받는다(사용자 결정 2026-12-07).
-- 토스 결제취소는 환불계좌 예금주가 결제한 구매자명과 같아야 환불한다(INVALID_REFUND_ACCOUNT_INFO). 학생 명의 계좌가 없는 신청은
-- 학부모 명의 계좌 정보를 받고 account_parent_named 로 표시해 어드민의 기존 현금 환급 흐름(fn_start_cash_refund)으로만 처리한다.
-- 표시는 학생이 결제한 가상계좌 주문에만 허용한다(WC131). 학생 신청이면 학부모가 승인하면서 계좌를 보태고 표시를 바꿀 수도 있다.
-- fn_request_refund, fn_respond_refund 는 인자가 하나 늘어 옛 시그니처를 지우고 같은 본문에 이 변경만 더해 다시 만든다.
-- 옛 인자로 부르는 호출(이름 인자)은 기본값으로 그대로 동작해 앱 배포와 DB 반영 순서가 달라도 된다.
-- fn_respond_refund 본문은 20261123153447 의 정의 그대로이고 주석의 긴 줄표만 쉼표로 바꿨다.

alter table public.refund_requests
  add column account_parent_named boolean not null default false;

comment on column public.refund_requests.account_parent_named is '환불계좌가 학부모 명의다(학생이 결제한 가상계좌 주문에서 학생 명의 계좌가 없는 신청). 토스 자동 환불 대상이 아니고 어드민이 현금 환급으로 처리한다.';

drop function public.fn_request_refund(text, text, text, text, text, bigint[]);

CREATE OR REPLACE FUNCTION "public"."fn_request_refund"("p_order_id" "text", "p_reason" "text", "p_refund_bank" "text" DEFAULT NULL::"text", "p_refund_account" "text" DEFAULT NULL::"text", "p_refund_holder" "text" DEFAULT NULL::"text", "p_order_item_ids" bigint[] DEFAULT NULL::bigint[], "p_account_parent_named" boolean DEFAULT false) RETURNS "public"."refund_requests"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_order              public.orders;
  v_row                public.refund_requests;
  v_caller             uuid := auth.uid();
  v_status             text;
  v_resp_at            timestamptz;
  v_completed_amount   integer;
  v_quote              record;
  v_overlap            public.refund_requests;
  v_is_virtual_account boolean;
  v_normalized_account text;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_order_id, 100));

  select * into v_order from public.orders where id = p_order_id;

  -- 쌍 당사자면 누구나 신청할 수 있다(sql/74 가 좁혔던 것을 되돌린다).
  if v_order.id is null
     or (v_caller is distinct from v_order.student_profile_id
         and v_caller is distinct from v_order.parent_profile_id) then
    raise exception 'order_not_found_or_not_owned' using errcode = 'WC005';
  end if;

  if v_order.status <> 'paid' then
    raise exception 'order_not_refundable' using errcode = 'WC006';
  end if;

  -- 산정 먼저 , 항목 검증(WC060), 전체 승격(§2-10), 금액이 여기서 정해진다.
  -- 이후의 겹침 판정은 산정이 확정한 scope 기준으로 한다(전체 승격된 부분
  -- 선택이 부분 신청으로 남으면 유니크 인덱스 축이 새는 구멍이 된다).
  select * into v_quote
    from public.fn_refund_quote(p_order_id, p_order_item_ids, false, now());

  -- (sql/88, WC057 to Ver10 확장) 학부모가 반려한 신청과 항목이 겹치면 환불
  -- 축 종결이다. 반려는 "이 대상은 환불하지 않는다"는 결정이므로 경로를
  -- 가리지 않는다. NULL(주문 전체)은 모든 항목과 겹친다.
  if exists (
    select 1 from public.refund_requests r
     where r.order_id = p_order_id
       and r.approval_status = 'rejected'
       and (r.order_item_ids is null
            or v_quote.scope = 'order'
            or r.order_item_ids && p_order_item_ids)
  ) then
    raise exception 'refund_request_parent_rejected' using errcode = 'WC057';
  end if;

  -- 열린 신청과의 겹침(WC007 유지 + WC061 신규). 같은 축(주문 전체끼리)은
  -- Ver9 그대로 WC007, 배열이 끼는 겹침은 WC061 , 유니크 인덱스가 못 잡는
  -- 축이라 이 advisory lock 아래 검사가 정본이다(§2-10).
  select r.* into v_overlap
    from public.refund_requests r
   where r.order_id = p_order_id
     and r.status in ('requested', 'reviewing', 'approved', 'cash_pending', 'processing')
     and r.approval_status <> 'rejected'
     and (r.order_item_ids is null
          or v_quote.scope = 'order'
          or r.order_item_ids && p_order_item_ids)
   limit 1;

  if v_overlap.id is not null then
    if v_overlap.order_item_ids is null and v_quote.scope = 'order' then
      raise exception 'duplicate_refund_request' using errcode = 'WC007';
    else
      raise exception 'refund_request_items_overlap'
        using errcode = 'WC061',
              detail  = format('order_id=%s open_request_id=%s , 열린 신청과 대상 항목이 겹친다',
                               p_order_id, v_overlap.id);
    end if;
  end if;

  v_completed_amount := public.fn_refund_completed_amount(p_order_id);
  if v_completed_amount >= v_order.amount then
    raise exception 'refund_amount_exceeds_paid'
      using errcode = 'WC037',
            detail  = format('order_id=%s completed_amount=%s orders.amount=%s',
                              p_order_id, v_completed_amount, v_order.amount);
  end if;

  -- 승인축 , 학생 신청은 학부모 확인 대기, 학부모(결제자) 신청은 즉시 승인
  -- (refund_requests_parent_auto_approve_check 가 요구하는 값이다).
  if v_caller = v_order.parent_profile_id then
    v_status  := 'approved';
    v_resp_at := now();
  else
    v_status  := 'requested';
    v_resp_at := null;
  end if;

  -- 계좌번호는 숫자만 남긴 뒤 판정, 저장 양쪽에 쓴다(20260822000002 원문).
  v_normalized_account := regexp_replace(p_refund_account, '[^0-9]', '', 'g');

  -- 학생 명의 계좌가 없다는 선택(p_account_parent_named)은 학생이 결제한 가상계좌 주문에만 있다(사용자 결정 2026-12-07).
  -- 토스는 환불계좌 예금주가 결제한 구매자명과 같아야 환불하므로, 학생 명의 계좌가 없으면 학부모 명의 계좌를 받아 어드민이 현금 환급으로 처리한다.
  if p_account_parent_named
     and not ((v_order.raw -> 'virtualAccount') is not null
              and (v_order.raw -> 'virtualAccount') <> 'null'::jsonb
              and v_order.user_id = v_order.student_profile_id) then
    raise exception 'account_parent_named_not_allowed' using errcode = 'WC131';
  end if;

  -- WC058 , 학부모 본인 신청(즉시 approved)이 가상계좌 결제 건이면 환불계좌
  -- 3필드 필수(20260822000002 원문).
  if v_status = 'approved' then
    v_is_virtual_account := (v_order.raw -> 'virtualAccount') is not null
      and (v_order.raw -> 'virtualAccount') <> 'null'::jsonb;

    if v_is_virtual_account
       and (coalesce(btrim(p_refund_bank), '') = ''
            or coalesce(v_normalized_account, '') = ''
            or coalesce(btrim(p_refund_holder), '') = '') then
      raise exception 'refund_account_required_for_virtual_account'
        using errcode = 'WC058';
    end if;
  end if;

  insert into public.refund_requests (
    user_id, order_id, order_item_id, order_name, amount, reason,
    refund_bank, refund_account, refund_holder, status,
    student_profile_id, parent_profile_id, requested_by,
    approval_status, approval_responded_at,
    gross_amount, policy_code, needs_review, quote,
    order_item_ids, within_withdrawal, bundle_return_amount, terms_version,
    account_parent_named
  ) values (
    v_caller, v_order.id, null, v_order.order_name, v_quote.refund_amount, p_reason,
    p_refund_bank, nullif(v_normalized_account, ''), p_refund_holder, 'requested',
    v_order.student_profile_id, v_order.parent_profile_id, v_caller,
    v_status, v_resp_at,
    v_quote.gross_amount, v_quote.policy_code, v_quote.needs_review, v_quote.lines,
    case when v_quote.scope = 'order' then null else p_order_item_ids end,
    v_quote.within_withdrawal, v_quote.bundle_return_amount, 'v10',
    coalesce(p_account_parent_named, false)
  )
  returning * into v_row;

  return v_row;
end;
$$;

alter function public.fn_request_refund(text, text, text, text, text, bigint[], boolean) owner to postgres;

comment on function public.fn_request_refund(text, text, text, text, text, bigint[], boolean) is '환불 신청 생성(Ver10 구성서비스 단위 부분해지). 금액은 fn_refund_quote 가 정한다. 학생이 결제한 가상계좌 주문이면 p_account_parent_named 로 학부모 명의 계좌 신청을 표시한다(WC131 은 그 밖의 주문).';

revoke all on function public.fn_request_refund(text, text, text, text, text, bigint[], boolean) from public, anon;
grant execute on function public.fn_request_refund(text, text, text, text, text, bigint[], boolean) to authenticated, service_role;

drop function public.fn_respond_refund(bigint, boolean, text, text, text, text);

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

comment on function public.fn_respond_refund(bigint, boolean, text, text, text, text, boolean) is '학부모가 학생이 신청한 환불에 응답한다. 승인할 때 가상계좌 주문이면 환불계좌 3필드가 필수다(WC058). p_account_parent_named 로 학부모 명의 계좌 표시를 바꿀 수 있다(WC131 은 학생이 결제한 가상계좌 주문이 아닐 때).';

revoke all on function public.fn_respond_refund(bigint, boolean, text, text, text, text, boolean) from public, anon;
grant execute on function public.fn_respond_refund(bigint, boolean, text, text, text, text, boolean) to authenticated, service_role;
