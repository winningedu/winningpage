-- 수동처리 환불 예약의 관리자 확인을 환불 처리 권한(REV-01#19)으로 맞추고(is_admin 만으로는 열지 않는다),
-- 이용권이 남은 항목이 없는 주문의 법정대리인 취소를 WC157 로 막는다(REV-01-2#10). 나머지 본문은 20261208070245 와 같다.
-- 오류 코드: WC141 창 키 충돌, WC142 매출취소, WC143 열린 신청, WC144 최대 금액 변경, WC145 금액, WC146 시간대, WC147 요청일, WC148 사유, WC149 종류와 방법,
-- WC150 항목, WC151 가상계좌 환불 계좌, WC152 학부모 명의 계좌의 카드취소, WC157 이용권 없는 법정대리인 취소.

create or replace function public.fn_manual_refund_reserve(
  p_order_id text,
  p_window_key text,
  p_amount integer,
  p_reason text,
  p_request_date date,
  p_kind text,
  p_method text,
  p_order_item_ids bigint[],
  p_adjusted boolean,
  p_refund_bank text,
  p_refund_account text,
  p_refund_holder text,
  p_fingerprint text
) returns public.manual_refunds
  language plpgsql security definer
  set search_path to 'public', 'pg_temp'
  as $$
declare
  v_order        public.orders;
  v_existing     public.manual_refunds;
  v_tz           text;
  v_reason       text := btrim(p_reason);
  v_bank         text := nullif(btrim(p_refund_bank), '');
  v_account      text := nullif(btrim(p_refund_account), '');
  v_holder       text := nullif(btrim(p_refund_holder), '');
  v_ids          bigint[];
  v_live         bigint[];
  v_virtual      boolean;
  v_parent_named boolean := false;
begin
  if not public.fn_admin_can('refundRequests', 'edit') then
    raise exception 'not_authorized' using errcode = '42501';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_order_id, 100));

  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'order_not_found' using errcode = 'WC010';
  end if;

  select * into v_existing from public.manual_refunds where window_key = p_window_key;
  if found then
    if v_existing.order_id = p_order_id and v_existing.request_fingerprint = p_fingerprint then
      return v_existing;
    end if;
    raise exception '창을 다시 열어 주세요.' using errcode = 'WC141';
  end if;

  if v_order.status not in ('paid', 'refunded') then
    raise exception '매출취소된 주문입니다. 창을 다시 열어 주세요.' using errcode = 'WC142';
  end if;

  if exists (
       select 1
         from public.refund_requests r
        where r.order_id = p_order_id
          and r.status in ('requested', 'reviewing', 'approved', 'processing', 'cash_pending')
          and r.approval_status <> 'rejected')
     or exists (
       select 1
         from public.manual_refunds m
        where m.order_id = p_order_id
          and m.status = 'processing') then
    raise exception '이 주문에 처리 중인 환불 신청이 있습니다. 환불 신청 내역에서 처리해 주세요.' using errcode = 'WC143';
  end if;

  select nullif(btrim(p.time_zone), '') into v_tz
    from public.profiles p
   where p.id = v_order.user_id;
  if v_tz is null then
    raise exception '결제한 회원의 시간대가 없어 수동처리할 수 없습니다.' using errcode = 'WC146';
  end if;

  if p_request_date is null
     or p_request_date > public.fn_local_date(now(), v_tz)
     or (v_order.paid_at is not null and p_request_date < public.fn_local_date(v_order.paid_at, v_tz)) then
    raise exception '오늘보다 뒤의 날이거나 결제일보다 앞선 날은 요청일로 받을 수 없습니다.' using errcode = 'WC147';
  end if;

  if v_reason is null or char_length(v_reason) not between 1 and 200 then
    raise exception '환불 사유는 1자 이상 200자 이하로 적어 주세요.' using errcode = 'WC148';
  end if;

  if p_kind not in ('general', 'legal_guardian_cancel') then
    raise exception '환불 종류를 알 수 없습니다.' using errcode = 'WC149';
  end if;
  if p_method not in ('카드취소', '계좌이체') then
    raise exception '환불 방법을 알 수 없습니다.' using errcode = 'WC149';
  end if;

  if p_amount < 1 then
    raise exception '환불 금액은 1원 이상이어야 합니다.' using errcode = 'WC145';
  end if;

  if p_amount > public.fn_refund_max_amount(p_order_id) then
    raise exception '다른 환불이 먼저 처리되어 최대 환불 금액이 바뀌었습니다. 창을 다시 열어 주세요.' using errcode = 'WC144';
  end if;

  -- 이용권이 남은 항목의 정의는 fn_manual_refund_context 하나만 쓴다.
  v_live := array(
    select (e ->> 'order_item_id')::bigint
      from jsonb_array_elements(public.fn_manual_refund_context(p_order_id) -> 'items') e
     where (e ->> 'live')::boolean
     order by 1);

  if p_kind = 'legal_guardian_cancel' and cardinality(v_live) = 0 then
    raise exception '이용권이 남은 항목이 없어 법정대리인 취소를 할 수 없습니다.' using errcode = 'WC157';
  end if;

  v_ids := array(select distinct i from unnest(coalesce(p_order_item_ids, '{}'::bigint[])) i order by 1);

  if (cardinality(v_live) > 0 and cardinality(v_ids) = 0)
     or exists (
       select 1
         from unnest(v_ids) i
        where not exists (
          select 1
            from public.order_items oi
           where oi.id = i
             and oi.order_id = p_order_id)) then
    raise exception '환불할 항목을 하나 이상 골라 주세요.' using errcode = 'WC150';
  end if;

  if p_kind = 'legal_guardian_cancel' and v_ids is distinct from v_live then
    raise exception '법정대리인 취소는 이용권이 남은 항목을 모두 골라야 합니다.' using errcode = 'WC149';
  end if;

  v_virtual := (v_order.raw -> 'virtualAccount') is not null
    and (v_order.raw -> 'virtualAccount') <> 'null'::jsonb;

  -- 학생이 결제한 주문의 학부모 명의 계좌(REV-02#1)는 fn_manual_refund_context 의 환불 계좌 힌트와 같은 줄을 고른다.
  if v_order.approval_method = 'consent_only' then
    select r.account_parent_named into v_parent_named
      from public.refund_requests r
     where r.order_id = p_order_id
       and coalesce(btrim(r.refund_account), '') <> ''
     order by r.account_parent_named, r.id desc
     limit 1;
    v_parent_named := coalesce(v_parent_named, false);
  end if;

  if p_method = '카드취소' then
    if v_parent_named then
      raise exception '학부모 명의 계좌는 결제사 취소로 처리할 수 없습니다. 현금 환급으로 처리해 주세요.' using errcode = 'WC152';
    end if;
    if v_virtual and (v_bank is null or v_account is null or v_holder is null) then
      raise exception '가상계좌 결제의 카드취소는 환불 계좌의 은행, 계좌번호, 예금주가 모두 필요합니다.' using errcode = 'WC151';
    end if;
  end if;

  insert into public.manual_refunds (
    order_id, payer_user_id, amount, reason, request_date, refund_kind, refund_method, status,
    order_item_ids, adjusted, refund_bank, refund_account, refund_holder, account_parent_named,
    window_key, request_fingerprint, processed_by, cash_pending_at
  ) values (
    p_order_id, v_order.user_id, p_amount, v_reason, p_request_date, p_kind, p_method,
    case when p_method = '카드취소' then 'processing' else 'cash_pending' end,
    nullif(v_ids, '{}'::bigint[]), coalesce(p_adjusted, false), v_bank, v_account, v_holder, v_parent_named,
    p_window_key, p_fingerprint, auth.uid(),
    case when p_method = '카드취소' then null else now() end
  )
  returning * into v_existing;

  return v_existing;
end;
$$;

comment on function public.fn_manual_refund_reserve(text, text, integer, text, date, text, text, bigint[], boolean, text, text, text, text) is '수동처리 환불 예약. 주문 잠금 아래에서 한도, 열린 신청, 요청일, 항목, 계좌를 다시 확인하고 카드는 processing, 현금은 cash_pending 줄을 만든다. 같은 창 키와 같은 지문의 재시도는 그 줄을 돌려준다.';

revoke all on function public.fn_manual_refund_reserve(text, text, integer, text, date, text, text, bigint[], boolean, text, text, text, text) from public;
revoke all on function public.fn_manual_refund_reserve(text, text, integer, text, date, text, text, bigint[], boolean, text, text, text, text) from anon;
grant execute on function public.fn_manual_refund_reserve(text, text, integer, text, date, text, text, bigint[], boolean, text, text, text, text) to authenticated;
