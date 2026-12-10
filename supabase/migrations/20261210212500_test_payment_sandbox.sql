-- 테스트 결제 격리(소유자 결정 2026-12-10, 2026-12-11).
-- 스쿨멘토 운영은 라이브 키를 붙이기 전까지 토스 테스트 키로 결제한다. 2026-12-11 에 테스트 카드 결제가 실제 이용권을 만들었다.
-- 설정 test_payments_sandbox 가 켜진 곳에서는 테스트 키로 낸 결제가 이용권도, 매출과 정산 집계도 만들지 않는다. 주문은 paid 로 남는다.
-- 설정은 기본 꺼짐이라 개발과 위닝 운영은 지금과 같다. 켜는 값 쓰기는 이 파일이 아니라 소유자 승인 뒤 데이터 SQL 로 한다.
-- 라이브 키로 바꿀 때는 설정을 끄면 된다. 이미 만든 테스트 주문은 표시가 남아 있어 따로 지울 것이 없다(설정을 끄면 매출에 다시 잡히므로 끄기 전에 소유자와 확인한다).

-- 1. 주문 표시. 서버가 테스트 키(test_ 로 시작)로 승인한 주문에 확정과 같은 트랜잭션에서 true 를 쓴다.
alter table public.orders add column is_test_payment boolean not null default false;
comment on column public.orders.is_test_payment is '토스 테스트 키(test_ 로 시작)로 승인한 주문. fn_finalize_paid_order 가 확정과 같은 트랜잭션에서 쓴다. 설정 test_payments_sandbox 가 켜진 곳에서는 이 주문에 이용권을 주지 않고 매출, 정산 집계에서 뺀다.';

-- 2. 이미 들어온 테스트 결제 표시. 토스 공용 테스트 상점 아이디(mId)가 raw 최상위에 저장돼 있다(confirm-payment, toss-webhook 모두 토스 응답을 그대로 raw 에 쓴다).
update public.orders set is_test_payment = true where raw ->> 'mId' = 'tvivarepublica';

-- 3. 설정 행. 모양은 signup_enabled 와 같다(value 는 jsonb 불리언). 기본 꺼짐.
insert into public.app_settings (key, value) values ('test_payments_sandbox', 'false'::jsonb)
on conflict (key) do nothing;

-- 4. 보류 판정. 주문 표시와 설정이 둘 다 참일 때만 참이다. 값이 없거나 null 이면 거짓이라 기존 동작을 바꾸지 않는다.
-- SECURITY INVOKER 다(anon 이 실행하는 SECURITY DEFINER 를 막는 scripts/check-function-grants.sql 규칙). app_settings 는 공개 읽기 정책이 있고 서버 키는 RLS 를 거치지 않는다.
create or replace function public.fn_test_payment_held(p_is_test_payment boolean) returns boolean
language sql stable
set search_path to ''
as $$
  select coalesce(p_is_test_payment, false)
     and coalesce((select (s.value #>> '{}')::boolean from public.app_settings s where s.key = 'test_payments_sandbox'), false);
$$;
revoke all on function public.fn_test_payment_held(boolean) from public;
revoke all on function public.fn_test_payment_held(boolean) from anon;
grant execute on function public.fn_test_payment_held(boolean) to authenticated, service_role;

-- 5. 주문 확정. 인자 p_is_test_payment 를 더한다(기본 false). 새 인자가 있는 같은 이름 함수가 겹쳐 모호해지지 않게 옛 시그니처를 먼저 지운다.
-- 주문 UPDATE 와 이용권 부여가 한 트랜잭션이라 "paid 인데 표시가 없는" 주문이 생기지 않는다.
drop function public.fn_finalize_paid_order(text, text, text, text, timestamp with time zone, jsonb, numeric, boolean, boolean);

CREATE FUNCTION "public"."fn_finalize_paid_order"("p_order_id" "text", "p_status" "text", "p_payment_key" "text", "p_method" "text", "p_paid_at" timestamp with time zone, "p_raw" "jsonb", "p_confirm_amount" numeric DEFAULT NULL::numeric, "p_require_pending_or_failed" boolean DEFAULT true, "p_restore_revoked" boolean DEFAULT true, "p_is_test_payment" boolean DEFAULT false) RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare
  v_order  public.orders;
  v_access jsonb;
begin
  if p_status not in ('paid', 'waiting_deposit') then
    raise exception 'invalid_status' using errcode = 'WC050';
  end if;

  update public.orders
     set status       = p_status,
         payment_key  = coalesce(p_payment_key, payment_key),
         method       = p_method,
         paid_at      = p_paid_at,
         raw          = p_raw,
         is_test_payment = p_is_test_payment
   where id = p_order_id
     and (p_confirm_amount is null or amount = p_confirm_amount)
     and (not p_require_pending_or_failed or status in ('pending', 'failed'))
  returning * into v_order;

  if not found then
    -- 호출부가 기존과 동일하게 처리한다(승인 성공, 기록 실패, 500 과 로그).
    return jsonb_build_object('ok', false, 'error', 'order_update_failed');
  end if;

  -- 가상계좌는 아직 입금 전이므로 부여하지 않는다(기존 규칙 그대로).
  if p_status = 'waiting_deposit' then
    return jsonb_build_object(
      'ok', true,
      'access', jsonb_build_object(
        'ok', false, 'error', 'waiting_deposit',
        'granted', '[]'::jsonb, 'service_keys', '[]'::jsonb,
        'skipped', '[]'::jsonb, 'ledger_inserted', 0
      )
    );
  end if;

  -- 부여 대상은 학생이다. fn_grant_program_access_for_order 내부가
  -- v_order.parent_profile_id 로 p_user_id(=orders.user_id, 결제자) 를 검증하고
  -- program_access_grants 는 v_order.student_profile_id 에 쓴다(sql/69).
  begin
    v_access := public.fn_grant_program_access_for_order(
      p_order_id, v_order.user_id, p_paid_at, p_restore_revoked
    );
  exception when others then
    -- 여기서 SAVEPOINT 롤백되는 건 grant 호출 내부의 변경분뿐이다. 위 orders
    -- UPDATE 는 이 블록 밖에서 이미 실행돼 트랜잭션에 그대로 남는다.
    v_access := jsonb_build_object(
      'ok', false, 'error', sqlerrm,
      'granted', '[]'::jsonb, 'service_keys', '[]'::jsonb,
      'skipped', '[]'::jsonb, 'ledger_inserted', 0
    );
  end;

  return jsonb_build_object('ok', true, 'access', v_access);
end;
$$;


ALTER FUNCTION "public"."fn_finalize_paid_order"("p_order_id" "text", "p_status" "text", "p_payment_key" "text", "p_method" "text", "p_paid_at" timestamp with time zone, "p_raw" "jsonb", "p_confirm_amount" numeric, "p_require_pending_or_failed" boolean, "p_restore_revoked" boolean, "p_is_test_payment" boolean) OWNER TO "postgres";
REVOKE ALL ON FUNCTION "public"."fn_finalize_paid_order"("p_order_id" "text", "p_status" "text", "p_payment_key" "text", "p_method" "text", "p_paid_at" timestamp with time zone, "p_raw" "jsonb", "p_confirm_amount" numeric, "p_require_pending_or_failed" boolean, "p_restore_revoked" boolean, "p_is_test_payment" boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."fn_finalize_paid_order"("p_order_id" "text", "p_status" "text", "p_payment_key" "text", "p_method" "text", "p_paid_at" timestamp with time zone, "p_raw" "jsonb", "p_confirm_amount" numeric, "p_require_pending_or_failed" boolean, "p_restore_revoked" boolean, "p_is_test_payment" boolean) TO "service_role";

-- 6. 이용권 부여. 직전 정의(20261207010616_student_payment_consent.sql)에서 결제자와 승인 확인 바로 뒤에 보류 분기만 더했다.
-- 프로그램 이용권을 주문으로 만드는 곳은 이 함수 하나다(번들 분기 포함). 쿠폰만의 부여는 결제가 없어 이 함수를 지나지 않는다.
create or replace function "public"."fn_grant_program_access_for_order"("p_order_id" "text", "p_user_id" "uuid", "p_paid_at" timestamp with time zone DEFAULT NULL::timestamp with time zone, "p_restore_revoked" boolean DEFAULT false) RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_order        public.orders;
  v_existing     public.program_access;
  v_item         record;
  v_bundle       record;
  v_paid_at      timestamptz;
  v_anchor       timestamptz;
  v_tz           text;
  v_start        timestamptz;
  v_expires      timestamptz;
  v_key          text;
  v_item_count   int    := 0;
  v_inserted     int    := 0;
  v_is_bundle    boolean;
  v_total_list   numeric;
  v_alloc        integer;
  v_skipped      jsonb  := '[]'::jsonb;
  v_service_keys text[] := '{}';
  v_blocked      text[] := '{}';
  v_keys         text[] := '{}';
  v_sync         jsonb  := '[]'::jsonb;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'order_not_found' using errcode = 'WC010';
  end if;

  -- 결제자 확인. p_user_id 는 호출부가 orders.user_id(결제자, 학부모 또는 동의만 한
  -- 주문의 학생, orders_user_id_is_payer_check)를 그대로 넘긴다.
  if v_order.user_id is distinct from p_user_id then
    raise exception 'order_user_mismatch' using errcode = 'WC011';
  end if;

  -- 2-a) R2c 상태 가드. 미승인, 미결제 주문에는 권한을 줄 수 없다.
  if v_order.status <> 'paid' then
    raise exception 'order_not_paid'
      using errcode = 'WC033',
            detail  = format('order_id=%s status=%s', p_order_id, v_order.status);
  end if;

  -- 도달 불가에 가까운 방어적 가드(orders_approval_before_payment_check 가
  -- 이미 묶어 둔다), baseline 원문 유지.
  if v_order.approval_status <> 'approved' then
    raise exception 'order_not_approved'
      using errcode = 'WC034',
            detail  = format('order_id=%s approval_status=%s', p_order_id, v_order.approval_status);
  end if;

  -- 테스트 결제 보류. 설정(test_payments_sandbox)이 켜진 곳에서 테스트 키로 낸 결제는 이용권을 주지 않는다.
  -- 주문은 paid 로 남고, 부여만 건너뛴 결과(ok=true, granted=[])를 돌려줘 결제완료 화면은 입장 버튼 없이 그대로 뜬다.
  -- 부여가 없으니 환불, 회수 함수는 닫을 줄이 없는 정상 경로로 끝난다.
  if public.fn_test_payment_held(v_order.is_test_payment) then
    return jsonb_build_object(
      'ok', true, 'granted', '[]'::jsonb, 'service_keys', '[]'::jsonb,
      'skipped', jsonb_build_array(jsonb_build_object('reason', 'test_payment_held')),
      'ledger_inserted', 0, 'synced', '[]'::jsonb, 'held', true);
  end if;

  if v_order.student_profile_id is null then
    return jsonb_build_object(
      'ok', true, 'granted', '[]'::jsonb, 'service_keys', '[]'::jsonb,
      'skipped', jsonb_build_array(jsonb_build_object('reason', 'order_has_no_user')),
      'ledger_inserted', 0, 'synced', '[]'::jsonb);
  end if;

  -- 부여 대상(학생) 단위로 부여, 회수를 직렬화한다(sql/64 salt=101).
  perform pg_advisory_xact_lock(hashtextextended(v_order.student_profile_id::text, 101));

  v_paid_at := coalesce(p_paid_at, v_order.paid_at, now());
  -- 결제한 사람(학부모 또는 학생)의 시간대. 이용 기간의 하루, 개월 경계가 이 시간대 기준이다.
  -- 결제 승인 라우트가 결제 직전에 브라우저 시간대로 덮어쓴 profiles.time_zone 이다.
  select pr.time_zone into v_tz from public.profiles pr where pr.id = v_order.user_id;
  if v_tz is null then
    raise exception 'buyer_profile_not_found' using errcode = 'WC010';
  end if;
  v_anchor  := public.fn_day_start(public.fn_local_date(v_paid_at, v_tz), v_tz);

  select count(*) into v_item_count from public.order_items where order_id = p_order_id;
  if v_item_count = 0 then
    return jsonb_build_object(
      'ok', false, 'error', 'no_order_items', 'granted', '[]'::jsonb,
      'service_keys', '[]'::jsonb, 'skipped', '[]'::jsonb,
      'ledger_inserted', 0, 'synced', '[]'::jsonb);
  end if;

  for v_item in
    select oi.id as order_item_id, oi.quantity, oi.price,
           oi.product_slug, oi.service_key,
           p.id as product_id, p.program_key, p.duration_months, p.session_quota,
           p.validity_days, p.addon_only
      from public.order_items oi
      left join public.products p
             on p.id = oi.product_id
             or (oi.product_id is null and p.slug = oi.product_slug)
     where oi.order_id = p_order_id
     order by oi.id asc
  loop
    if v_item.service_key is not null
       and not (v_item.service_key = any(v_service_keys)) then
      v_service_keys := v_service_keys || v_item.service_key;
    end if;

    select exists(
      select 1 from public.bundle_items bi where bi.product_id = v_item.product_id
    ) into v_is_bundle;

    if not v_is_bundle and v_item.program_key is null then
      v_skipped := v_skipped || jsonb_build_object(
        'order_item_id', v_item.order_item_id, 'product_slug', v_item.product_slug,
        'service_key', v_item.service_key, 'program_key', null,
        'reason', 'no_program_key_mapping');
      continue;
    end if;

    -- 수량 > 1 은 회차권(session_quota 있고 duration_months 없는 단일 상품)만 허용한다.
    if v_item.quantity <> 1
       and (v_is_bundle or v_item.session_quota is null or v_item.duration_months is not null) then
      v_skipped := v_skipped || jsonb_build_object(
        'order_item_id', v_item.order_item_id, 'product_slug', v_item.product_slug,
        'service_key', v_item.service_key, 'program_key', v_item.program_key,
        'reason', 'unsupported_quantity');
      continue;
    end if;

    if not v_is_bundle
       and v_item.duration_months is null and v_item.session_quota is null then
      raise exception 'product_entitlement_spec_missing'
        using errcode = 'WC012',
              detail  = format('order_item_id=%s product_slug=%s program_key=%s',
                               v_item.order_item_id, v_item.product_slug, v_item.program_key);
    end if;

    if v_is_bundle then
      -- 번들 분기, bundle_items 행별로 부여한다. paid_amount 는 list_price
      -- 비율 안분(반올림), 마지막 행(program_key 오름차순)이 잔차를 흡수해
      -- 합계가 라인 결제액(price*quantity)과 정확히 일치하게 한다.
      select coalesce(sum(bi.list_price), 0) into v_total_list
        from public.bundle_items bi
       where bi.product_id = v_item.product_id;

      for v_bundle in
        select bi.program_key, bi.duration_months, bi.session_quota, bi.validity_days,
               row_number() over (order by bi.program_key) as rn,
               count(*) over () as cnt,
               coalesce(
                 sum(round(bi.list_price::numeric * (v_item.price * v_item.quantity) / nullif(v_total_list, 0)))
                   over (order by bi.program_key rows between unbounded preceding and 1 preceding),
                 0
               )::int as prior_alloc,
               round(bi.list_price::numeric * (v_item.price * v_item.quantity) / nullif(v_total_list, 0))::int as row_alloc
          from public.bundle_items bi
         where bi.product_id = v_item.product_id
         order by bi.program_key
      loop
        v_alloc := case when v_bundle.rn = v_bundle.cnt
                        then (v_item.price * v_item.quantity) - v_bundle.prior_alloc
                        else v_bundle.row_alloc
                   end;

        select * into v_existing
          from public.program_access
         where id = v_order.student_profile_id and program_key = v_bundle.program_key
           for update;

        if found and v_existing.access_status = 'suspended' then
          v_skipped := v_skipped || jsonb_build_object(
            'order_item_id', v_item.order_item_id, 'product_slug', v_item.product_slug,
            'service_key', v_item.service_key, 'program_key', v_bundle.program_key,
            'reason', 'suspended_by_admin');
          if not (v_bundle.program_key = any(v_blocked)) then
            v_blocked := v_blocked || v_bundle.program_key;
          end if;
          continue;
        end if;

        if not p_restore_revoked
           and exists (
             select 1 from public.program_access_grants g
              where g.order_item_id = v_item.order_item_id
                and g.program_key = v_bundle.program_key
                and g.revoked_at is not null
           ) then
          v_skipped := v_skipped || jsonb_build_object(
            'order_item_id', v_item.order_item_id, 'product_slug', v_item.product_slug,
            'service_key', v_item.service_key, 'program_key', v_bundle.program_key,
            'reason', 'revoked_not_restored');
          if not (v_bundle.program_key = any(v_blocked)) then
            v_blocked := v_blocked || v_bundle.program_key;
          end if;
          continue;
        end if;

        if exists (
          select 1 from public.program_access_grants g
           where g.order_item_id = v_item.order_item_id
             and g.program_key = v_bundle.program_key
             and g.revoked_at is null
        ) then
          v_skipped := v_skipped || jsonb_build_object(
            'order_item_id', v_item.order_item_id, 'product_slug', v_item.product_slug,
            'service_key', v_item.service_key, 'program_key', v_bundle.program_key,
            'reason', 'already_granted');
          continue;
        end if;

        select greatest(v_anchor, max(g.expires_at)) into v_start
          from public.program_access_grants g
         where g.profile_id  = v_order.student_profile_id
           and g.program_key = v_bundle.program_key
           and g.revoked_at is null;
        v_start := coalesce(v_start, v_anchor);

        v_expires := coalesce(
          public.fn_add_months(v_start, v_bundle.duration_months, v_tz),
          case when v_bundle.validity_days is not null
               then v_start + make_interval(days => v_bundle.validity_days)
          end);

        insert into public.program_access_grants (
          profile_id, program_key, order_id, order_item_id,
          product_id, product_slug, granted_by,
          granted_months, granted_sessions, paid_amount, starts_at, expires_at,
          validity_days
        ) values (
          v_order.student_profile_id, v_bundle.program_key, p_order_id, v_item.order_item_id,
          v_item.product_id, v_item.product_slug, 'payment',
          v_bundle.duration_months, v_bundle.session_quota,
          v_alloc,
          v_start, v_expires,
          v_bundle.validity_days
        );
        v_inserted := v_inserted + 1;
      end loop;

      continue;
    end if;

    -- 스칼라 경로(기존 단일 권한 상품), 가드 키만 (order_item_id,
    -- program_key) 로 좁혔을 뿐 v_item.program_key 는 이 라인의 유일한
    -- 권한이라 결과는 원문과 동일하다.
    select * into v_existing
      from public.program_access
     where id = v_order.student_profile_id and program_key = v_item.program_key
       for update;

    if found and v_existing.access_status = 'suspended' then
      v_skipped := v_skipped || jsonb_build_object(
        'order_item_id', v_item.order_item_id, 'product_slug', v_item.product_slug,
        'service_key', v_item.service_key, 'program_key', v_item.program_key,
        'reason', 'suspended_by_admin');
      if not (v_item.program_key = any(v_blocked)) then
        v_blocked := v_blocked || v_item.program_key;
      end if;
      continue;
    end if;

    -- 2-b) R7, restore_revoked 판정을 원장(program_access_grants)으로.
    if not p_restore_revoked
       and exists (
         select 1 from public.program_access_grants g
          where g.order_item_id = v_item.order_item_id
            and g.program_key = v_item.program_key
            and g.revoked_at is not null
       ) then
      v_skipped := v_skipped || jsonb_build_object(
        'order_item_id', v_item.order_item_id, 'product_slug', v_item.product_slug,
        'service_key', v_item.service_key, 'program_key', v_item.program_key,
        'reason', 'revoked_not_restored');
      if not (v_item.program_key = any(v_blocked)) then
        v_blocked := v_blocked || v_item.program_key;
      end if;
      continue;
    end if;

    if exists (
      select 1 from public.program_access_grants g
       where g.order_item_id = v_item.order_item_id
         and g.program_key = v_item.program_key
         and g.revoked_at is null
    ) then
      v_skipped := v_skipped || jsonb_build_object(
        'order_item_id', v_item.order_item_id, 'product_slug', v_item.product_slug,
        'service_key', v_item.service_key, 'program_key', v_item.program_key,
        'reason', 'already_granted');
      continue;
    end if;

    select greatest(v_anchor, max(g.expires_at)) into v_start
      from public.program_access_grants g
     where g.profile_id  = v_order.student_profile_id
       and g.program_key = v_item.program_key
       and g.revoked_at is null;
    v_start   := coalesce(v_start, v_anchor);

    -- 추가 이용권은 기존 부여 만료 뒤로 미루지 않고 결제일에 시작한다.
    if v_item.addon_only then
      v_start := v_anchor;
    end if;

    -- 만료 파생(20260901 Ver10, §2-7), 기간(개월)이 있으면 구매자 시간대 달력 개월
    -- 덧셈, 없고 유효기간(일)이 있으면 시작 + 일수, 둘 다 없으면 무기한.
    -- fn_add_months 는 p_months NULL 이면 NULL 을 돌려주는 규약이라
    -- coalesce 로 두 축이 자연스럽게 이어진다.
    v_expires := coalesce(
      public.fn_add_months(v_start, v_item.duration_months, v_tz),
      case when v_item.validity_days is not null
           then v_start + make_interval(days => v_item.validity_days)
      end);

    insert into public.program_access_grants (
      profile_id, program_key, order_id, order_item_id,
      product_id, product_slug, granted_by,
      granted_months, granted_sessions, paid_amount, starts_at, expires_at,
      validity_days
    ) values (
      v_order.student_profile_id, v_item.program_key, p_order_id, v_item.order_item_id,
      v_item.product_id, v_item.product_slug, 'payment',
      v_item.duration_months, v_item.session_quota * coalesce(v_item.quantity, 1),
      coalesce(v_item.price, 0) * coalesce(v_item.quantity, 1),
      v_start, v_expires,
      v_item.validity_days
    );
    v_inserted := v_inserted + 1;
  end loop;

  select coalesce(array_agg(distinct g.program_key), '{}')
    into v_keys
    from public.program_access_grants g
   where g.order_id = p_order_id
     and g.revoked_at is null
     and not (g.program_key = any(v_blocked));

  foreach v_key in array v_keys loop
    v_sync := v_sync || public.fn_sync_program_access_cache(v_order.student_profile_id, v_key, null);
  end loop;

  return jsonb_build_object(
    'ok',              true,
    'granted',         to_jsonb(v_keys),
    'service_keys',    to_jsonb(v_service_keys),
    'skipped',         v_skipped,
    'ledger_inserted', v_inserted,
    'synced',          v_sync
  );
end;
$$;


-- 7. 매출 상세 뷰. 직전 정의(20261209070512_revenue_view_status_word_per_order.sql)에서 item_base 에 보류 주문 제외 조건만 더했다.
-- fn_settlement_days 와 fn_hq_b2c_summary 가 이 뷰를 읽어 함께 빠진다. 칸 목록과 순서는 그대로다.
CREATE OR REPLACE VIEW "public"."admin_revenue_items" WITH ("security_invoker"='on') AS
 WITH "item_base" AS (
         SELECT "oi"."id" AS "order_item_id",
            "oi"."order_id",
            "oi"."service_key",
            "oi"."name" AS "item_name",
            COALESCE("oi"."quantity", 1) AS "quantity",
            (COALESCE("oi"."list_price", "oi"."price", 0) * COALESCE("oi"."quantity", 1)) AS "list_amount",
            "o"."user_id" AS "payer_profile_id",
            "o"."student_profile_id",
            "o"."discount_amount" AS "order_discount_amount",
            "o"."paid_at",
            "o"."status" AS "order_status",
            "o"."method",
            "o"."raw",
            "sum"((COALESCE("oi"."list_price", "oi"."price", 0) * COALESCE("oi"."quantity", 1))) OVER (PARTITION BY "oi"."order_id") AS "order_list_total",
            min("oi"."id") OVER (PARTITION BY "oi"."order_id") AS "first_order_item_id"
           FROM ("public"."order_items" "oi"
             JOIN "public"."orders" "o" ON (("o"."id" = "oi"."order_id")))
          WHERE (NOT "public"."fn_test_payment_held"("o"."is_test_payment"))
        ), "item_amounts" AS (
         SELECT "b"."order_item_id",
            "b"."order_id",
            "b"."service_key",
            "b"."item_name",
            "b"."quantity",
            "b"."list_amount",
            "b"."payer_profile_id",
            "b"."student_profile_id",
            "b"."order_discount_amount",
            "b"."paid_at",
            "b"."order_status",
            "b"."method",
            "b"."raw",
            "b"."order_list_total",
            "b"."first_order_item_id",
                CASE
                    WHEN ("b"."order_list_total" > 0) THEN "round"(((("b"."order_discount_amount")::numeric * ("b"."list_amount")::numeric) / ("b"."order_list_total")::numeric))
                    ELSE (0)::numeric
                END AS "discount_amount"
           FROM "item_base" "b"
        ), "order_words" AS MATERIALIZED (
         SELECT "d"."order_id",
            "s"."status_word",
            "s"."partial"
           FROM ( SELECT DISTINCT "order_id"
                   FROM "item_amounts") "d"
             CROSS JOIN LATERAL "public"."fn_order_status_words"("d"."order_id") "s"("status_word", "partial")
        )
 SELECT "a"."order_item_id",
    "a"."order_id",
    "a"."paid_at",
    "a"."order_status",
    "a"."method",
    "a"."payer_profile_id",
    "payer"."name" AS "payer_name",
    "payer"."email" AS "payer_email",
    "a"."student_profile_id",
    "student"."name" AS "student_name",
    "a"."service_key",
    "a"."item_name",
    "a"."quantity",
    "a"."list_amount",
    "a"."discount_amount",
    (("a"."list_amount")::numeric - "a"."discount_amount") AS "paid_amount",
    COALESCE("refund"."refunded_amount", (0)::bigint) AS "refunded_amount",
        CASE
            WHEN (COALESCE("refund"."refunded_amount", (0)::bigint) > 0) THEN 'refunded'::"text"
            ELSE 'normal'::"text"
        END AS "revenue_status",
    ((("a"."list_amount")::numeric - "a"."discount_amount") - (COALESCE("refund"."refunded_amount", (0)::bigint))::numeric) AS "net_amount",
    ("a"."raw" -> 'card' ->> 'issuerCode') AS "card_issuer_code",
    ("a"."raw" -> 'card' ->> 'approveNo') AS "approve_no",
    ("a"."raw" -> 'easyPay' ->> 'provider') AS "easy_pay_provider",
    "public"."fn_manual_refund_available"("a"."order_id") AS "manual_refund_available",
    "os"."order_refunded_amount" AS "order_refunded_amount",
    "public"."fn_order_has_open_refund_request"("a"."order_id") AS "has_open_request",
    "public"."fn_order_processable_refund_request"("a"."order_id") AS "open_refund_request_id",
    "os"."has_ledger_row" AS "has_ledger_row",
    "os"."has_cash_pending" AS "has_cash_pending",
    "public"."fn_order_has_live_pass"("a"."order_id") AS "has_live_pass",
    "public"."fn_order_all_passes_revoked"("a"."order_id") AS "all_passes_revoked",
    "public"."fn_refund_max_amount"("a"."order_id") AS "max_refund_amount",
    "ow"."status_word" AS "status_word",
    "ow"."partial" AS "status_partial",
    ("pr"."window_key" IS NOT NULL) AS "has_processing_manual_refund",
    "pr"."window_key" AS "processing_manual_refund_window_key"
   FROM (((((("item_amounts" "a"
     LEFT JOIN "public"."profiles" "payer" ON (("payer"."id" = "a"."payer_profile_id")))
     LEFT JOIN "public"."profiles" "student" ON (("student"."id" = "a"."student_profile_id")))
     LEFT JOIN LATERAL ( SELECT (COALESCE(( SELECT "sum"("r"."amount") AS "sum"
                   FROM "public"."refund_requests" "r"
                  WHERE (("r"."order_item_id" = "a"."order_item_id") AND ("r"."status" = 'completed'::"text"))), (0)::bigint) + CASE
                    WHEN ("a"."order_item_id" = "a"."first_order_item_id") THEN COALESCE(( SELECT "sum"("m"."amount") AS "sum"
                       FROM "public"."manual_refunds" "m"
                      WHERE (("m"."order_id" = "a"."order_id") AND ("m"."status" = 'completed'::"text"))), (0)::bigint)
                    ELSE (0)::bigint
                END) AS "refunded_amount") "refund" ON (true))
     LEFT JOIN LATERAL ( SELECT ((COALESCE(( SELECT "sum"("rr"."amount") AS "sum"
                   FROM "public"."refund_requests" "rr"
                  WHERE (("rr"."order_id" = "a"."order_id") AND ("rr"."status" = 'completed'::"text"))), (0)::bigint) + COALESCE(( SELECT "sum"("mm"."amount") AS "sum"
                   FROM "public"."manual_refunds" "mm"
                  WHERE (("mm"."order_id" = "a"."order_id") AND ("mm"."status" = 'completed'::"text"))), (0)::bigint)))::integer AS "order_refunded_amount",
            (EXISTS ( SELECT 1
                   FROM "public"."refund_requests" "rl"
                  WHERE (("rl"."order_id" = "a"."order_id") AND ("rl"."status" = ANY (ARRAY['completed'::"text", 'cash_pending'::"text"])))) OR EXISTS ( SELECT 1
                   FROM "public"."manual_refunds" "ml"
                  WHERE (("ml"."order_id" = "a"."order_id") AND ("ml"."status" = ANY (ARRAY['completed'::"text", 'cash_pending'::"text"]))))) AS "has_ledger_row",
            (EXISTS ( SELECT 1
                   FROM "public"."refund_requests" "rc"
                  WHERE (("rc"."order_id" = "a"."order_id") AND ("rc"."status" = 'cash_pending'::"text"))) OR EXISTS ( SELECT 1
                   FROM "public"."manual_refunds" "mc"
                  WHERE (("mc"."order_id" = "a"."order_id") AND ("mc"."status" = 'cash_pending'::"text")))) AS "has_cash_pending") "os" ON (true))
     LEFT JOIN "order_words" "ow" ON (("ow"."order_id" = "a"."order_id")))
     LEFT JOIN LATERAL ( SELECT "pm"."window_key"
           FROM "public"."manual_refunds" "pm"
          WHERE (("pm"."order_id" = "a"."order_id") AND ("pm"."status" = 'processing'::"text"))
         LIMIT 1) "pr" ON (true))
  WHERE (("a"."order_status" = ANY (ARRAY['paid'::"text", 'refunded'::"text"])) OR (EXISTS ( SELECT 1
           FROM "public"."refund_requests" "sr"
          WHERE (("sr"."order_id" = "a"."order_id") AND "sr"."created_by_system"))));

-- 8. 환불 처리 대장. 직전 정의(20261208065937_refund_ledger_manual.sql)에서 두 원천의 WHERE 에 보류 주문 제외만 더했다.
-- 보류 주문은 매출에 없으니 환불만 정산에 남지 않게 한다. fn_settlement_days 가 이 뷰의 환불을 모은다.
CREATE OR REPLACE VIEW "public"."admin_refund_ledger" WITH ("security_invoker"='on') AS
 SELECT "r"."id",
    "r"."completed_at",
    "r"."order_id",
    COALESCE("student"."name", "payer"."name") AS "student_name",
    COALESCE("student"."org_code", "payer"."org_code") AS "org_code",
    "r"."order_name" AS "program_name",
    "o"."amount" AS "paid_amount",
    "r"."amount" AS "refund_amount",
    "r"."refund_method",
        CASE
            WHEN ("r"."created_by_system" AND ("r"."processed_by" IS NULL)) THEN '시스템'::"text"
            ELSE "handler"."name"
        END AS "processed_by_name",
    "r"."reason",
    "r"."admin_memo",
    "r"."status",
    "tenant"."name" AS "tenant_name",
    COALESCE("r"."cash_pending_at", "r"."completed_at") AS "processed_at",
    ("r"."toss_cancel" ->> 'transactionKey'::"text") AS "transaction_key",
    "r"."transfer_proof",
    concat_ws(' ', "r"."reason", ('(온라인 신청 #' || "r"."id" || ' 연계)')) AS "reason_label",
    'request'::"text" AS "source",
    NULL::"date" AS "request_date"
   FROM ((((("public"."refund_requests" "r"
     LEFT JOIN "public"."orders" "o" ON (("o"."id" = "r"."order_id")))
     LEFT JOIN "public"."profiles" "student" ON (("student"."id" = "r"."student_profile_id")))
     LEFT JOIN "public"."profiles" "payer" ON (("payer"."id" = "r"."user_id")))
     LEFT JOIN "public"."profiles" "handler" ON (("handler"."id" = "r"."processed_by")))
     LEFT JOIN "public"."tenants" "tenant" ON (("tenant"."id" = COALESCE("student"."tenant_id", "payer"."tenant_id"))))
  WHERE (("r"."status" = ANY (ARRAY['completed'::"text", 'cash_pending'::"text"])) AND (NOT "public"."fn_test_payment_held"("o"."is_test_payment")))
UNION ALL
 SELECT "m"."id",
    "m"."completed_at",
    "m"."order_id",
    COALESCE("student"."name", "payer"."name") AS "student_name",
    COALESCE("student"."org_code", "payer"."org_code") AS "org_code",
    "o"."order_name" AS "program_name",
    "o"."amount" AS "paid_amount",
    "m"."amount" AS "refund_amount",
    "m"."refund_method",
    "handler"."name" AS "processed_by_name",
    "m"."reason",
    NULL::"text" AS "admin_memo",
    "m"."status",
    "tenant"."name" AS "tenant_name",
    COALESCE("m"."cash_pending_at", "m"."completed_at") AS "processed_at",
    ("m"."toss_cancel" ->> 'transactionKey'::"text") AS "transaction_key",
    "m"."transfer_proof",
    concat_ws(' ', "m"."reason", '(수기 접수)') AS "reason_label",
    'manual'::"text" AS "source",
    "m"."request_date" AS "request_date"
   FROM ((((("public"."manual_refunds" "m"
     LEFT JOIN "public"."orders" "o" ON (("o"."id" = "m"."order_id")))
     LEFT JOIN "public"."profiles" "student" ON (("student"."id" = "o"."student_profile_id")))
     LEFT JOIN "public"."profiles" "payer" ON (("payer"."id" = "m"."payer_user_id")))
     LEFT JOIN "public"."profiles" "handler" ON (("handler"."id" = "m"."processed_by")))
     LEFT JOIN "public"."tenants" "tenant" ON (("tenant"."id" = COALESCE("student"."tenant_id", "payer"."tenant_id"))))
  WHERE (("m"."status" = ANY (ARRAY['completed'::"text", 'cash_pending'::"text"])) AND (NOT "public"."fn_test_payment_held"("o"."is_test_payment")));

-- 9. 본사 추이의 결제 주문 수. 직전 정의(20261123153447_utc_drop_legacy_kst.sql)에서 paid 조건에 보류 주문 제외만 더했다.
CREATE OR REPLACE FUNCTION "public"."fn_hq_trend_buckets"("p_from" "date", "p_to" "date", "p_grain" "text", "p_mau_mode" "text", "p_include_internal" boolean, "p_tz" "text") RETURNS TABLE("bucket_start" "date", "bucket_end" "date", "signups" bigint, "signups_by_member_type" "jsonb", "paid_orders" bigint)
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
  with buckets as (
    select h.bucket_start as b_start, h.bucket_end as b_end
      from public.fn_hq_buckets(p_from, p_to, p_grain, p_mau_mode) h
  ),
  joined as (
    select public.fn_local_date(p.created_at, p_tz) as day, coalesce(p.member_type, 'none') as member_type
      from public.profiles p
     where p.created_at >= public.fn_day_start(p_from, p_tz)
       and p.created_at < public.fn_day_start(p_to + 1, p_tz)
       and public.fn_hq_stat_included(p.id, p_include_internal)
  ),
  signup_types as (
    select b.b_start, j.member_type, count(*) as n
      from buckets b
      join joined j on j.day between b.b_start and b.b_end
     group by b.b_start, j.member_type
  ),
  signup_totals as (
    select s.b_start, sum(s.n)::bigint as n, jsonb_object_agg(s.member_type, s.n) as types
      from signup_types s
     group by s.b_start
  ),
  paid as (
    select public.fn_local_date(o.paid_at, p_tz) as day
      from public.orders o
     where o.status in ('paid', 'refunded')
       and not public.fn_test_payment_held(o.is_test_payment)
       and o.paid_at >= public.fn_day_start(p_from, p_tz)
       and o.paid_at < public.fn_day_start(p_to + 1, p_tz)
       and public.fn_hq_stat_included(o.student_profile_id, p_include_internal)
  ),
  paid_totals as (
    select b.b_start, count(*)::bigint as n
      from buckets b
      join paid x on x.day between b.b_start and b.b_end
     group by b.b_start
  )
  select b.b_start,
         b.b_end,
         coalesce(s.n, 0)::bigint,
         coalesce(s.types, '{}'::jsonb),
         coalesce(o.n, 0)::bigint
    from buckets b
    left join signup_totals s on s.b_start = b.b_start
    left join paid_totals o on o.b_start = b.b_start
   order by b.b_start;
$$;

