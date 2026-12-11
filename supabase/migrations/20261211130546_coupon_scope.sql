-- 쿠폰의 적용 범위와 적용 제외 상품(CPN-02#7, #8, CPN-03#6, PRD-04#10).
-- 범위는 모든 상품, 특정 카테고리(products.service_key), 특정 상품 셋이다. 패키지 상품(bundle_items 가 있는 상품)은
-- 특정 카테고리에 들지 않고, 특정 상품으로 고르거나 모든 상품일 때만 쓸 수 있다.
-- 범위나 적용 제외가 있는 쿠폰의 할인은 쓸 수 있는 줄의 판매가 합에 걸고, 그 합에 닿으면 쓸 수 없다.
-- 최소 주문 금액은 전과 같이 주문 전체 판매가 합과 비교한다.
-- 판정 함수 셋은 마지막 정의(20261207041638, 20261211111438)를 그대로 옮기고 범위 부분만 바꾼다.
-- 결제액 배분(fn_order_paid_split, admin_revenue_items)은 승인 때 남긴 주문 줄에만 쿠폰 할인을 나눈다(약관 제33조의3).

alter table public.coupons
  add column scope_type text not null default 'all',
  add column scope_category_keys text[] not null default '{}',
  add column scope_product_ids uuid[] not null default '{}',
  add column excluded_product_ids uuid[] not null default '{}';

alter table public.coupons
  add constraint coupons_scope_type_check
  check (scope_type in ('all', 'category', 'product'));

alter table public.coupons
  add constraint coupons_scope_selection_check
  check (
    (scope_type <> 'category' or cardinality(scope_category_keys) > 0)
    and (scope_type <> 'product' or cardinality(scope_product_ids) > 0)
  );

comment on column public.coupons.scope_type is '적용 범위. all = 모든 상품, category = 특정 카테고리, product = 특정 상품.';
comment on column public.coupons.scope_category_keys is '특정 카테고리 쿠폰이 고른 상품 카테고리 키(products.service_key).';
comment on column public.coupons.scope_product_ids is '특정 상품 쿠폰이 고른 상품 id.';
comment on column public.coupons.excluded_product_ids is '적용 제외 상품 id. 비어 있으면 지정 안 함.';

alter table public.coupon_redemptions
  add column order_item_ids bigint[];

comment on column public.coupon_redemptions.order_item_ids is '범위나 적용 제외가 있는 쿠폰이 승인 때 걸린 주문 줄. NULL = 모든 줄.';

-- 주문 하나에서 쿠폰을 쓸 수 있는 줄과 그 판매가 합. 주문이 없으면 합이 0이다. 판정 함수(SECURITY DEFINER)가 안에서만 부른다.
create function public.fn_coupon_order_scope(p_coupon_id uuid, p_order_id text)
  returns table (restricted boolean, order_item_ids bigint[], amount integer)
  language sql
  stable
  set search_path = public, pg_temp
  as $$
  select
    c.scope_type <> 'all' or cardinality(c.excluded_product_ids) > 0,
    coalesce(array_agg(l.id order by l.id) filter (where l.id is not null), '{}'),
    coalesce(sum(l.line_amount), 0)::integer
  from public.coupons c
  left join lateral (
    select oi.id, oi.price::bigint * coalesce(oi.quantity, 1) as line_amount
      from public.order_items oi
      join lateral (
        select p.id, p.service_key,
               exists (select 1 from public.bundle_items b where b.product_id = p.id) as is_package
          from public.products p
         where p.id = oi.product_id
            or (oi.product_id is null and p.slug = oi.product_slug)
         limit 1
      ) as pr on true
     where oi.order_id = p_order_id
       and not (pr.id = any (c.excluded_product_ids))
       and case c.scope_type
             when 'all' then true
             when 'category' then not pr.is_package and pr.service_key = any (c.scope_category_keys)
             else pr.id = any (c.scope_product_ids)
           end
  ) as l on true
  where c.id = p_coupon_id
  group by c.id;
$$;

CREATE OR REPLACE FUNCTION "public"."fn_usable_coupons"("p_subtotal" integer DEFAULT 0, "p_student_profile_id" "uuid" DEFAULT NULL::"uuid", "p_order_id" "text" DEFAULT NULL::"text") RETURNS TABLE("id" "uuid", "title" "text", "discount_amount" integer, "min_amount" integer, "valid_until" "date", "is_active" boolean, "eligible" boolean, "reason" "text", "owner_profile_id" "uuid", "owner_is_student" boolean)
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_caller  uuid := auth.uid();
  v_student uuid;
  v_parent  uuid;
  v_today   date;
  v_tz      text;
  v_org_excluded boolean;
begin
  if p_student_profile_id is null then
    v_student := v_caller;
  else
    if v_caller is distinct from p_student_profile_id
       and not public.fn_is_linked_pair(v_caller, p_student_profile_id) then
      raise exception 'not_authorized_for_student' using errcode = 'WC030';
    end if;
    v_student := p_student_profile_id;
  end if;

  select l.parent_id into v_parent
    from public.parent_child_links l
   where l.student_id = v_student and l.status = 'approved'
   limit 1;

  -- 쌍이 없으면(학부모 미연결, 또는 v_student 자체가 NULL 인 비로그인) 후보
  -- 없음, 결제 자체가 불가능하므로 쿠폰도 없다.
  if v_student is null or v_parent is null then
    return;
  end if;

  -- 신규(2026-09-01), 주문에 org 한정 상품(busan-9900 등)이 있으면 이
  -- 주문 전체에서 쿠폰을 배제한다. p_order_id 가 NULL 이면(호출부가 아직
  -- 넘기지 않는 기존 경로) 이 축은 평가하지 않는다, 하위호환.
  v_org_excluded := p_order_id is not null and exists (
    select 1
      from public.order_items oi
      join public.products p on p.id = oi.product_id
     where oi.order_id = p_order_id
       and p.tenant_id is not null
  );

  -- 쿠폰 사용자(학생)의 시간대로 "오늘"을 센다. 프로필이 없으면 시간대를 채우지 않고 예외로 막는다.
  select p.time_zone into v_tz from public.profiles p where p.id = v_student;
  if not found then
    raise exception 'profile_not_found' using errcode = 'P0002';
  end if;
  v_today := public.fn_local_date(now(), v_tz);

  return query
  select
    c.id,
    c.title,
    disc.amount as discount_amount,
    c.min_amount,
    eff.until_date as valid_until,
    c.is_active,
    (
      not v_org_excluded
      and c.is_active
      and (eff.until_date is null or eff.until_date >= v_today)
      and coalesce(p_subtotal, 0) >= c.min_amount
      and (not scope.restricted or (scope.amount > 0 and disc.amount < scope.amount))
      and (c.max_uses_per_user is null or v_student is not null)
      and not chk.is_sold_out
      and (c.grant_type <> 'granted' or own.owner_id is not null)
      and org.matches
    ) as eligible,
    case
      when v_org_excluded then 'org_product_excluded'
      when not c.is_active then 'inactive'
      when eff.until_date is not null and eff.until_date < v_today then 'expired'
      when coalesce(p_subtotal, 0) < c.min_amount then 'below_min_amount'
      when scope.restricted and scope.amount = 0 then 'not_applicable'
      when scope.restricted and disc.amount >= scope.amount then 'exceeds_applicable'
      when not org.matches then 'org_mismatch'
      when c.max_uses_per_user is not null and v_student is null then 'login_required'
      when c.grant_type = 'granted' and not own.is_granted_overall then 'not_granted'
      when chk.is_sold_out then 'sold_out'
      when c.grant_type = 'granted' and own.owner_id is null then 'already_used'
      else null
    end as reason,
    own.owner_id as owner_profile_id,
    (own.owner_id is not null and own.owner_id = v_student) as owner_is_student
  from public.coupons c
  -- 할인액은 이 주문 금액(p_subtotal)에 맞춰 fn_coupon_discount 가 구한다. 승인(fn_respond_enrollment)도 같은 함수를 쓴다.
  cross join lateral public.fn_coupon_order_scope(c.id, p_order_id) as scope
  cross join lateral (
    select public.fn_coupon_discount(
      c.discount_type, c.discount_amount, c.discount_rate, c.max_discount_amount,
      case when scope.restricted then scope.amount else coalesce(p_subtotal, 0) end) as amount
  ) as disc
  -- LATERAL 로 학생, 학부모 판정을 행당 한 번씩만 계산한다(sql/55 3)절과
  -- 같은 원칙, eligible/reason/owner 세 컬럼에서 재사용).
  cross join lateral (
    select
      public.fn_coupon_is_granted(c.id, v_student) as is_granted_student,
      public.fn_coupon_is_granted(c.id, v_parent)  as is_granted_parent,
      public.fn_coupon_is_redeemed(c.id, v_student, now()) as is_redeemed_student,
      public.fn_coupon_is_redeemed(c.id, v_parent, now())  as is_redeemed_parent,
      public.fn_coupon_global_redeemed(c.id, now()) as is_sold_out,
      public.fn_coupon_grant_valid_until(c.id, v_student) as grant_until_student,
      public.fn_coupon_grant_valid_until(c.id, v_parent)  as grant_until_parent
  ) as chk
  cross join lateral (
    select
      (chk.is_granted_student or chk.is_granted_parent) as is_granted_overall,
      -- 5-d절과 동일 규칙, 학생 소유, 미소진 우선, 아니면 학부모, 둘 다
      -- 아니면 NULL(granted 인데 소유자가 없거나 이미 다 소진). auto 는
      -- 항상 NULL.
      case
        when c.grant_type <> 'granted' then null
        when chk.is_granted_student and not chk.is_redeemed_student then v_student
        when chk.is_granted_parent and not chk.is_redeemed_parent then v_parent
        else null
      end as owner_id
  ) as own
  cross join lateral (
    select
      -- 쿠폰 기한과 발급분 기한 중 이른 날. greatest 로 쌍의 두 발급분 중
      -- 늦은 쪽을 고르는 이유는 "이 쌍이 이 쿠폰을 쓸 수 있는 마지막 날"이
      -- 표시 의미이기 때문이다(둘 중 하나만 살아 있어도 결제가 된다).
      least(
        c.valid_until,
        greatest(chk.grant_until_student, chk.grant_until_parent)
      ) as until_date
  ) as eff
  cross join lateral (
    select public.fn_tenant_matches(c.tenant_id, v_student, v_parent) as matches
  ) as org
  where c.is_active = true
    and (c.valid_from is null or c.valid_from <= v_today)
  order by disc.amount desc, c.slug;
end;
$$;

CREATE OR REPLACE FUNCTION "public"."fn_coupon_by_code"("p_code" "text", "p_subtotal" integer DEFAULT 0, "p_student_profile_id" "uuid" DEFAULT NULL::"uuid", "p_order_id" "text" DEFAULT NULL::"text") RETURNS TABLE("id" "uuid", "title" "text", "discount_amount" integer, "min_amount" integer, "valid_until" "date", "is_active" boolean, "eligible" boolean, "reason" "text", "owner_profile_id" "uuid", "owner_is_student" boolean)
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_caller  uuid := auth.uid();
  v_student uuid;
  v_parent  uuid;
  v_today   date;
  v_tz      text;
  v_code    text := lower(trim(coalesce(p_code, '')));
  v_org_excluded boolean;
begin
  if p_student_profile_id is null then
    v_student := v_caller;
  else
    if v_caller is distinct from p_student_profile_id
       and not public.fn_is_linked_pair(v_caller, p_student_profile_id) then
      raise exception 'not_authorized_for_student' using errcode = 'WC030';
    end if;
    v_student := p_student_profile_id;
  end if;

  if v_code = '' then
    return;
  end if;

  select l.parent_id into v_parent
    from public.parent_child_links l
   where l.student_id = v_student and l.status = 'approved'
   limit 1;

  if v_student is null or v_parent is null then
    return;
  end if;

  v_org_excluded := p_order_id is not null and exists (
    select 1
      from public.order_items oi
      join public.products p on p.id = oi.product_id
     where oi.order_id = p_order_id
       and p.tenant_id is not null
  );

  -- 쿠폰 사용자(학생)의 시간대로 "오늘"을 센다. 프로필이 없으면 시간대를 채우지 않고 예외로 막는다.
  select p.time_zone into v_tz from public.profiles p where p.id = v_student;
  if not found then
    raise exception 'profile_not_found' using errcode = 'P0002';
  end if;
  v_today := public.fn_local_date(now(), v_tz);

  return query
  select
    c.id,
    c.title,
    disc.amount as discount_amount,
    c.min_amount,
    eff.until_date as valid_until,
    c.is_active,
    (
      not v_org_excluded
      and c.is_active
      and (eff.until_date is null or eff.until_date >= v_today)
      and coalesce(p_subtotal, 0) >= c.min_amount
      and (not scope.restricted or (scope.amount > 0 and disc.amount < scope.amount))
      and (c.max_uses_per_user is null or v_student is not null)
      and not chk.is_sold_out
      and (c.grant_type <> 'granted' or own.owner_id is not null)
      and org.matches
    ) as eligible,
    case
      when v_org_excluded then 'org_product_excluded'
      when not c.is_active then 'inactive'
      when eff.until_date is not null and eff.until_date < v_today then 'expired'
      when coalesce(p_subtotal, 0) < c.min_amount then 'below_min_amount'
      when scope.restricted and scope.amount = 0 then 'not_applicable'
      when scope.restricted and disc.amount >= scope.amount then 'exceeds_applicable'
      when not org.matches then 'org_mismatch'
      when c.max_uses_per_user is not null and v_student is null then 'login_required'
      when c.grant_type = 'granted' and not own.is_granted_overall then 'not_granted'
      when chk.is_sold_out then 'sold_out'
      when c.grant_type = 'granted' and own.owner_id is null then 'already_used'
      else null
    end as reason,
    own.owner_id as owner_profile_id,
    (own.owner_id is not null and own.owner_id = v_student) as owner_is_student
  from public.coupons c
  -- 할인액은 이 주문 금액(p_subtotal)에 맞춰 fn_coupon_discount 가 구한다. 승인(fn_respond_enrollment)도 같은 함수를 쓴다.
  cross join lateral public.fn_coupon_order_scope(c.id, p_order_id) as scope
  cross join lateral (
    select public.fn_coupon_discount(
      c.discount_type, c.discount_amount, c.discount_rate, c.max_discount_amount,
      case when scope.restricted then scope.amount else coalesce(p_subtotal, 0) end) as amount
  ) as disc
  cross join lateral (
    select
      public.fn_coupon_is_granted(c.id, v_student) as is_granted_student,
      public.fn_coupon_is_granted(c.id, v_parent)  as is_granted_parent,
      public.fn_coupon_is_redeemed(c.id, v_student, now()) as is_redeemed_student,
      public.fn_coupon_is_redeemed(c.id, v_parent, now())  as is_redeemed_parent,
      public.fn_coupon_global_redeemed(c.id, now()) as is_sold_out,
      public.fn_coupon_grant_valid_until(c.id, v_student) as grant_until_student,
      public.fn_coupon_grant_valid_until(c.id, v_parent)  as grant_until_parent
  ) as chk
  cross join lateral (
    select
      (chk.is_granted_student or chk.is_granted_parent) as is_granted_overall,
      case
        when c.grant_type <> 'granted' then null
        when chk.is_granted_student and not chk.is_redeemed_student then v_student
        when chk.is_granted_parent and not chk.is_redeemed_parent then v_parent
        else null
      end as owner_id
  ) as own
  cross join lateral (
    select
      least(
        c.valid_until,
        greatest(chk.grant_until_student, chk.grant_until_parent)
      ) as until_date
  ) as eff
  cross join lateral (
    select public.fn_tenant_matches(c.tenant_id, v_student, v_parent) as matches
  ) as org
  where c.code is not null
    and lower(c.code) = v_code
    and (c.valid_from is null or c.valid_from <= v_today)
  limit 1;
end;
$$;

CREATE OR REPLACE FUNCTION "public"."fn_respond_enrollment"("p_order_id" "text", "p_approve" boolean, "p_reject_reason" "text" DEFAULT NULL::"text", "p_coupon_ids" "uuid"[] DEFAULT NULL::"uuid"[]) RETURNS TABLE("order_id" "text", "status" "text", "approval_status" "text", "amount" integer, "discount_amount" integer, "applied_coupon_ids" "uuid"[], "skipped_coupon_ids" "uuid"[])
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_order              public.orders;
  v_now                timestamptz := now();
  v_coupon             record;
  v_coupon_discount    integer := 0;
  -- 후보 쿠폰 하나의 할인액(fn_coupon_discount).
  v_discount           integer;
  v_scope record;
  v_applied_ids        uuid[] := '{}';
  v_applied_discounts  integer[] := '{}';
  -- 그 쿠폰이 귀속될 소유자, granted 는 학생 또는 학부모, auto 는 항상
  -- NULL. v_cand_*/v_applied_* 는 항상 같은 인덱스로 append 된다(sql/68
  -- 5-d절과 동일 정합 원칙, sql/69 1-f절에서 이관).
  v_applied_owners     uuid[] := '{}';
  v_skipped_ids        uuid[] := '{}';
  v_cand_ids           uuid[] := '{}';
  v_cand_discounts     integer[] := '{}';
  v_cand_owners        uuid[] := '{}';
  v_owner              uuid;
  v_best_idx           integer;
  v_i                  integer;
  v_subtotal           integer;
  v_new_discount_total integer;
  v_new_amount         integer;
  -- 신규(sql/86), approved 건 반려 시 원복할 쿠폰 할인 합계. requested
  -- 건(쿠폰 확정 전)은 void 대상 coupon_redemptions 행이 0개라 이 값이
  -- 0으로 남아 자연히 no-op 이 된다, 별도 분기 불필요.
  v_reject_void_amount integer := 0;
  -- 신규(2026-09-01), 이 주문에 org 한정 상품(products.org_code not
  -- null)이 있으면 쿠폰 적용을 전부 배제한다. 조작된 p_coupon_ids 로
  -- 프론트(fn_usable_coupons 의 org_product_excluded)를 우회할 수 없게
  -- 여기서도 한 번 더 막는다.
  v_org_product_order  boolean := false;
  v_tz                 text;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'order_not_found' using errcode = 'WC021';
  end if;

  if v_order.parent_profile_id is distinct from auth.uid() then
    raise exception 'not_order_parent' using errcode = 'WC022';
  end if;

  -- 신규(sql/86), 승인 게이트와 반려 게이트를 분리한다. 승인은 지금까지
  -- 그대로 approval_status='requested' 인 건만 받는다(approved 건을 다시
  -- "승인"하는 건 의미가 없다). 반려는 requested 뿐 아니라 approved 인
  -- 건도 받는다, 학부모가 수락은 했지만 아직 결제하지 않은(status=
  -- pending) 건을 나중에 마음을 바꿔 반려할 수 있어야 한다는 요구사항
  -- (EnrollmentRequestModal 3버튼[닫기/반려/결제] 개편). rejected/
  -- superseded(sql/85) 등 이미 종결된 건은 두 경로 모두 여전히 WC023.
  if p_approve then
    if v_order.approval_status <> 'requested' then
      raise exception 'enrollment_not_pending' using errcode = 'WC023';
    end if;
  else
    if v_order.approval_status not in ('requested', 'approved') then
      raise exception 'enrollment_not_pending' using errcode = 'WC023';
    end if;
  end if;

  -- WC040(sql/71 원문 그대로), approval_status 게이트를 통과해도 이
  -- 함수를 거치지 않은 경로(웹훅 등)로 status 가 이미 종결됐으면 응답
  -- 대상이 아니다. 승인/반려 모두 여전히 status='pending' 인 요청에만
  -- 허용한다.
  if v_order.status <> 'pending' then
    raise exception 'order_not_pending' using errcode = 'WC040';
  end if;

  -- 학생이 결제를 시작한 주문은 반려할 수 없다(사용자 결정 2026-12-07). confirm-payment 가 토스를 부르기 전에
  -- fn_claim_order_payment 로 같은 주문 행을 잠그고 payment_started_at 을 남긴다. 이 함수는 위에서 같은 행을 잠갔으므로
  -- 둘은 직렬이다: 표시가 먼저면 여기서 막히고, 반려가 먼저면 그쪽 claim 이 not_approved 로 거절돼 토스를 부르지 않는다.
  -- 표시가 fn_order_payment_hold_interval 보다 오래됐으면 서버가 죽어 못 지운 것으로 보고 무시한다.
  if not p_approve
     and v_order.payment_started_at is not null
     and v_order.payment_started_at > v_now - public.fn_order_payment_hold_interval() then
    raise exception 'payment_in_progress' using errcode = 'WC060';
  end if;

  if p_approve then
    -- 요청 시점(fn_request_enrollment) 의 orders.amount 는 쿠폰 미적용
    -- subtotal 이다, 여기서 그 값을 subtotal 정본으로 쓴다(sql/69 1-f절
    -- 근거 그대로).
    v_subtotal := v_order.amount;

    v_org_product_order := exists (
      select 1
        from public.order_items oi
        join public.products p on p.id = oi.product_id
       where oi.order_id = p_order_id
         and p.tenant_id is not null
    );

    if p_coupon_ids is not null and array_length(p_coupon_ids, 1) > 0 then
      -- 1) 쿠폰 판정 (DB 쓰기는 아직 없음). 판정 축은 "쌍 OR"다, granted
      --    는 학생 소유, 미소진 우선, 아니면 학부모, 둘 다 아니면 제외.
      --    auto 는 소유 판정 없음(sql/69 1-f절과 동일).
      -- 쿠폰 만료 판정의 "오늘"은 학생(쿠폰 사용자)의 현지 날짜다. 프로필이 없으면
      -- 시간대를 채우지 않고 예외로 막는다.
      select p.time_zone into v_tz
        from public.profiles p
       where p.id = v_order.student_profile_id;
      if not found then
        raise exception 'profile_not_found' using errcode = 'P0002';
      end if;

      for v_coupon in
        select c.id, c.slug, c.discount_amount, c.min_amount, c.valid_until, c.valid_from, c.is_active,
               c.max_uses_per_user, c.max_redemptions, c.grant_type, c.tenant_id,
               c.discount_type, c.discount_rate, c.max_discount_amount
        from public.coupons c
        where c.id = any (p_coupon_ids)
        order by c.slug
      loop
        if v_coupon.max_redemptions is not null then
          perform pg_advisory_xact_lock(hashtextextended(v_coupon.id::text, 1));
        end if;

        -- (coupon_id, 프로필) 쌍 락, 순서는 역할이 아니라 프로필 id
        -- 문자열 비교로 고정한다(sql/69 1-f절과 동일).
        if v_coupon.grant_type = 'granted' then
          if v_order.student_profile_id::text < v_order.parent_profile_id::text then
            perform pg_advisory_xact_lock(
              hashtextextended(v_coupon.id::text, hashtextextended(v_order.student_profile_id::text, 2)));
            perform pg_advisory_xact_lock(
              hashtextextended(v_coupon.id::text, hashtextextended(v_order.parent_profile_id::text, 2)));
          else
            perform pg_advisory_xact_lock(
              hashtextextended(v_coupon.id::text, hashtextextended(v_order.parent_profile_id::text, 2)));
            perform pg_advisory_xact_lock(
              hashtextextended(v_coupon.id::text, hashtextextended(v_order.student_profile_id::text, 2)));
          end if;
        end if;

        -- ② 30분 소프트 홀드 lazy 정리(sql/69 1-d/1-f절과 동일 축, 전역,
        -- voided_at 단일 판정, 자기 주문(p_order_id) 제외) + sql/71, 
        -- void 되는 redemption 만큼 그 pending 주문의 discount_amount/
        -- amount 를 원복한다. sql/69 는 coupon_redemptions 만 정리하고 그
        -- redemption 이 반영했던 금액을 주문에 되돌리지 않아, 그 주문의
        -- amount/discount_amount 가 "이미 void 된 쿠폰 할인"을 계속 반영한
        -- 채로 남아 있었다(orders_amount_balance_check 등식 자체는 깨지지
        -- 않지만 표시 금액이 사실과 어긋난다). 한 주문에 여러 redemption
        -- 이 걸리면 합산해서 한 번에 되돌린다. o.status='pending' 인
        -- 주문만 대상이다(자기 자신 p_order_id 제외는 그대로 유지), 
        -- 이미 종결(canceled/failed)된 주문은 sql/69 1-e절 트리거가 void
        -- 를 맡고, 그 트리거는 처음부터 금액을 건드리지 않는다(주문이
        -- 이미 종결이라 discount_amount 표시가 후속 흐름에 영향을 주지
        -- 않는다는 sql/69 의 기존 결정을 그대로 따른다).
        with voided as (
          update public.coupon_redemptions cr
             set voided_at   = v_now,
                 void_reason = 'pending_hold_expired'
            from public.orders o
           where cr.order_id = o.id
             and cr.coupon_id = v_coupon.id
             and cr.order_id <> p_order_id
             and cr.voided_at is null
             and o.status = 'pending'
             and cr.created_at < v_now - (public.fn_coupon_pending_hold_minutes() || ' minutes')::interval
          returning cr.order_id, cr.discount_amount
        ),
        refund_totals as (
          select v.order_id, sum(v.discount_amount)::integer as refund_amount
            from voided v
           group by v.order_id
        )
        update public.orders o
           set discount_amount = o.discount_amount - rt.refund_amount,
               amount           = o.amount + rt.refund_amount
          from refund_totals rt
         where o.id = rt.order_id;

        if not v_coupon.is_active then
          continue;
        end if;
        if v_coupon.valid_until is not null
           and v_coupon.valid_until < public.fn_local_date(v_now, v_tz) then
          continue;
        end if;
        -- 사용 시작일 전 쿠폰은 만료 쿠폰처럼 후보에서 뺀다(시작일 그날 처음부터 쓸 수 있다).
        if v_coupon.valid_from is not null
           and v_coupon.valid_from > public.fn_local_date(v_now, v_tz) then
          continue;
        end if;
        if v_subtotal < v_coupon.min_amount then
          continue;
        end if;
        -- 신규(20260831020402), 단체 쿠폰. 학생, 학부모 둘 다 소속이
        -- 다르거나 없으면 이 쿠폰은 후보에서 제외한다. 프론트가 이미
        -- fn_usable_coupons/fn_coupon_by_code 로 걸러 보여주지만, 여기서도
        -- 막아야 조작된 p_coupon_ids 로 org 제한을 우회할 수 없다.
        if not public.fn_tenant_matches(
             v_coupon.tenant_id, v_order.student_profile_id, v_order.parent_profile_id) then
          continue;
        end if;
        -- 신규(2026-09-01), 이 주문에 org 한정 상품이 섞여 있으면 쿠폰
        -- 축 자체(coupons.tenant_id)와 무관하게 전부 제외한다(위 v_org_
        -- product_order, 주문 단위로 한 번만 계산해 재사용).
        if v_org_product_order then
          continue;
        end if;

        if v_coupon.grant_type = 'granted' then
          if public.fn_coupon_is_granted(v_coupon.id, v_order.student_profile_id)
             and not public.fn_coupon_is_redeemed(v_coupon.id, v_order.student_profile_id, v_now) then
            v_owner := v_order.student_profile_id;
          elsif public.fn_coupon_is_granted(v_coupon.id, v_order.parent_profile_id)
                and not public.fn_coupon_is_redeemed(v_coupon.id, v_order.parent_profile_id, v_now) then
            v_owner := v_order.parent_profile_id;
          else
            continue;
          end if;
        else
          v_owner := null;
        end if;

        if public.fn_coupon_global_redeemed(v_coupon.id, v_now) then
          continue;
        end if;

        -- 할인액은 이 주문의 판매가 합계(상품 자체 할인 뒤, v_subtotal)로 구한다(사용자 결정 2026-12-07).
        -- 비율 할인이 원 미만 버림으로 0원이 되면 쓸 할인이 없어 적용하지 않는다(coupon_redemptions 는 0원을 받지 않는다).
        -- 적용 범위나 적용 제외 상품이 있는 쿠폰은 쓸 수 있는 상품 금액에만 건다. 쓸 상품이 없거나 할인이 그 금액에 닿으면 적용하지 않는다.
        select * into v_scope from public.fn_coupon_order_scope(v_coupon.id, p_order_id);
        if v_scope.restricted and v_scope.amount = 0 then
          continue;
        end if;
        v_discount := public.fn_coupon_discount(
          v_coupon.discount_type, v_coupon.discount_amount, v_coupon.discount_rate, v_coupon.max_discount_amount,
          case when v_scope.restricted then v_scope.amount else v_subtotal end);
        if v_discount <= 0 or (v_scope.restricted and v_discount >= v_scope.amount) then
          continue;
        end if;

        v_cand_ids       := array_append(v_cand_ids, v_coupon.id);
        v_cand_discounts := array_append(v_cand_discounts, v_discount);
        v_cand_owners    := array_append(v_cand_owners, v_owner);
      end loop;

      -- 2) 쿠폰은 다른 쿠폰과 함께 쓰지 못한다(CPN-02#6). 저장돼 있던 stackable 값과 상관없이 할인액이
      -- 가장 큰 한 장만 쓴다(같으면 slug 순 앞).
      v_best_idx := null;
      for v_i in 1 .. coalesce(array_length(v_cand_ids, 1), 0) loop
        if v_best_idx is null or v_cand_discounts[v_i] > v_cand_discounts[v_best_idx] then
          v_best_idx := v_i;
        end if;
      end loop;

      -- 3) 최종 적용. 할인이 주문 금액 이상이면 쓰지 않는다.
      if v_best_idx is not null and v_cand_discounts[v_best_idx] < v_subtotal then
        v_applied_ids       := array[v_cand_ids[v_best_idx]];
        v_applied_discounts := array[v_cand_discounts[v_best_idx]];
        v_applied_owners    := array[v_cand_owners[v_best_idx]];
        v_coupon_discount   := v_cand_discounts[v_best_idx];
      end if;

      -- skipped_coupon_ids: 요청(p_coupon_ids)에는 있었지만 최종 적용
      -- 목록(v_applied_ids)에 들지 못한 id 전부. 판정 루프의 continue
      -- 지점(비활성/기간만료/최소금액 미달/미보유/이미소진/전역 소진/
      -- org 쿠폰 불일치/org 상품 포함 주문)과 3) 단계의 탈락
      -- (한 장만 적용, 주문 금액 이상 할인)를 각각 따로 추적하는 대신
      -- "요청 - 적용" 차집합으로 한 번에 구한다, continue 사유가 늘어나도
      -- 이 계산은 그대로 맞고, 사유별 개별 append 를 빠뜨릴 위험이 없다
      -- (sql/71 원문 그대로).
      v_skipped_ids := coalesce(
        (select array_agg(x) from (
           select unnest(p_coupon_ids)
           except
           select unnest(v_applied_ids)
         ) as t(x)),
        '{}'::uuid[]
      );
    end if;

    -- 4) 확정 금액, 요청 시점 discount_amount(상품 단위 할인)에 쿠폰
    --    할인을 "더한다"(교체 아님), orders.discount_amount = 상품 할인 +
    --    쿠폰 할인의 합이라는 불변식(sql/55_coupon_policy.sql:182-193)을
    --    유지해야 orders_amount_balance_check 와 감사용 분해 쿼리가 계속
    --    맞는다(sql/69 1-f절과 동일).
    v_new_discount_total := v_order.discount_amount + v_coupon_discount;
    v_new_amount          := v_order.list_amount - v_new_discount_total;

    if v_new_amount <= 0 then
      raise exception 'invalid_amount' using errcode = 'WC001';
    end if;

    update public.orders
       set approval_status  = 'approved',
           responded_at     = now(),
           discount_amount  = v_new_discount_total,
           amount           = v_new_amount,
           coupon_id        = case when array_length(v_applied_ids, 1) > 0
                                then v_applied_ids[1] else null end
     where id = p_order_id
    returning * into v_order;

    -- 6-a) 소진 직전 재검증(WC031), advisory lock 을 우회한 경로가 이
    --    트랜잭션과 동시에 같은 (coupon, owner) 를 소진했다는 뜻이다.
    if array_length(v_applied_ids, 1) > 0 then
      for v_i in 1 .. array_length(v_applied_ids, 1) loop
        if v_applied_owners[v_i] is not null
           and public.fn_coupon_is_redeemed(v_applied_ids[v_i], v_applied_owners[v_i], v_now) then
          raise exception 'coupon_per_user_cap_exceeded'
            using errcode = 'WC031',
                  detail  = format('coupon_id=%s owner_profile_id=%s, advisory lock 우회 의심(귀속 직전 재검증 실패)',
                                    v_applied_ids[v_i], v_applied_owners[v_i]);
        end if;
      end loop;

      -- 6-b) 쿠폰 귀속(사용 이력).
      insert into public.coupon_redemptions (coupon_id, user_id, order_id, discount_amount, order_item_ids)
      select v_applied_ids[gs.i], v_applied_owners[gs.i], p_order_id, v_applied_discounts[gs.i],
             case when scope.restricted then scope.order_item_ids end
      from generate_subscripts(v_applied_ids, 1) as gs(i)
      cross join lateral public.fn_coupon_order_scope(v_applied_ids[gs.i], p_order_id) as scope;
    end if;
  else
    if coalesce(btrim(p_reject_reason), '') = '' then
      raise exception 'reject_reason_required' using errcode = 'WC025';
    end if;

    -- 신규(sql/86), approved 건은 승인 시점(위 p_approve=true 절)에 이미
    -- coupon_redemptions 행이 확정돼 있고 그 할인이 discount_amount/
    -- amount 에 반영돼 있을 수 있다. 반려로 종결시키는 이 건은 결제가
    -- 일어나지 않으므로 그 쿠폰을 "쓴 적 없는 것"으로 되돌려야 한다, 
    -- 살아있는(voided_at is null) redemption 을 전부 void 하고, void 한
    -- discount_amount 합만큼 아래 UPDATE 에서 orders.discount_amount 를
    -- 줄이고 amount 를 늘려 원복한다(위 30분 lazy 정리 절과 동일한 원복
    -- 등식). requested 건은 쿠폰이 확정되기 전이라 이 CTE 가 0행을
    -- 갱신하므로 v_reject_void_amount 가 0으로 남아 자연히 no-op 이다.
    -- ⚠ 이 함수는 RETURNS TABLE 의 out-param 으로 discount_amount/amount 라는
    --   PL/pgSQL 변수를 갖는다, 아래 SQL 에서 같은 이름을 무한정으로 쓰면
    --   42702(ambiguous column reference)가 난다. CTE 결과와 orders 갱신식
    --   양쪽 모두 반드시 별칭으로 한정한다(첫 적용에서 실제로 터진 버그).
    with voided as (
      update public.coupon_redemptions cr
         set voided_at   = v_now,
             void_reason = 'enrollment_rejected'
       where cr.order_id = p_order_id
         and cr.voided_at is null
      returning cr.discount_amount
    )
    select coalesce(sum(v.discount_amount), 0)
      into v_reject_void_amount
      from voided v;

    -- 제약 정합(코드로 검증 불가, 근거만 남긴다):
    --  ,  orders_reject_reason_pairing_check(sql/68 114-116행, (approval_
    --    status='rejected')=(reject_reason is not null)): 아래 UPDATE 가
    --    둘을 항상 함께 세팅, 좌변/우변 모두 true.
    --  ,  orders_responded_at_pairing_check(sql/68 118-120행, (approval_
    --    status='requested')=(responded_at is null)): 결과 approval_
    --    status='rejected' 이므로 좌변 false, responded_at=now() 로
    --    우변도 false.
    --  ,  orders_approval_before_payment_check(sql/69 3절 수정본,
    --    approval_status='approved' or status in (pending,canceled,
    --    failed)): 결과 approval_status='rejected'(approved 아님)이므로
    --    좌변 false, status='canceled' 는 허용 목록 안, 원래
    --    approval_status 가 requested 였든 approved 였든 이 UPDATE 직전
    --    status 는 위 WC040 게이트로 이미 'pending' 이 보장돼 있어 문제
    --    없다.
    --  ,  orders_discount_amount_check(sql/58, discount_amount>=0):
    --    v_reject_void_amount 는 쿠폰 할인분 합계일 뿐이고 discount_
    --    amount = 상품 할인 + 쿠폰 할인의 합(sql/55 182-193행 불변식,
    --    sql/71 268-272행 주석과 동일 근거)이라 쿠폰 할인분은 항상
    --    discount_amount 이하다, 뺀 결과가 음수가 될 수 없다.
    --  ,  orders_amount_balance_check(sql/58, amount=list_amount-
    --    discount_amount): discount_amount 를 v_reject_void_amount 만큼
    --    줄이고 amount 를 그만큼 늘리는 대칭 갱신이라 list_amount 가
    --    불변인 한 등식이 그대로 유지된다(위 30분 lazy 정리 절, sql/71
    --    152-190행과 동일한 원복 등식).
    update public.orders o
       set approval_status  = 'rejected',
           responded_at     = now(),
           reject_reason    = p_reject_reason,
           status           = 'canceled',
           discount_amount  = o.discount_amount - v_reject_void_amount,
           amount           = o.amount + v_reject_void_amount,
           coupon_id        = null
     where o.id = p_order_id
    returning * into v_order;
  end if;

  return query
    select v_order.id, v_order.status, v_order.approval_status,
           v_order.amount, v_order.discount_amount,
           v_applied_ids, v_skipped_ids;
end;
$$;

create or replace function public.fn_order_paid_split(p_order_id text)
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
  ), applied as (
    -- 범위가 있는 쿠폰은 승인 때 남긴 주문 줄에만 나눈다. 사용 이력을 뒤에 무효로 해도 판 때의 배분은 바뀌지 않는다.
    select (
      select cr.order_item_ids
        from public.coupon_redemptions cr
       where cr.order_id = p_order_id and cr.order_item_ids is not null
       order by cr.id desc
       limit 1) as ids
  ), weighted as (
    select ll.id, ll.line_paid,
           case when a.ids is null or ll.id = any (a.ids) then ll.list_weight else 0 end as list_weight
      from line_list ll cross join applied a
  ), coupon as (
    select greatest(sum(ll.line_paid) - o.amount, 0)::bigint as discount
      from line_list ll
      join public.orders o on o.id = p_order_id
     group by o.amount
  ), net as (
    select ll.id,
           ll.line_paid - coalesce(div(c.discount * ll.list_weight, nullif(sum(ll.list_weight) over (), 0)), 0)::bigint as pool
      from weighted ll cross join coupon c
  ), share as (
    select part.id, part.program_key, net.pool,
           case when part.in_package then part.list_weight else 1 end as weight,
           case when part.in_package then sum(part.list_weight) over (partition by part.id) else 1 end::bigint as total
      from part join net on net.id = part.id
  )
  select s.id, s.program_key, coalesce(div(s.pool * s.weight + s.total - 1, nullif(s.total, 0)), 0)::int
    from share s
$$;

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
            ("oi"."price" * COALESCE("oi"."quantity", 1)) AS "price_amount",
            -- 쿠폰을 나누는 개별 정가. 패키지 줄은 구성 개별 정가의 합이다(fn_order_paid_split 과 같은 식).
            CASE WHEN (("ap"."ids" IS NULL) OR ("oi"."id" = ANY ("ap"."ids"))) THEN (COALESCE(( SELECT "sum"(COALESCE(("c"."value" ->> 'list_price')::bigint, ("oi"."list_price")::bigint))
                   FROM "jsonb_array_elements"(
                          CASE
                              WHEN ("jsonb_typeof"("t"."components") = 'array'::"text") THEN "t"."components"
                              ELSE '[]'::"jsonb"
                          END) "c"("value")), ("oi"."list_price")::bigint, (0)::bigint) * COALESCE("oi"."quantity", 1)) ELSE (0)::bigint END AS "list_weight",
            "o"."amount" AS "order_amount",
            "o"."paid_at",
            "o"."status" AS "order_status",
            "o"."method",
            "o"."raw",
            min("oi"."id") OVER (PARTITION BY "oi"."order_id") AS "first_order_item_id"
           FROM ((("public"."order_items" "oi"
             JOIN "public"."orders" "o" ON (("o"."id" = "oi"."order_id")))
             LEFT JOIN LATERAL ( SELECT (COALESCE("oi"."entitlement_snapshot", "public"."fn_product_entitlement_terms"("p"."id")) -> 'components'::"text") AS "components"
                   FROM (( SELECT 1) "one"
                     LEFT JOIN "public"."products" "p" ON ((("p"."id" = "oi"."product_id") OR (("oi"."product_id" IS NULL) AND ("p"."slug" = "oi"."product_slug")))))
                 LIMIT 1) "t" ON (true))
             -- 범위가 있는 쿠폰은 승인 때 남긴 주문 줄에만 나눈다(fn_order_paid_split 과 같은 식).
             LEFT JOIN LATERAL ( SELECT "cr"."order_item_ids" AS "ids"
                   FROM "public"."coupon_redemptions" "cr"
                  WHERE (("cr"."order_id" = "oi"."order_id") AND ("cr"."order_item_ids" IS NOT NULL))
                  ORDER BY "cr"."id" DESC
                 LIMIT 1) "ap" ON (true))
          WHERE (NOT "public"."fn_test_payment_held"("o"."is_test_payment"))
        ), "order_totals" AS (
         SELECT "b".*,
            GREATEST(("sum"("b"."price_amount") OVER (PARTITION BY "b"."order_id") - "b"."order_amount"), (0)::bigint) AS "coupon_discount",
            "sum"("b"."list_weight") OVER (PARTITION BY "b"."order_id") AS "order_weight_total"
           FROM "item_base" "b"
        ), "item_amounts" AS (
         SELECT "t".order_item_id, "t".order_id, "t".service_key, "t".item_name, "t".quantity,
            COALESCE("adj"."after_list", "t"."list_amount") AS "list_amount",
            "t".payer_profile_id, "t".student_profile_id, "t".price_amount, "t".list_weight, "t".order_amount,
            "t".paid_at, "t".order_status, "t".method, "t".raw, "t".first_order_item_id,
            "t".coupon_discount, "t".order_weight_total,
            -- 매출조정이 있으면 조정한 할인금액이 우선한다. 없으면 상품 자체 할인은 그 줄에 두고, 쿠폰 할인만 개별 정가 비율로 나눠 원 미만을 버린다.
            COALESCE(("adj"."after_discount")::numeric,
                (("t"."list_amount" - "t"."price_amount")::numeric + COALESCE("div"(("t"."coupon_discount")::numeric * ("t"."list_weight")::numeric, NULLIF("t"."order_weight_total", (0)::numeric)), (0)::numeric))) AS "discount_amount"
           FROM "order_totals" "t"
             LEFT JOIN LATERAL ( SELECT "sa"."after_list",
                    "sa"."after_discount"
                   FROM "public"."sale_adjustments" "sa"
                  WHERE ("sa"."order_item_id" = "t"."order_item_id")
                  ORDER BY "sa"."id" DESC
                 LIMIT 1) "adj" ON (true)
        ), "order_words" AS MATERIALIZED (
         SELECT "d"."order_id",
            CASE
                WHEN (EXISTS ( SELECT 1
                   FROM "public"."sale_cancellations" "sc"
                  WHERE ("sc"."order_id" = "d"."order_id"))) THEN '매출취소'::"text"
                ELSE "s"."status_word"
            END AS "status_word",
            (("s"."partial") AND (NOT (EXISTS ( SELECT 1
                   FROM "public"."sale_cancellations" "sc"
                  WHERE ("sc"."order_id" = "d"."order_id"))))) AS "partial"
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
    "pr"."window_key" AS "processing_manual_refund_window_key",
    "payer"."phone" AS "payer_phone"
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
