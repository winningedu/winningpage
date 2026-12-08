-- 수동처리 환불 창이 여는 순간에 읽는 값(REV-01#17, REV-01-2#9, #10). 관리자만 부르고 읽기만 한다.
-- 오늘과 결제일은 결제한 사람(orders.user_id)에게 저장된 시간대의 날로 자른다. 시간대가 없으면 기본값을 쓰지 않고 시간대 칸을 비우며 time_zone_missing 을 참으로 돌려준다.
-- student_paid 는 동의만 함 주문(orders.approval_method = consent_only, 학생이 결제)이다.
-- refund_account_hint 는 학생 결제 주문에서 온라인 신청에 적힌 환불 계좌를 학생 명의 계좌, 학부모 명의 계좌 순으로 고른 첫 줄이다(REV-02#1).
-- parent_named 가 참이면 결제사 취소가 아니라 현금 환급으로만 처리한다.
-- 이용권이 남은 항목(live)은 거두지 않은 이용권 가운데 남은 것이 있는 항목이다(REV-01-2#10). 회차가 있는 이용권은 부여 회차에서 쓴 회차를 뺀 값이 1 이상일 때,
-- 회차가 없는 기간제는 만료되지 않았을 때 남은 것으로 센다. 아직 진행하지 않은 예약에 묶인 회차는 예약 표가 이 저장소에 없어 세지 않는다.
-- 항목별 환불 금액 계산은 이 함수가 하지 않고 fn_refund_quote 를 쓴다.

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
  if not public.is_admin() then
    raise exception 'not_authorized' using errcode = '42501';
  end if;

  select * into v_order from public.orders where id = p_order_id;
  if not found then
    raise exception 'order_not_found' using errcode = 'WC010';
  end if;

  select p.name, nullif(btrim(p.time_zone), '') into v_payer_name, v_tz
    from public.profiles p
   where p.id = v_order.user_id;

  select p.name into v_student_name
    from public.profiles p
   where p.id = v_order.student_profile_id;

  v_student_paid := v_order.approval_method = 'consent_only';
  v_virtual := (v_order.raw -> 'virtualAccount') is not null
    and (v_order.raw -> 'virtualAccount') <> 'null'::jsonb;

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
           'live', exists (
             select 1
               from public.program_access_grants g
              where g.order_item_id = oi.id
                and g.revoked_at is null
                and case
                      when g.granted_sessions is not null
                        then g.granted_sessions - coalesce((
                               select sum(-l.delta)
                                 from public.performance_credit_ledger l
                                where l.grant_id = g.id), 0) > 0
                      else g.expires_at is null or g.expires_at > now()
                    end),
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

comment on function public.fn_manual_refund_context(text) is '수동처리 환불 창이 여는 순간에 읽는 값. 관리자 전용, 읽기 전용. 시간대가 없으면 time_zone_missing 이 참이고 시간대 칸은 비어 있다.';

revoke all on function public.fn_manual_refund_context(text) from public, anon;
grant execute on function public.fn_manual_refund_context(text) to authenticated;
