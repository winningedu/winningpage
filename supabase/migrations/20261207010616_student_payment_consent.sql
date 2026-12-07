-- 학생 결제 업데이트(2단계): 학부모가 결제 없이 동의만 하고 학생이 결제하는 주문을 담는다.
-- 근거: callmentor-notes/decisions.md "2026-12-04 위닝 3차 답변 반영" 1-1 (가)~(마), 사용자 결정 2026-12-07("동의만 함"과 학생 결제는 모든 상품에 연다).
--
-- 기존 주문 처리: approval_method 는 NOT NULL DEFAULT 'parent_pays' 라 데이터 문 없이 모든 기존 주문이 "학부모 결제"로 유효하다.
-- consented_by, consented_at 은 NULL 허용이고 동의만 함 주문에서만 채워진다(아래 검사로 묶는다).

alter table public.orders
  add column approval_method text not null default 'parent_pays',
  add column consented_by uuid,
  add column consented_at timestamptz;

alter table public.orders
  add constraint orders_approval_method_check
  check (approval_method in ('consent_only', 'parent_pays'));

alter table public.orders
  add constraint orders_consented_by_fkey
  foreign key (consented_by) references public.profiles (id) on delete restrict;

-- 동의 기록은 한 쌍이고, 동의만 함 주문에만 있다.
alter table public.orders
  add constraint orders_consent_pairing_check
  check (
    (approval_method = 'consent_only') = (consented_at is not null)
    and (consented_at is null) = (consented_by is null)
  );

comment on column public.orders.approval_method is '승인 방식. parent_pays = 학부모가 결제 화면에서 수락하고 직접 결제(기본값, 기존 주문 전부), consent_only = 학부모가 결제 없이 동의만 하고 학생이 결제(fn_consent_enrollment).';
comment on column public.orders.consented_by is '동의만 함 주문에서 동의한 학부모 프로필 id. 학부모 결제 주문은 NULL.';
comment on column public.orders.consented_at is '동의만 함 주문에서 학부모가 동의한 시각. 학부모 결제 주문은 NULL.';

-- user_id 는 결제자다. 학부모 결제 주문은 학부모, 동의만 함 주문은 동의 때 학생으로 바뀐다.
alter table public.orders drop constraint orders_user_id_is_parent_check;

alter table public.orders
  add constraint orders_user_id_is_payer_check
  check (
    user_id = parent_profile_id
    or (approval_method = 'consent_only' and user_id = student_profile_id)
  );

comment on constraint orders_user_id_is_payer_check on public.orders is 'orders.user_id 는 결제자다. 학부모 결제 주문은 parent_profile_id 와 같고, 동의만 함 주문은 student_profile_id 와 같다(학생 결제).';
comment on column public.orders.parent_profile_id is '결제 요청에 응답하는 학부모. 학부모 결제 주문에서는 orders.user_id 와 같고, 동의만 함 주문에서는 동의한 학부모이며 결제자는 학생(orders.user_id)이다.';

-- 학부모가 결제 없이 동의만 한다. 쿠폰은 붙이지 않고(쿠폰 홀드 30분 안에 학생이 결제하지 않으면 금액이 바뀌므로) 상품도 바꾸지 못한다.
-- 승인 상태와 승인 방식, 동의한 학부모와 시각, 결제자(user_id = 학생)를 한 문장으로 남긴다.
create or replace function public.fn_consent_enrollment(p_order_id text)
returns table(
  order_id text,
  status text,
  approval_status text,
  approval_method text,
  amount integer,
  consented_at timestamptz
)
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_order public.orders;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'order_not_found' using errcode = 'WC021';
  end if;

  if v_order.parent_profile_id is distinct from auth.uid() then
    raise exception 'not_order_parent' using errcode = 'WC022';
  end if;

  if v_order.approval_status <> 'requested' then
    raise exception 'enrollment_not_pending' using errcode = 'WC023';
  end if;

  if v_order.status <> 'pending' then
    raise exception 'order_not_pending' using errcode = 'WC040';
  end if;

  -- 동의는 연결된 학부모만 한다. 연결이 해제됐으면 막는다.
  if not public.fn_is_linked_pair(v_order.student_profile_id, v_order.parent_profile_id) then
    raise exception 'pair_not_linked' using errcode = 'WC042';
  end if;

  update public.orders o
     set approval_status = 'approved',
         approval_method = 'consent_only',
         responded_at    = now(),
         consented_by    = auth.uid(),
         consented_at    = now(),
         user_id         = o.student_profile_id
   where o.id = p_order_id
  returning * into v_order;

  return query
    select v_order.id, v_order.status, v_order.approval_status, v_order.approval_method,
           v_order.amount, v_order.consented_at;
end;
$$;

comment on function public.fn_consent_enrollment(text) is '학부모가 결제 없이 동의만 한다(approval_method = consent_only). 쿠폰은 붙이지 않고 user_id 를 학생(결제자)으로 바꾼다. 주문 없음 WC021, 학부모 아님 WC022, 이미 처리됨 WC023/WC040, 연결 해제 WC042.';

grant execute on function public.fn_consent_enrollment(text) to authenticated;

-- 권한 부여 함수: 결제자 확인은 orders.user_id 로, 이용 기간의 하루 경계는 결제한 사람의 time_zone 으로 한다.
-- 근거 1-1 (다): "orders 테이블 제약 orders_user_id_is_parent_check 와 결제 부여 함수의 order_user_mismatch 를 고친다 ... 이용 기간의 하루 경계는 결제한 사람(학생) 프로필 시간대로 자른다."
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

-- 권한 회수 함수: 같은 결제자 확인. 근거 1-1 (라): "fn_revoke_program_access_for_order ... 에도 같은 막음이 있어 (다)와 같이 고친다."
create or replace function "public"."fn_revoke_program_access_for_order"("p_order_id" "text", "p_user_id" "uuid", "p_payment_status" "text" DEFAULT 'refunded'::"text", "p_reason" "text" DEFAULT 'order_revoked'::"text", "p_order_item_ids" bigint[] DEFAULT NULL::bigint[]) RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_order   public.orders;
  v_status  text;
  v_reason  text;
  v_keys    text[] := '{}';
  v_key     text;
  v_closed  int    := 0;
  v_sync    jsonb  := '[]'::jsonb;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'order_not_found' using errcode = 'WC010';
  end if;

  -- 결제자(학부모 또는 동의만 한 주문의 학생) 확인. 부여 함수와 같은 근거의 가드다.
  if v_order.user_id is distinct from p_user_id then
    raise exception 'order_user_mismatch' using errcode = 'WC011';
  end if;

  -- student_profile_id 는 NOT NULL 이 보장돼 도달 불가에 가깝다(원문 유지).
  if v_order.student_profile_id is null then
    return jsonb_build_object(
      'ok', true, 'revoked', '[]'::jsonb, 'recalculated', '[]'::jsonb,
      'skipped', jsonb_build_array(jsonb_build_object('reason', 'order_has_no_user')),
      'ledger_closed', 0, 'synced', '[]'::jsonb);
  end if;

  -- 5-e절과 같은 락 순서(주문 행 다음 advisory, 대상은 student_profile_id).
  perform pg_advisory_xact_lock(hashtextextended(v_order.student_profile_id::text, 101));

  v_status := case when p_payment_status in ('refunded', 'cancelled')
                   then p_payment_status else 'refunded' end;
  v_reason := coalesce(nullif(btrim(p_reason), ''), 'order_revoked');

  -- 부분해지(20260901 Ver10), p_order_item_ids 가 있으면 그 라인만 닫는다.
  -- 잔여 구성서비스는 존속한다(제33조의2 ⑧).
  with closed as (
    update public.program_access_grants g
       set revoked_at    = now(),
           revoke_reason = v_reason,
           updated_at    = now()
     where g.order_id = p_order_id
       and g.revoked_at is null
       and (p_order_item_ids is null or g.order_item_id = any(p_order_item_ids))
    returning g.program_key
  )
  select coalesce(array_agg(distinct program_key), '{}'), count(*)
    into v_keys, v_closed
    from closed;

  if array_length(v_keys, 1) is null then
    select coalesce(array_agg(distinct g.program_key), '{}')
      into v_keys
      from public.program_access_grants g
     where g.order_id = p_order_id
       and (p_order_item_ids is null or g.order_item_id = any(p_order_item_ids));
  end if;

  -- 캐시 재계산, fn_sync_program_access_cache 는 살아있는 부여에서 다시
  -- 계산하므로, 같은 program_key 의 다른 부여가 남아 있으면 활성이 유지되고
  -- 전부 닫혔을 때만 v_status 로 종결된다(부분해지에 그대로 안전).
  foreach v_key in array v_keys loop
    v_sync := v_sync || public.fn_sync_program_access_cache(v_order.student_profile_id, v_key, v_status);
  end loop;

  return jsonb_build_object(
    'ok',            true,
    'revoked',       to_jsonb(v_keys),
    'recalculated',  to_jsonb(v_keys),
    'skipped',       '[]'::jsonb,
    'ledger_closed', v_closed,
    'synced',        v_sync
  );
end;
$$;
