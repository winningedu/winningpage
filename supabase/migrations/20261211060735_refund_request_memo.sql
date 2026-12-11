-- 환불 신청의 관리자 메모(REV-02-1#2.4, 2.6)와 환불 신청 목록의 수강자명(REV-02#2).
-- 메모는 관리자 서버 API(service_role)로만 읽고 쓴다. 브라우저 역할(anon, authenticated)은 학생, 학부모, 관리자 계정 모두 닿지 못한다.

ALTER TABLE "public"."refund_requests"
  ADD CONSTRAINT "refund_requests_admin_memo_length_check" CHECK (("char_length"("admin_memo") <= 2000));

-- 표에 준 권한은 열 단위 회수로 막히지 않아 표 권한을 거두고 admin_memo 를 뺀 칸만 읽기로 다시 준다.
-- 브라우저의 쓰기 경로는 없다(생성과 상태 전이는 SECURITY DEFINER 함수, 나머지는 서버). 새 칸을 브라우저가 읽어야 하면 여기처럼 따로 준다.
revoke all on table public.refund_requests from anon;
revoke all on table public.refund_requests from authenticated;
grant select (id, user_id, order_id, order_name, amount, reason, refund_bank, refund_account, refund_holder, status, created_at, student_profile_id, parent_profile_id, requested_by, approval_status, approval_responded_at, approval_reject_reason, order_item_id, gross_amount, policy_code, needs_review, quote, toss_cancel, completed_at, processed_by, refund_method, order_item_ids, company_fault, within_withdrawal, bundle_return_amount, terms_version, coupon_restored_at, reject_reason, transfer_proof, cash_pending_at, account_parent_named, created_by_system, card_cancel_refused_at) on table public.refund_requests to authenticated;

-- 관리자의 직접 수정 정책은 표의 UPDATE 권한과 함께 없앤다. 신청의 일반 수정은 메모 저장 API 하나다(REV-02-1#2.2).
DROP POLICY "refund_requests_admin_update_all" ON "public"."refund_requests";

-- 브라우저가 관리자 토큰으로 부르는 함수(fn_complete_refund 의 p_admin_memo)로도 메모를 쓰지 못한다.
create function public.fn_keep_refund_admin_memo() returns trigger
language plpgsql
set search_path to 'public', 'pg_temp'
as $$
begin
  if auth.role() in ('anon', 'authenticated') then
    new.admin_memo := old.admin_memo;
  end if;
  return new;
end;
$$;

revoke all on function public.fn_keep_refund_admin_memo() from public;
revoke all on function public.fn_keep_refund_admin_memo() from anon;
revoke all on function public.fn_keep_refund_admin_memo() from authenticated;

create trigger refund_requests_keep_admin_memo
  before update of admin_memo on public.refund_requests
  for each row execute function public.fn_keep_refund_admin_memo();

-- 함수의 반환 행은 열 권한을 거치지 않는다. 학생과 학부모가 부르는 두 함수는 메모를 비워 돌려준다.
-- fn_respond_refund 직전 정의는 20261208070706, fn_set_system_refund_account 직전 정의는 20261210043755 다. 반환 앞의 한 줄만 더했다.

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

  -- 관리자 메모는 브라우저로 나가지 않는다(REV-02-1#2).
  v_row.admin_memo := null;
  return v_row;
end;
$$;

create or replace function public.fn_set_system_refund_account(p_refund_request_id bigint, p_refund_bank text, p_refund_account text, p_refund_holder text, p_account_parent_named boolean default false)
returns public.refund_requests
language plpgsql security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_order_id           text;
  v_row                public.refund_requests;
  v_order              public.orders;
  v_normalized_account text;
  v_parent_named       boolean;
begin
  select r.order_id into v_order_id from public.refund_requests r where r.id = p_refund_request_id;
  if v_order_id is null then
    raise exception 'refund_request_not_found' using errcode = 'WC026';
  end if;

  -- 락 순서는 환불 함수들(fn_complete_refund, fn_start_cash_refund)과 같다: advisory(주문), 신청 행.
  perform pg_advisory_xact_lock(hashtextextended(v_order_id, 100));

  select * into v_row from public.refund_requests where id = p_refund_request_id for update;
  if not found then
    raise exception 'refund_request_not_found' using errcode = 'WC026';
  end if;

  select * into v_order from public.orders where id = v_row.order_id;

  -- 결제한 사람(학부모 결제 주문은 학부모, 학생 결제 주문은 학생)과 그 주문의 학부모가 넣을 수 있다.
  if auth.uid() is distinct from v_row.user_id
     and v_row.parent_profile_id is distinct from auth.uid() then
    raise exception 'not_refund_parent' using errcode = 'WC027';
  end if;

  -- 관리자가 처리하기 전(승인)인 시스템 신청만 계좌를 받는다. 토스 취소가 기록된(toss_cancel) 신청은 돈이 이미 움직였을 수 있어 바꾸지 않는다.
  if not v_row.created_by_system
     or v_row.status <> 'approved'
     or v_row.toss_cancel is not null then
    raise exception 'refund_account_not_settable' using errcode = 'WC134';
  end if;

  if not ((v_order.raw -> 'virtualAccount') is not null
          and (v_order.raw -> 'virtualAccount') <> 'null'::jsonb) then
    raise exception 'refund_account_not_settable' using errcode = 'WC134';
  end if;

  v_normalized_account := regexp_replace(p_refund_account, '[^0-9]', '', 'g');
  if coalesce(btrim(p_refund_bank), '') = ''
     or coalesce(v_normalized_account, '') = ''
     or coalesce(btrim(p_refund_holder), '') = '' then
    raise exception 'refund_account_required_for_virtual_account' using errcode = 'WC058';
  end if;

  if coalesce(p_account_parent_named, false)
     and v_order.user_id is distinct from v_order.student_profile_id then
    raise exception 'account_parent_named_not_allowed' using errcode = 'WC131';
  end if;

  -- 학생 결제 주문은 학생이 넣은 계좌가 학생 명의다. 학부모가 넣은 계좌는 학부모 명의로 표시해 현금 환급으로만 처리한다(REV-02#1, REV-04).
  v_parent_named := coalesce(p_account_parent_named, false)
    or (v_order.user_id = v_order.student_profile_id
        and coalesce(v_row.parent_profile_id = auth.uid(), false));

  update public.refund_requests
     set refund_bank          = btrim(p_refund_bank),
         refund_account       = v_normalized_account,
         refund_holder        = btrim(p_refund_holder),
         account_parent_named = v_parent_named
   where id = p_refund_request_id
  returning * into v_row;

  -- 관리자 메모는 브라우저로 나가지 않는다(REV-02-1#2).
  v_row.admin_memo := null;
  return v_row;
end;
$$;

-- 목록 뷰에 환불 처리 대장과 같은 항목(수강자명, 소속, 납부금액, 처리자)을 더한다(REV-02#1.19). 계산은 admin_refund_ledger 와 같다.
-- r.* 뒤에 칸이 붙는 순서를 지키려고 다시 만든다.
drop view public.admin_refund_request_entries;

create view public.admin_refund_request_entries
  with (security_invoker = on) as
  select r.*,
         o.user_id = o.student_profile_id
           as student_paid,
         coalesce(student.name, payer.name) as student_name,
         tenant.name as tenant_name,
         o.amount as paid_amount,
         case
           when r.created_by_system and r.processed_by is null then '시스템'
           else handler.name
         end as processed_by_name
    from public.refund_requests r
    left join public.orders o on o.id = r.order_id
    left join public.profiles student on student.id = r.student_profile_id
    left join public.profiles payer on payer.id = r.user_id
    left join public.profiles handler on handler.id = r.processed_by
    left join public.tenants tenant on tenant.id = coalesce(student.tenant_id, payer.tenant_id);

comment on view public.admin_refund_request_entries is '「환불 신청 내역」 화면의 원천(REV-02#5). refund_requests 행 전체, student_paid(그 주문을 결제한 사람이 이용 학생 본인인지), 수강자명, 소속명, 납부금액, 처리자 이름을 싣는다. 읽기 전용이고 관리자 서버(service_role)가 읽는다. security_invoker=on 이라 원 표의 RLS 가 그대로 적용된다.';

revoke all on public.admin_refund_request_entries from public;
revoke all on public.admin_refund_request_entries from anon;
revoke all on public.admin_refund_request_entries from authenticated;
grant select on public.admin_refund_request_entries to service_role;
