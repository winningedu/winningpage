-- 판매 시점 스냅숏과 이용권 기간. 정본: 어드민 PRD-03#4.3, PRD-04#5.6, 5.10, 10.5, 10.6, 10.7, 10.9, PRD-02#8.6.
-- 기존 부여(program_access_grants)는 다시 계산하지 않는다(소유자 결정 2026-12-11). 새 규칙은 스냅숏이 있는 새 주문에만 걸린다.

-- 1. 상품의 지금 판매 조건. 구성 상품이 아니면 components 는 null 이다.
create function public.fn_product_entitlement_terms(p_product_id uuid) returns jsonb
    language sql stable
    set search_path to 'public', 'pg_temp'
    as $$
  select jsonb_build_object(
    'duration_months', p.duration_months,
    'session_quota', p.session_quota,
    'validity_days', p.validity_days,
    'components', (
      select jsonb_agg(jsonb_build_object(
               'program_key', bi.program_key,
               'duration_months', bi.duration_months,
               'session_quota', bi.session_quota,
               'validity_days', bi.validity_days,
               'list_price', bi.list_price) order by bi.program_key)
        from public.bundle_items bi
       where bi.product_id = p.id))
    from public.products p
   where p.id = p_product_id
$$;

-- 2. 주문 줄이 산 때의 조건을 갖는다. 주문을 만드는 경로가 여럿이라 트리거 한 곳에서 채운다.
alter table public.order_items add column entitlement_snapshot jsonb;
comment on column public.order_items.entitlement_snapshot is '산 때의 이용기간, 횟수, 유효기간, 구성(PRD-03#4.3, PRD-04#5.10). null 이면 이 칸이 생기기 전의 주문이다.';

create function public.fn_order_items_snapshot_terms() returns trigger
    language plpgsql
    set search_path to 'public', 'pg_temp'
    as $$
begin
  new.entitlement_snapshot := public.fn_product_entitlement_terms(coalesce(
    new.product_id,
    (select p.id from public.products p where p.slug = new.product_slug)));
  return new;
end $$;

create trigger order_items_snapshot_terms
  before insert on public.order_items
  for each row execute function public.fn_order_items_snapshot_terms();

-- 3. 실제 결제액(쿠폰 할인 뒤)의 구성별 몫(PRD-04#10.9). 1원 밑은 올리고, 증정(개별 정가 0원)은 0원이다.
-- 줄 자체의 상품 할인(정가와 판매가의 차이)은 그 줄에 남는다. 쿠폰 할인액(줄 판매가 합에서 주문 결제액을 뺀 값)만
-- 줄의 개별 정가 비율로 나누고, 줄의 쿠폰 몫은 원 단위로 내린다. 줄 결제액은 줄 판매가에서 줄의 쿠폰 몫을 뺀 값이라
-- 몫의 합이 쿠폰 할인액보다 줄마다 1원 밑으로 모자랄 수 있고 그 차이는 회사가 부담한다(약관 제33조의3, 어드민 REV 202줄).
-- 패키지 줄의 개별 정가는 구성 개별 정가의 합이고, 단일 상품 줄은 상품 자체 할인 전 가격(order_items.list_price)이다.
-- 줄 결제액은 그 줄의 구성끼리 개별 정가 비율로 나눈다. 쿠폰이 걸린 서비스를 정하는 컬럼은 아직 없어 쿠폰은 모든 줄에 걸린다.
create function public.fn_order_paid_split(p_order_id text)
    returns table (order_item_id bigint, program_key text, paid_amount integer)
    language sql stable
    set search_path to 'public', 'pg_temp'
    as $$
  with line as (
    select oi.id, oi.quantity, oi.list_price, oi.price::bigint * oi.quantity as line_paid, p.program_key,
           coalesce(oi.entitlement_snapshot, public.fn_product_entitlement_terms(p.id)) -> 'components' as components
      from public.order_items oi
      left join public.products p
             on p.id = oi.product_id
             or (oi.product_id is null and p.slug = oi.product_slug)
     where oi.order_id = p_order_id
  ), part as (
    select l.id, l.line_paid, c.program_key is not null as in_package,
           coalesce(c.program_key, l.program_key) as program_key,
           coalesce(c.list_price::bigint, l.list_price::bigint) * l.quantity as list_weight
      from line l
      left join lateral jsonb_to_recordset(
        case when jsonb_typeof(l.components) = 'array' then l.components else '[]'::jsonb end
      ) as c(program_key text, list_price int) on true
  ), line_list as (
    select id, line_paid, sum(list_weight) as list_weight
      from part
     group by id, line_paid
  ), coupon as (
    select greatest(sum(ll.line_paid) - o.amount, 0)::bigint as discount
      from line_list ll
      join public.orders o on o.id = p_order_id
     group by o.amount
  ), net as (
    select ll.id,
           ll.line_paid - coalesce(div(c.discount * ll.list_weight, nullif(sum(ll.list_weight) over (), 0)), 0)::bigint as pool
      from line_list ll cross join coupon c
  ), share as (
    select part.id, part.program_key, net.pool,
           case when part.in_package then part.list_weight else 1 end as weight,
           case when part.in_package then sum(part.list_weight) over (partition by part.id) else 1 end::bigint as total
      from part join net on net.id = part.id
  )
  select s.id, s.program_key, coalesce(div(s.pool * s.weight + s.total - 1, nullif(s.total, 0)), 0)::int
    from share s
$$;

-- 이용기간과 횟수가 함께 있는 부여의 달력 이용기간 끝과 이용 시작 기한(PRD-04#10.5, 10.7). 그 밖의 부여는 NULL.
alter table public.program_access_grants add column period_ends_at timestamptz;
alter table public.program_access_grants add column start_deadline_at timestamptz;
comment on column public.program_access_grants.period_ends_at is
  '달력으로 센 이용기간의 끝. 뒤에 사는 기간 구성은 이때부터 센다(PRD-04#10.5).';
comment on column public.program_access_grants.start_deadline_at is
  '이 시각 전에 이용을 시작해야 남은 횟수를 계속 쓴다. 시작하지 않으면 이때 끝난다(PRD-04#10.7).';

-- 이용을 시작한 기간과 횟수 부여는 남은 횟수를 다 쓸 때까지 끝나는 날이 없다(PRD-04#10.7).
alter table public.program_access_grants drop constraint pag_expiry_derivation_check;
alter table public.program_access_grants add constraint pag_expiry_derivation_check check (
  ((granted_months is null and validity_days is null) = (expires_at is null))
  or (expires_at is null and start_deadline_at is not null));

-- 회차 원장이 바뀔 때 시작 기한이 있는 부여의 끝을 다시 정한다. 시작은 순 차감이 있는 것이다.
create function public.fn_credit_ledger_reopen_grant() returns trigger
    language plpgsql security definer
    set search_path to 'public', 'pg_temp'
    as $$
declare
  v_grant public.program_access_grants;
  v_used  integer;
begin
  select * into v_grant from public.program_access_grants where id = new.grant_id for update;
  if v_grant.start_deadline_at is null or v_grant.revoked_at is not null then
    return null;
  end if;
  -- 이미 끝난 부여에 뒤늦게 넣은 차감은 부여를 다시 열지 않는다.
  if new.delta < 0 and v_grant.expires_at <= new.created_at then
    return null;
  end if;

  select -coalesce(sum(delta), 0) into v_used
    from public.performance_credit_ledger where grant_id = v_grant.id;

  update public.program_access_grants
     set expires_at = case
           when v_used <= 0 then start_deadline_at
           when v_used < granted_sessions then null
           else greatest(start_deadline_at, new.created_at)
         end,
         updated_at = now()
   where id = v_grant.id;
  perform public.fn_sync_program_access_cache(v_grant.profile_id, v_grant.program_key, null);
  return null;
end $$;
create trigger performance_credit_ledger_reopen_grant
  after insert on public.performance_credit_ledger
  for each row execute function public.fn_credit_ledger_reopen_grant();

-- 이용권(상품과 패키지 구성)의 유효기간은 30일이다(PRD-02#8.6). 다른 값은 약관을 먼저 고쳐야 한다.
-- 부여 원장의 validity_days 는 관리자 직접 부여가 일수를 담으므로 제한하지 않는다.
-- 기존 행은 검사하지 않고(not valid) 새로 넣거나 고치는 행부터 막는다.
alter table public.products add constraint products_validity_days_fixed_check
  check (validity_days is null or validity_days = 30) not valid;
alter table public.bundle_items add constraint bundle_items_validity_days_fixed_check
  check (validity_days is null or validity_days = 30) not valid;

-- 4. 부여 한 건의 시작과 끝. 단일 상품과 패키지 구성이 같은 규칙을 쓴다.
-- p_new_order 가 아니면(스냅숏이 없는 옛 주문) 남은 기간 뒤에 시작해 개월이나 일수를 더하던 대로 둔다.
create function public.fn_entitlement_window(
  p_profile uuid, p_program_key text, p_anchor timestamptz, p_tz text,
  p_months integer, p_sessions integer, p_validity_days integer, p_new_order boolean, p_addon boolean,
  out starts_at timestamptz, out expires_at timestamptz,
  out period_ends_at timestamptz, out start_deadline_at timestamptz)
    language plpgsql stable
    set search_path to 'public', 'pg_temp'
    as $$
declare
  v_first_day date;
  v_same_day  date;
begin
  -- 이용권(이용기간 없는 구성): 결제한 날에 시작하고, 결제한 날에 유효기간 일수를 더한 날까지 쓴다(PRD-04#5.6).
  if p_new_order and p_months is null and p_validity_days is not null then
    starts_at  := p_anchor;
    expires_at := public.fn_day_start(public.fn_local_date(p_anchor, p_tz) + p_validity_days + 1, p_tz);
    return;
  end if;

  -- 추가 이용권은 기존 부여 만료 뒤로 미루지 않고 결제일에 시작한다.
  -- 새 주문의 이용기간과 횟수가 함께 있는 구성도 남은 기간과 상관없이 결제한 날에 시작한다(PRD-04#10.5).
  select case when p_addon or (p_new_order and p_months is not null and p_sessions is not null) then p_anchor else greatest(p_anchor, max(coalesce(g.period_ends_at, g.expires_at))) end
    into starts_at
    from public.program_access_grants g
   where g.profile_id  = p_profile
     and g.program_key = p_program_key
     and g.revoked_at is null;

  if p_new_order and p_months is not null then
    -- 개월은 달력의 달로 센다(PRD-04#10.6). 기다렸다가 0시에 시작하면 그날부터, 그 밖에는 시작한 날의 다음 날부터 센다.
    v_first_day := public.fn_local_date(starts_at, p_tz);
    if not (starts_at > p_anchor and starts_at = public.fn_day_start(v_first_day, p_tz)) then
      v_first_day := v_first_day + 1;
    end if;
    -- 끝 달에 같은 날이 없으면(더하기가 말일로 당겨지면) 그 말일까지 쓴다.
    v_same_day := (v_first_day + make_interval(months => p_months))::date;
    if extract(day from v_same_day) < extract(day from v_first_day) then
      v_same_day := v_same_day + 1;
    end if;
    expires_at := public.fn_day_start(v_same_day, p_tz);
    -- 기간과 횟수 구성: 이용기간 끝과 결제일에 30일을 더한 날 중 늦은 날 안에 시작해야 한다(PRD-04#10.7).
    if p_sessions is not null then
      period_ends_at    := expires_at;
      start_deadline_at := greatest(
        period_ends_at,
        public.fn_day_start(public.fn_local_date(p_anchor, p_tz) + 31, p_tz));
      expires_at        := start_deadline_at;
    end if;
    return;
  end if;

  expires_at := coalesce(
    public.fn_add_months(starts_at, p_months, p_tz),
    case when p_validity_days is not null
         then starts_at + make_interval(days => p_validity_days)
    end);
end $$;

-- 5. 이용권 부여. 직전 정의(20261210212500_test_payment_sandbox.sql)에서 판매 조건, 결제액 나누기, 기간 계산만 바꿨다.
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
  v_period_ends  timestamptz;
  v_deadline     timestamptz;
  v_key          text;
  v_item_count   int    := 0;
  v_inserted     int    := 0;
  v_is_bundle    boolean;
  v_components   jsonb;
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
           p.id as product_id, p.program_key, p.addon_only,
           oi.entitlement_snapshot is not null as is_new,
           (t.terms ->> 'duration_months')::int as duration_months,
           (t.terms ->> 'session_quota')::int as session_quota,
           (t.terms ->> 'validity_days')::int as validity_days,
           t.terms -> 'components' as components
      from public.order_items oi
      left join public.products p
             on p.id = oi.product_id
             or (oi.product_id is null and p.slug = oi.product_slug)
      -- 산 때의 조건이 있으면 그것만 쓴다(PRD-03#4.3). 스냅숏이 없는 옛 주문은 지금 상품을 읽는다.
      cross join lateral (
        select coalesce(oi.entitlement_snapshot, public.fn_product_entitlement_terms(p.id)) as terms
      ) t
     where oi.order_id = p_order_id
     order by oi.id asc
  loop
    if v_item.service_key is not null
       and not (v_item.service_key = any(v_service_keys)) then
      v_service_keys := v_service_keys || v_item.service_key;
    end if;

    v_components := nullif(v_item.components, 'null'::jsonb);
    v_is_bundle  := v_components is not null;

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
      -- 번들 분기, 구성마다 부여한다. paid_amount 는 fn_order_paid_split 의 몫이다.
      for v_bundle in
        select bi.program_key, bi.duration_months, bi.session_quota, bi.validity_days
          from jsonb_to_recordset(v_components)
               as bi(program_key text, duration_months int, session_quota int, validity_days int, list_price int)
         order by bi.program_key
      loop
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

        select w.starts_at, w.expires_at, w.period_ends_at, w.start_deadline_at
          into v_start, v_expires, v_period_ends, v_deadline
          from public.fn_entitlement_window(
                 v_order.student_profile_id, v_bundle.program_key, v_anchor, v_tz,
                 v_bundle.duration_months, v_bundle.session_quota, v_bundle.validity_days,
                 v_item.is_new, false) w;

        insert into public.program_access_grants (
          profile_id, program_key, order_id, order_item_id,
          product_id, product_slug, granted_by,
          granted_months, granted_sessions, paid_amount, starts_at, expires_at, period_ends_at, start_deadline_at,
          validity_days
        ) values (
          v_order.student_profile_id, v_bundle.program_key, p_order_id, v_item.order_item_id,
          v_item.product_id, v_item.product_slug, 'payment',
          v_bundle.duration_months, v_bundle.session_quota,
          (select s.paid_amount from public.fn_order_paid_split(p_order_id) s
            where s.order_item_id = v_item.order_item_id and s.program_key = v_bundle.program_key),
          v_start, v_expires, v_period_ends, v_deadline,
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

    select w.starts_at, w.expires_at, w.period_ends_at, w.start_deadline_at
          into v_start, v_expires, v_period_ends, v_deadline
      from public.fn_entitlement_window(
             v_order.student_profile_id, v_item.program_key, v_anchor, v_tz,
             v_item.duration_months, v_item.session_quota, v_item.validity_days,
             v_item.is_new, v_item.addon_only) w;

    insert into public.program_access_grants (
      profile_id, program_key, order_id, order_item_id,
      product_id, product_slug, granted_by,
      granted_months, granted_sessions, paid_amount, starts_at, expires_at, period_ends_at, start_deadline_at,
      validity_days
    ) values (
      v_order.student_profile_id, v_item.program_key, p_order_id, v_item.order_item_id,
      v_item.product_id, v_item.product_slug, 'payment',
      v_item.duration_months, v_item.session_quota * coalesce(v_item.quantity, 1),
      (select s.paid_amount from public.fn_order_paid_split(p_order_id) s
        where s.order_item_id = v_item.order_item_id and s.program_key = v_item.program_key),
      v_start, v_expires, v_period_ends, v_deadline,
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
