-- 수동처리 환불 창 컨텍스트의 관리자 확인을 환불 처리 권한(REV-01#19)으로 맞추고(is_admin 만으로는 열지 않는다),
-- 결제자 이름은 승인된 결제(paid_at)나 발급된 가상계좌가 있는 주문에서만 orders.user_id 로 정하고 아니면 비운다(REV-01#13).
-- 나머지 본문은 20261208074550 과 같다. 함수 권한은 create or replace 가 그대로 둔다.

create or replace function public.fn_manual_refund_context(p_order_id text) returns jsonb
  language plpgsql stable security definer
  set search_path to 'public', 'pg_temp'
  as $$
declare
  v_order        public.orders;
  v_payer_name   text;
  v_student_name text;
  v_tz           text;
  v_student_paid boolean;
  v_virtual      boolean;
  v_hint         jsonb;
  v_items        jsonb;
begin
  if not public.fn_admin_can('refundRequests', 'edit') then
    raise exception 'not_authorized' using errcode = '42501';
  end if;

  select * into v_order from public.orders where id = p_order_id;
  if not found then
    raise exception 'order_not_found' using errcode = 'WC010';
  end if;

  select nullif(btrim(p.time_zone), '') into v_tz
    from public.profiles p
   where p.id = v_order.user_id;

  select p.name into v_student_name
    from public.profiles p
   where p.id = v_order.student_profile_id;

  v_student_paid := v_order.approval_method = 'consent_only';
  v_virtual := (v_order.raw -> 'virtualAccount') is not null
    and (v_order.raw -> 'virtualAccount') <> 'null'::jsonb;

  -- 결제자(REV-01#13)는 승인된 결제나 발급된 가상계좌가 있는 주문에서만 orders.user_id 다. 동의 전에는 user_id 가 아직 학부모라 결제할 사람이 정해지지 않은 주문은 비워 둔다.
  if v_order.paid_at is not null or v_virtual then
    select p.name into v_payer_name
      from public.profiles p
     where p.id = v_order.user_id;
  end if;

  if v_student_paid then
    select jsonb_build_object(
             'bank', r.refund_bank,
             'account', r.refund_account,
             'holder', r.refund_holder,
             'parent_named', r.account_parent_named)
      into v_hint
      from public.refund_requests r
     where r.order_id = p_order_id
       and coalesce(btrim(r.refund_account), '') <> ''
     order by r.account_parent_named, r.id desc
     limit 1;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'order_item_id', oi.id,
           'name', oi.name,
           'live', public.fn_order_item_live(oi.id),
           'revoked', exists (
                        select 1 from public.program_access_grants g where g.order_item_id = oi.id)
                      and not exists (
                        select 1 from public.program_access_grants g
                         where g.order_item_id = oi.id and g.revoked_at is null)
         ) order by oi.id), '[]'::jsonb)
    into v_items
    from public.order_items oi
   where oi.order_id = p_order_id;

  return jsonb_build_object(
    'available', public.fn_manual_refund_available(p_order_id),
    'max_refund', public.fn_refund_max_amount(p_order_id),
    'order_status', v_order.status,
    'paid_at', v_order.paid_at,
    'list_amount', v_order.list_amount,
    'discount_amount', v_order.discount_amount,
    'amount', v_order.amount,
    'payer_name', v_payer_name,
    'student_name', v_student_name,
    'payer_time_zone', v_tz,
    'time_zone_missing', v_tz is null,
    'today_in_payer_zone', case when v_tz is null then null
                                else to_char(public.fn_local_date(now(), v_tz), 'YYYY-MM-DD') end,
    'paid_date_in_payer_zone', case when v_tz is null or v_order.paid_at is null then null
                                    else to_char(public.fn_local_date(v_order.paid_at, v_tz), 'YYYY-MM-DD') end,
    'is_virtual_account', v_virtual,
    'student_paid', v_student_paid,
    'refund_account_hint', v_hint,
    'has_live_pass', exists (
      select 1 from jsonb_array_elements(v_items) e where (e ->> 'live')::boolean),
    'items', v_items
  );
end;
$$;
