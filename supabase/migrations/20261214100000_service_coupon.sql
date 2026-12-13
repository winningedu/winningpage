-- 서비스 제공 쿠폰(CPN-02#4, CPN-03#4, CPN-05#2.5, CPN-05#3.2).
-- 결제 없이 서비스 이용권을 주는 혜택이다. 결제 경로에는 나오지 않고 마이페이지에서 받거나 코드를 넣어 받는다.

alter table public.coupons add column benefit_type text not null default 'discount';
alter table public.coupons add column service_program_key text;
alter table public.coupons add column service_sessions integer;
alter table public.coupons add column service_months integer;

alter table public.coupons drop constraint coupons_discount_size_check;
alter table public.coupons add constraint coupons_discount_size_check check (
  benefit_type = 'service'
  or (discount_type = 'amount' and discount_amount is not null and discount_rate is null and max_discount_amount is null)
  or (discount_type = 'rate' and discount_amount is null and discount_rate is not null
      and discount_rate between 1 and 99 and (max_discount_amount is null or max_discount_amount >= 1))
);

-- 서비스 6개는 api/_lib/service-credit/programs.ts 와 같다. 목표관리(target)는 기간으로만 준다.
-- 기관 공용 코드(code_shape 'org')를 서비스 제공으로 만들지는 정해지지 않아 막는다.
alter table public.coupons add constraint coupons_benefit_check check (
  (benefit_type = 'discount'
    and service_program_key is null and service_sessions is null and service_months is null)
  or (benefit_type = 'service'
    and discount_type = 'amount' and discount_amount is null and discount_rate is null and max_discount_amount is null
    and min_amount = 0 and not stackable and scope_type = 'all'
    and coalesce(cardinality(scope_category_keys), 0) = 0
    and coalesce(cardinality(scope_product_ids), 0) = 0
    and coalesce(cardinality(excluded_product_ids), 0) = 0
    and (code_shape is null or code_shape = 'random')
    and service_program_key is not null
    and service_program_key in ('diagnose', 'target', 'growth', 'suhaeng', 'inquiry', 'selfeval')
    and (service_months is null or service_months >= 1)
    and case when service_program_key = 'target'
      then service_sessions is null and service_months is not null
      else service_sessions is not null and service_sessions >= 1
    end)
);

-- 받은 기록. 서비스 제공 줄은 주문 없이 할인 금액 0으로 남긴다.
alter table public.coupon_redemptions alter column order_id drop not null;
alter table public.coupon_redemptions drop constraint coupon_redemptions_discount_amount_check;
alter table public.coupon_redemptions add constraint coupon_redemptions_discount_amount_check check (
  (order_id is not null and discount_amount > 0) or (order_id is null and discount_amount = 0)
);
alter table public.coupon_redemptions add column student_id uuid references public.profiles (id) on delete set null;
alter table public.coupon_redemptions add column grant_id uuid references public.program_access_grants (id) on delete set null;

create unique index coupon_redemptions_student_uidx on public.coupon_redemptions (coupon_id, student_id)
  where student_id is not null and voided_at is null;
create index coupon_redemptions_grant_idx on public.coupon_redemptions (grant_id) where grant_id is not null;

-- 계정 기준 1회는 주문 줄에만 건다. 학부모가 자녀마다 받을 수 있어야 한다(CPN-02#4).
drop index public.coupon_redemptions_single_use_uidx;
create unique index coupon_redemptions_single_use_uidx on public.coupon_redemptions (coupon_id, user_id)
  where user_id is not null and voided_at is null and order_id is not null;

CREATE OR REPLACE FUNCTION public.fn_usable_coupons(p_subtotal integer DEFAULT 0, p_student_profile_id uuid DEFAULT NULL::uuid, p_order_id text DEFAULT NULL::text)
 RETURNS TABLE(id uuid, title text, discount_amount integer, min_amount integer, valid_until date, is_active boolean, eligible boolean, reason text, owner_profile_id uuid, owner_is_student boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
      and coalesce(p_subtotal, 0) - disc.amount >= public.fn_coupon_min_paid_amount()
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
      when coalesce(p_subtotal, 0) - disc.amount < public.fn_coupon_min_paid_amount() then 'below_min_paid_amount'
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
    and c.benefit_type = 'discount'
    and c.code_shape is null
    and (c.valid_from is null or c.valid_from <= v_today)
  order by disc.amount desc, c.slug;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.fn_coupon_by_code(p_code text, p_subtotal integer DEFAULT 0, p_student_profile_id uuid DEFAULT NULL::uuid, p_order_id text DEFAULT NULL::text)
 RETURNS TABLE(id uuid, title text, discount_amount integer, min_amount integer, valid_until date, is_active boolean, eligible boolean, reason text, owner_profile_id uuid, owner_is_student boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
    coalesce(hit.code_id, c.id),
    c.title,
    coalesce(disc.amount, 0) as discount_amount,
    c.min_amount,
    eff.until_date as valid_until,
    c.is_active,
    (
      not v_org_excluded
      and c.benefit_type = 'discount'
      and c.is_active
      and (eff.until_date is null or eff.until_date >= v_today)
      and coalesce(p_subtotal, 0) >= c.min_amount
      and (not scope.restricted or (scope.amount > 0 and disc.amount < scope.amount))
      and coalesce(p_subtotal, 0) - disc.amount >= public.fn_coupon_min_paid_amount()
      and (c.max_uses_per_user is null or v_student is not null)
      and not chk.is_code_used
      and not chk.is_sold_out
      and not chk.is_org_limit_reached
      and (c.grant_type <> 'granted' or own.owner_id is not null)
      and org.matches
    ) as eligible,
    case
      when c.benefit_type = 'service' then 'service_code'
      when v_org_excluded then 'org_product_excluded'
      when not c.is_active then 'inactive'
      when eff.until_date is not null and eff.until_date < v_today then 'expired'
      when coalesce(p_subtotal, 0) < c.min_amount then 'below_min_amount'
      when scope.restricted and scope.amount = 0 then 'not_applicable'
      when scope.restricted and disc.amount >= scope.amount then 'exceeds_applicable'
      when coalesce(p_subtotal, 0) - disc.amount < public.fn_coupon_min_paid_amount() then 'below_min_paid_amount'
      when not org.matches then 'org_mismatch'
      when c.max_uses_per_user is not null and v_student is null then 'login_required'
      when c.grant_type = 'granted' and not own.is_granted_overall then 'not_granted'
      when chk.is_code_used then 'already_used'
      when chk.is_sold_out or chk.is_org_limit_reached then 'sold_out'
      when c.grant_type = 'granted' and own.owner_id is null then 'already_used'
      else null
    end as reason,
    own.owner_id as owner_profile_id,
    (own.owner_id is not null and own.owner_id = v_student) as owner_is_student
  -- 입력한 코드는 쿠폰의 코드(coupons.code)이거나 무작위 코드 하나(coupon_codes)다. 무작위 코드면 id 로 코드 행 id 를
  -- 돌려줘 승인(fn_respond_enrollment)이 어느 코드를 쓰는지 안다. 코드를 모르면 이 id 를 알 수 없다.
  from (
    select k.id as coupon_id, null::uuid as code_id, null::uuid as code_tenant_id, null::integer as code_limit from public.coupons k
     where k.code is not null and lower(k.code) = v_code
    union all
    select cc.coupon_id, cc.id, cc.tenant_id, cc.max_redemptions from public.coupon_codes cc where cc.code = upper(v_code)
  ) as hit
  join public.coupons c on c.id = hit.coupon_id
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
      exists (
        select 1 from public.coupon_redemptions r where r.code_id = hit.code_id and r.voided_at is null
      ) as is_code_used,
      -- 기관 공용 코드의 기관별 한도(CPN-05#5.5). 닿으면 그 코드만 못 쓴다.
      (hit.code_limit is not null and (
        select count(*) from public.coupon_redemptions r where r.org_code_id = hit.code_id and r.voided_at is null
      ) >= hit.code_limit) as is_org_limit_reached,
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
    select public.fn_tenant_matches(coalesce(hit.code_tenant_id, c.tenant_id), v_student, v_parent) as matches
  ) as org
  where (c.valid_from is null or c.valid_from <= v_today)
  limit 1;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.fn_respond_enrollment(p_order_id text, p_approve boolean, p_reject_reason text DEFAULT NULL::text, p_coupon_ids uuid[] DEFAULT NULL::uuid[])
 RETURNS TABLE(order_id text, status text, approval_status text, amount integer, discount_amount integer, applied_coupon_ids uuid[], skipped_coupon_ids uuid[])
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
  -- 무작위 코드 쿠폰이면 쓰는 코드 행 id, 아니면 NULL. 쿠폰 id 와 같은 인덱스다.
  v_applied_code_ids   uuid[] := '{}';
  v_cand_code_ids      uuid[] := '{}';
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
               c.discount_type, c.discount_rate, c.max_discount_amount, t.code_id, t.code_tenant_id, t.code_limit
        from (
          -- 무작위 코드 쿠폰은 코드 행 id 로만 고를 수 있다. 쿠폰 id 로는 적용하지 않는다.
          select u.id as coupon_id, null::uuid as code_id, null::uuid as code_tenant_id, null::integer as code_limit from public.coupons u
           where u.id = any (p_coupon_ids) and u.code_shape is null
          union all
          select cc.coupon_id, cc.id, cc.tenant_id, cc.max_redemptions from public.coupon_codes cc where cc.id = any (p_coupon_ids)
        ) as t
        join public.coupons c on c.id = t.coupon_id and c.benefit_type = 'discount'
        order by c.slug, t.code_id
      loop
        if v_coupon.max_redemptions is not null then
          perform pg_advisory_xact_lock(hashtextextended(v_coupon.id::text, 1));
        end if;
        -- 기관별 한도가 있는 코드는 코드 행도 잠가 두 주문이 한도를 넘기지 못하게 한다(쿠폰 락 다음, 한 순서로만).
        if v_coupon.code_limit is not null then
          perform pg_advisory_xact_lock(hashtextextended(v_coupon.code_id::text, 1));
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
             coalesce(v_coupon.code_tenant_id, v_coupon.tenant_id), v_order.student_profile_id, v_order.parent_profile_id) then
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
        -- 쿠폰을 쓴 뒤 결제 금액이 최소 결제 금액(fn_coupon_min_paid_amount)보다 적어지면 그 쿠폰은 쓰지 못한다(CPN-02#5.7).
        if v_discount <= 0
           or (v_scope.restricted and v_discount >= v_scope.amount)
           or v_subtotal - v_discount < public.fn_coupon_min_paid_amount() then
          continue;
        end if;

        -- 무작위 코드는 한 번만 쓴다. 위의 오래 잡힌 사용 정리 뒤에 본다.
        if v_coupon.code_id is not null and exists (
          select 1 from public.coupon_redemptions r
           where r.code_id = v_coupon.code_id and r.voided_at is null
        ) then
          continue;
        end if;

        -- 기관 공용 코드는 기관별 한도에 닿으면 그 코드만 후보에서 뺀다(CPN-05#5.5). 쿠폰 전체 한도는 위 fn_coupon_global_redeemed 가 본다.
        if v_coupon.code_limit is not null and (
          select count(*) from public.coupon_redemptions r
           where r.org_code_id = v_coupon.code_id and r.voided_at is null
        ) >= v_coupon.code_limit then
          continue;
        end if;

        v_cand_ids       := array_append(v_cand_ids, v_coupon.id);
        v_cand_code_ids  := array_append(v_cand_code_ids, v_coupon.code_id);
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
        v_applied_code_ids  := array[v_cand_code_ids[v_best_idx]];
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
           select coalesce(a.code_id, a.coupon_id)
             from unnest(v_applied_ids, v_applied_code_ids) as a(coupon_id, code_id)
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
      insert into public.coupon_redemptions (coupon_id, user_id, order_id, discount_amount, code_id, org_code_id, order_item_ids)
      select v_applied_ids[gs.i], v_applied_owners[gs.i], p_order_id, v_applied_discounts[gs.i],
             case when cc.tenant_id is null then cc.id end, case when cc.tenant_id is not null then cc.id end,
             case when scope.restricted then scope.order_item_ids end
      from generate_subscripts(v_applied_ids, 1) as gs(i)
      left join public.coupon_codes cc on cc.id = v_applied_code_ids[gs.i]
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
$function$
;

CREATE OR REPLACE FUNCTION public.fn_revalidate_order_coupons(p_order_id text)
 RETURNS TABLE(coupon_id uuid, ok boolean, reason text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_now timestamptz := now();
begin
  return query
  select
    cr.coupon_id,
    (chk.is_granted and not chk.is_redeemed and not chk.is_sold_out
     and chk.is_org_ok and not chk.is_org_product_excluded) as ok,
    case
      when not chk.is_granted then 'not_granted'
      when chk.is_redeemed then 'already_used'
      when chk.is_sold_out then 'sold_out'
      when not chk.is_org_ok then 'org_mismatch'
      when chk.is_org_product_excluded then 'org_product_excluded'
      else null
    end as reason
  from public.coupon_redemptions cr
  join public.orders o on o.id = cr.order_id
  join public.coupons c on c.id = cr.coupon_id
  cross join lateral (
    select
      (cr.user_id is null or public.fn_coupon_is_granted(cr.coupon_id, cr.user_id)) as is_granted,
      (cr.user_id is not null
        and public.fn_coupon_is_redeemed(cr.coupon_id, cr.user_id, v_now, p_order_id)) as is_redeemed,
      public.fn_coupon_global_redeemed(cr.coupon_id, v_now, p_order_id) as is_sold_out,
      public.fn_tenant_matches(c.tenant_id, o.student_profile_id, o.parent_profile_id) as is_org_ok,
      exists (
        select 1
          from public.order_items oi
          join public.products p on p.id = oi.product_id
         where oi.order_id = o.id
           and p.tenant_id is not null
      ) as is_org_product_excluded
  ) as chk
  where cr.order_id = p_order_id
    and cr.voided_at is null
    and c.benefit_type = 'discount';
end;
$function$
;

CREATE OR REPLACE FUNCTION public.fn_coupon_is_redeemed(p_coupon_id uuid, p_user_id uuid, p_at timestamp with time zone DEFAULT now(), p_exclude_order_id text DEFAULT NULL::text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select coalesce(
    (
      with c as (
        select max_uses_per_user
        from public.coupons
        where id = p_coupon_id
      ),
      used as (
        select count(*) as cnt
        from public.coupon_redemptions cr
        where cr.coupon_id = p_coupon_id
          and p_user_id is not null
          and cr.user_id = p_user_id
          and cr.voided_at is null
          and (p_exclude_order_id is null or cr.order_id is distinct from p_exclude_order_id)
      )
      select
        p_user_id is not null
        and c.max_uses_per_user is not null
        and used.cnt >= c.max_uses_per_user
      from c, used
    ),
    true
  );
$function$
;

CREATE OR REPLACE FUNCTION public.fn_coupon_global_redeemed(p_coupon_id uuid, p_at timestamp with time zone DEFAULT now(), p_exclude_order_id text DEFAULT NULL::text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select coalesce(
    (
      with c as (
        select max_redemptions
        from public.coupons
        where id = p_coupon_id
      ),
      used as (
        select count(*) as cnt
        from public.coupon_redemptions cr
        where cr.coupon_id = p_coupon_id
          and cr.voided_at is null
          and (p_exclude_order_id is null or cr.order_id is distinct from p_exclude_order_id)
      )
      select
        c.max_redemptions is not null
        and used.cnt >= c.max_redemptions
      from c, used
    ),
    true
  );
$function$
;

CREATE OR REPLACE FUNCTION public.fn_void_coupon_redemption(p_redemption_id bigint, p_reason text DEFAULT NULL::text)
 RETURNS coupon_redemptions
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_row public.coupon_redemptions;
  v_grant record;
begin
  if not public.is_admin() then
    raise exception 'not_authorized' using errcode = '42501';
  end if;

  update public.coupon_redemptions
     set voided_at   = now(),
         void_reason = p_reason
   where id = p_redemption_id
     and voided_at is null
  returning * into v_row;

  if v_row.id is null then
    raise exception 'redemption_not_found_or_already_voided' using errcode = 'WC002';
  end if;

  -- 서비스 제공 줄이면 만든 이용권을 같이 거둔다(CPN-02#4). 이미 쓴 횟수는 되돌리지 않는다.
  if v_row.grant_id is not null then
    perform pg_advisory_xact_lock(hashtextextended(g.profile_id::text, 101))
      from public.program_access_grants g
     where g.id = v_row.grant_id;
    update public.program_access_grants
       set revoked_at    = now(),
           revoke_reason = coalesce(nullif(btrim(p_reason), ''), 'coupon_redemption_voided'),
           updated_at    = now()
     where id = v_row.grant_id
       and revoked_at is null
    returning profile_id, program_key into v_grant;
    if found then
      perform public.fn_sync_program_access_cache(v_grant.profile_id, v_grant.program_key, 'cancelled');
    end if;
  end if;

  return v_row;
end;
$function$
;

-- 받기와 코드 입력. 쿠폰 잠금 하나로 수량과 중복을 확인하고 이용권과 받은 기록을 한 거래로 만든다.
-- 다시 부르면 already_claimed 를 돌려준다(학생 기준 유일 인덱스가 멱등 키다).
create function public.fn_claim_service_coupon(
  p_user_id uuid, p_student_id uuid, p_coupon_id uuid default null, p_code text default null
) returns jsonb
language plpgsql security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_member_type text;
  v_parent      uuid;
  v_coupon      public.coupons;
  v_code_id     uuid;
  v_code_tenant uuid;
  v_code        text := trim(coalesce(p_code, ''));
  v_tz          text;
  v_today       date;
  v_grant       uuid;
  v_constraint  text;
begin
  select member_type into v_member_type from public.profiles where id = p_user_id;
  if v_member_type = 'student' and p_user_id = p_student_id then
    select l.parent_id into v_parent from public.parent_child_links l
     where l.student_id = p_student_id and l.status = 'approved' limit 1;
  elsif v_member_type = 'parent' and exists (
    select 1 from public.parent_child_links l
     where l.parent_id = p_user_id and l.student_id = p_student_id and l.status = 'approved'
  ) then
    v_parent := p_user_id;
  else
    return jsonb_build_object('status', 'not_linked');
  end if;

  if p_coupon_id is not null then
    -- 받기는 지정, 자동발급 쿠폰만이다.
    select * into v_coupon from public.coupons
     where id = p_coupon_id and benefit_type = 'service' and grant_type = 'granted';
  elsif v_code <> '' then
    select c.* into v_coupon from public.coupons c
     where c.benefit_type = 'service' and c.grant_type = 'auto' and lower(c.code) = lower(v_code);
    if not found then
      select cc.id, cc.tenant_id into v_code_id, v_code_tenant
        from public.coupon_codes cc
        join public.coupons c on c.id = cc.coupon_id and c.benefit_type = 'service'
       where cc.code = upper(v_code);
      if found then
        select c.* into v_coupon from public.coupons c
          join public.coupon_codes cc on cc.coupon_id = c.id
         where cc.id = v_code_id;
      end if;
    end if;
  end if;
  if v_coupon.id is null then
    return jsonb_build_object('status', 'not_found');
  end if;

  -- 결제 경로와 같은 키다. 총 발행 수량이 없어도 늘 잡는다.
  perform pg_advisory_xact_lock(hashtextextended(v_coupon.id::text, 1));
  if v_code_id is not null then
    perform pg_advisory_xact_lock(hashtextextended(v_code_id::text, 1));
  end if;
  -- 잠금을 기다리는 동안 종료되거나 고쳐졌을 수 있어 다시 읽는다.
  select * into v_coupon from public.coupons where id = v_coupon.id;

  if exists (
    select 1 from public.coupon_redemptions r
     where r.coupon_id = v_coupon.id and r.student_id = p_student_id and r.voided_at is null
  ) then
    return jsonb_build_object('status', 'already_claimed');
  end if;

  select time_zone into v_tz from public.profiles where id = p_student_id;
  if v_tz is null or not public.fn_is_valid_time_zone(v_tz) then
    return jsonb_build_object('status', 'no_time_zone');
  end if;
  v_today := public.fn_local_date(now(), v_tz);

  if v_coupon.is_draft or not v_coupon.is_active or v_coupon.ended_at is not null
     or coalesce(v_coupon.valid_from > v_today, false)
     or coalesce(v_coupon.valid_until < v_today, false) then
    return jsonb_build_object('status', 'not_available');
  end if;
  if v_code_id is not null and exists (
    select 1 from public.coupon_redemptions r where r.code_id = v_code_id and r.voided_at is null
  ) then
    return jsonb_build_object('status', 'code_used');
  end if;
  if public.fn_coupon_global_redeemed(v_coupon.id, now()) then
    return jsonb_build_object('status', 'sold_out');
  end if;
  -- 받는 계정이나 학생 가운데 하나가 대상이면 된다.
  if not (public.fn_coupon_is_granted(v_coupon.id, p_user_id)
          or public.fn_coupon_is_granted(v_coupon.id, p_student_id))
     or not public.fn_tenant_matches(coalesce(v_code_tenant, v_coupon.tenant_id), p_student_id, v_parent)
     or not public.fn_coupon_org_matches(v_coupon.org_code, p_student_id, v_parent) then
    return jsonb_build_object('status', 'not_eligible');
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_student_id::text, 101));
  begin
    -- 기간 계산은 서비스이용횟수조정(api/_lib/service-credit/adjust.ts buildAdjustGrantRow)과 같다.
    insert into public.program_access_grants (
      profile_id, program_key, granted_by, granted_sessions, granted_months, paid_amount, starts_at, expires_at, memo
    ) values (
      p_student_id, v_coupon.service_program_key, 'promotion', v_coupon.service_sessions, v_coupon.service_months, 0,
      public.fn_day_start(v_today, v_tz),
      case when v_coupon.service_months is null then null
           else public.fn_add_months(now(), v_coupon.service_months, v_tz) end,
      v_coupon.id::text
    ) returning id into v_grant;

    insert into public.coupon_redemptions (coupon_id, user_id, discount_amount, code_id, student_id, grant_id)
    values (v_coupon.id, p_user_id, 0, v_code_id, p_student_id, v_grant);
  exception when unique_violation then
    get stacked diagnostics v_constraint = constraint_name;
    return jsonb_build_object('status',
      case when v_constraint = 'coupon_redemptions_code_uidx' then 'code_used' else 'already_claimed' end);
  end;

  perform public.fn_sync_program_access_cache(p_student_id, v_coupon.service_program_key, null);
  return jsonb_build_object('status', 'claimed');
end;
$$;

-- 마이페이지의 받을 수 있는 서비스 제공 쿠폰. 쿠폰과 학생(본인 또는 승인된 자녀)마다 한 줄이고, 자녀 없는 학부모는 학생 없는 한 줄이다.
-- 받지 않은 학생이 남은 쿠폰만 준다(CPN-02#4). p_time_zone 은 학생에게 시간대가 없을 때 화면을 보는 사람의 시간대다.
create function public.fn_service_coupon_list(p_user_id uuid, p_time_zone text)
returns table (
  coupon_id uuid, title text, service_program_key text, service_sessions integer, service_months integer,
  valid_until date, student_id uuid, student_name text, claimed boolean
)
language sql stable security definer
set search_path to 'public', 'pg_temp'
as $$
  with me as (
    select id, member_type from public.profiles where id = p_user_id and member_type in ('student', 'parent')
  ),
  students as (
    select s.id, s.name, s.time_zone
      from me
      join public.profiles s on me.member_type = 'student' and s.id = me.id
    union all
    select s.id, s.name, s.time_zone
      from me
      join public.parent_child_links l on me.member_type = 'parent' and l.parent_id = me.id and l.status = 'approved'
      join public.profiles s on s.id = l.student_id
  ),
  pairs as (
    select s.id, s.name, s.time_zone from students s
    union all
    select null::uuid, null::text, null::text from me
     where me.member_type = 'parent' and not exists (select 1 from students)
  ),
  rows as (
    select c.id as coupon_id, c.title, c.service_program_key, c.service_sessions, c.service_months, c.valid_until,
           c.created_at, p.id as student_id, p.name as student_name,
           exists (
             select 1 from public.coupon_redemptions r
              where r.coupon_id = c.id and r.student_id = p.id and r.voided_at is null
           ) as claimed
      from public.coupons c
     cross join pairs p
     cross join lateral (
       select public.fn_local_date(now(), coalesce(p.time_zone, p_time_zone)) as today
     ) d
     where c.benefit_type = 'service' and c.grant_type = 'granted'
       and c.is_active and not c.is_draft and c.ended_at is null
       and (c.valid_from is null or c.valid_from <= d.today)
       and (c.valid_until is null or c.valid_until >= d.today)
       and (public.fn_coupon_is_granted(c.id, p_user_id)
            or (p.id is not null and public.fn_coupon_is_granted(c.id, p.id)))
  )
  select r.coupon_id, r.title, r.service_program_key, r.service_sessions, r.service_months, r.valid_until,
         r.student_id, r.student_name, r.claimed
    from rows r
   where exists (select 1 from rows o where o.coupon_id = r.coupon_id and not o.claimed)
   order by r.created_at desc, r.coupon_id, r.student_name, r.student_id;
$$;

revoke all on function public.fn_claim_service_coupon(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.fn_claim_service_coupon(uuid, uuid, uuid, text) to service_role;
revoke all on function public.fn_service_coupon_list(uuid, text) from public, anon, authenticated;
grant execute on function public.fn_service_coupon_list(uuid, text) to service_role;
