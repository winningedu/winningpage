-- 매출조정과 매출취소(REV-05)의 쓰기 권한을 메뉴 salesAdjust 로 판정한다. 서버 라우트의 permission.key 와 같다.
-- 본문은 20261211062917_sales_adjustment_cancel.sql 과 같고 권한 키만 다르다. 함수 서명이 같아 EXECUTE 권한은 그대로 남는다.

create or replace function public.fn_adjust_sale(
  p_order_item_id bigint, p_type text, p_before_amount integer, p_after_amount integer, p_detail text, p_processor text default null)
  returns public.sale_adjustments
  language plpgsql security definer
  set search_path to 'public', 'pg_temp'
  as $$
declare
  v_order_id text;
  v_list     integer;
  v_discount integer;
  v_paid     integer;
  v_row      public.sale_adjustments;
begin
  if not public.fn_admin_can('salesAdjust', 'edit') then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  if p_type is null or p_type not in ('특수사항', '기타사항', '업무실수')
     or coalesce(btrim(p_detail), '') = '' or p_after_amount is null or p_after_amount < 0 then
    raise exception 'invalid_sale_adjustment' using errcode = '22023';
  end if;

  select oi.order_id into v_order_id from public.order_items oi where oi.id = p_order_item_id;
  if v_order_id is null then
    raise exception 'sale_not_found' using errcode = 'WC010';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_order_id, 100));
  perform 1 from public.orders o where o.id = v_order_id for update;

  if exists (select 1 from public.sale_cancellations c where c.order_id = v_order_id) then
    raise exception 'sale_already_cancelled' using errcode = 'WC180';
  end if;

  select i.list_amount, i.discount_amount, i.paid_amount into v_list, v_discount, v_paid
    from public.admin_revenue_items i
   where i.order_item_id = p_order_item_id
     and i.order_status in ('paid', 'refunded');
  if not found then
    raise exception 'sale_not_found' using errcode = 'WC010';
  end if;

  if v_paid is distinct from p_before_amount then
    raise exception 'sale_amount_changed' using errcode = 'WC181';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('settlement_closing', 0));

  insert into public.sale_adjustments (
    order_id, order_item_id, adjust_type, before_list, before_discount, before_paid,
    after_list, after_discount, after_paid, detail, processor_name, created_by, created_at
  ) values (
    v_order_id, p_order_item_id, p_type, v_list, v_discount, v_paid,
    -- 판매금액보다 크면 판매금액을 바꾸고, 작으면 차액을 감면액으로 넣는다(REV-05#4).
    greatest(v_list, p_after_amount), greatest(v_list - p_after_amount, 0), p_after_amount,
    btrim(p_detail), coalesce(nullif(btrim(p_processor), ''), '관리자'), auth.uid(), clock_timestamp()
  )
  returning * into v_row;

  return v_row;
end;
$$;

create or replace function public.fn_cancel_sale(
  p_order_id text, p_type text, p_detail text, p_processor text default null, p_refund_needed boolean default false)
  returns public.sale_cancellations
  language plpgsql security definer
  set search_path to 'public', 'pg_temp'
  as $$
declare
  v_amount     integer;
  v_refundable integer;
  v_refund_id  bigint;
  v_order      public.orders;
  v_row        public.sale_cancellations;
begin
  if not public.fn_admin_can('salesAdjust', 'edit') then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  if p_type is null or p_type not in ('특수사항', '기타사항', '업무실수')
     or coalesce(btrim(p_detail), '') = '' or p_refund_needed is null then
    raise exception 'invalid_sale_cancellation' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_order_id, 100));
  select o.* into v_order from public.orders o where o.id = p_order_id for update;

  if exists (select 1 from public.sale_cancellations c where c.order_id = p_order_id) then
    raise exception 'sale_already_cancelled' using errcode = 'WC180';
  end if;

  select sum(i.paid_amount)::integer into v_amount
    from public.admin_revenue_items i
   where i.order_id = p_order_id
     and i.order_status in ('paid', 'refunded');
  if v_amount is null then
    raise exception 'sale_not_found' using errcode = 'WC010';
  end if;

  -- 고객 환불이 필요하면 검토 없이 환불 금액 계산(REV-01-2)으로 가는 승인 상태의 신청을 같은 트랜잭션에서 만든다(REV-05#6).
  -- 반환비율을 쓰지 않는 정정이라(REV-05#1) 아직 돌려주지 않은 금액 전부를 신청한다.
  if p_refund_needed then
    v_refundable := public.fn_refund_max_amount(p_order_id);
    if v_refundable < 1 then
      raise exception 'nothing_to_refund' using errcode = 'WC184';
    end if;
    begin
      insert into public.refund_requests (
        user_id, order_id, order_name, amount, reason, status, student_profile_id, parent_profile_id,
        requested_by, approval_status, approval_responded_at, gross_amount, terms_version
      ) values (
        v_order.user_id, v_order.id, v_order.order_name, v_refundable, '[매출조정/매출취소 연계] ' || btrim(p_detail), 'approved',
        v_order.student_profile_id, v_order.parent_profile_id, v_order.user_id, 'approved', now(), v_order.amount, 'v10'
      )
      returning id into v_refund_id;
    exception when unique_violation then
      -- 주문 전체의 열린 환불 신청은 한 건이다(refund_requests_open_order_uniq).
      raise exception 'refund_request_open' using errcode = 'WC183';
    end;
  end if;

  insert into public.sale_cancellations (order_id, amount, cancel_type, detail, processor_name, created_by, created_at, refund_request_id)
  values (p_order_id, v_amount, p_type, btrim(p_detail), coalesce(nullif(btrim(p_processor), ''), '관리자'), auth.uid(), clock_timestamp(), v_refund_id)
  returning * into v_row;

  return v_row;
end;
$$;
