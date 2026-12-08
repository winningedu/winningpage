-- 학생이 결제를 시작하면 학부모는 더는 반려할 수 없다(사용자 결정 2026-12-07). 토스 호출 전에 주문을 잡는다.
-- 흐름: confirm-payment 가 토스 승인 직전에 fn_claim_order_payment 로 주문 행을 잠그고 검사한 뒤 payment_started_at 을 남긴다.
--   fn_respond_enrollment 의 반려는 같은 행을 잠근 뒤 이 표시가 살아 있으면 WC060 으로 거절한다.
--   토스 승인이 실패하거나 시간 초과로 끝나면 confirm-payment 가 fn_release_order_payment 로 자기가 남긴 표시만 지운다.
--   승인에 성공하면 주문이 paid 가 되어 반려는 WC040 으로 이미 막히므로 표시는 결제를 시작한 시각의 기록으로 남긴다.
-- 모든 주문에 건다(학부모 결제도 같은 경쟁이 있고, 표시는 반려 게이트 말고는 아무것도 바꾸지 않아 해가 없다).

alter table public.orders
  add column payment_started_at timestamptz;

comment on column public.orders.payment_started_at is '학생 또는 학부모가 토스 승인을 시작한 시각(fn_claim_order_payment). fn_order_payment_hold_interval 보다 오래된 값은 무시된다. 토스 승인 실패 시 그 요청이 지운다.';

-- 표시가 살아 있다고 보는 시간. 서버가 claim 과 release 사이에 죽으면 표시가 남는데, 이 시간이 지나면 반려 게이트가 무시한다
-- (claim 은 표시를 보지 않고 덮어쓰므로 재결제를 막지 않는다).
-- 5분인 이유: /api/confirm-payment 는 /api/app 이 처리하고 vercel.json 과 api/app.ts 에 maxDuration 이 없어 Vercel 기본값 300초가 최대 실행 시간이다
-- (https://vercel.com/docs/fluid-compute). 살아 있는 요청은 300초를 넘을 수 없으므로 5분이 지난 표시는 항상 죽은 요청의 것이다.
-- 토스 승인 60초와 주문 조회 60초(api/_lib/tossFetch.ts)의 최악 합 120초보다 길어서 정상 요청의 표시를 일찍 풀지 않는다.
create or replace function public.fn_order_payment_hold_interval() returns interval
  language sql immutable
  as $$
  select interval '5 minutes';
$$;

comment on function public.fn_order_payment_hold_interval() is '결제 시작 표시(orders.payment_started_at)가 살아 있다고 보는 시간. /api/app 의 기본 최대 실행 시간 300초와 같다.';

-- 토스 승인 직전 호출(service_role). 주문 행을 잠그고 경쟁에 걸리는 검사를 다시 한 뒤 payment_started_at 을 남긴다.
-- 거절하면 ok=false 와 reason 을 돌려주고(confirm-payment 가 잠그기 전 검사와 같은 problem 으로 옮긴다) 표시를 남기지 않는다.
create or replace function public.fn_claim_order_payment(p_order_id text, p_payer uuid) returns jsonb
  language plpgsql security definer
  set search_path to 'public', 'pg_temp'
  as $$
declare
  v_order public.orders;
  v_now   timestamptz := now();
begin
  select * into v_order from public.orders where id = p_order_id for update;
  -- 읽은 뒤에 주문이 사라질 수 없으므로 없는 주문도 처리된 주문으로 본다.
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'already_processed');
  end if;

  if v_order.approval_status <> 'approved' then
    return jsonb_build_object(
      'ok', false, 'reason', 'not_approved',
      'order_status', v_order.status, 'approval_status', v_order.approval_status
    );
  end if;

  if v_order.status = 'refunded' then
    return jsonb_build_object('ok', false, 'reason', 'refunded', 'order_status', v_order.status);
  end if;

  -- failed 는 종결이 아니다(토스 일시 장애 뒤 재시도). 그 밖의 상태는 이미 처리된 주문이다.
  if v_order.status not in ('pending', 'failed') then
    return jsonb_build_object('ok', false, 'reason', 'already_processed', 'order_status', v_order.status);
  end if;

  -- 결제자는 orders.user_id 이고, 동의만 함 주문은 학생만, 그 밖의 주문은 학생이 아닌 사람만 결제한다.
  if v_order.user_id is distinct from p_payer
     or (v_order.approval_method = 'consent_only') <> (p_payer = v_order.student_profile_id) then
    return jsonb_build_object('ok', false, 'reason', 'payer_mismatch');
  end if;

  if v_order.approval_method = 'consent_only'
     and not coalesce(public.fn_is_linked_pair(v_order.student_profile_id, v_order.parent_profile_id), false) then
    return jsonb_build_object('ok', false, 'reason', 'parent_link_removed');
  end if;

  update public.orders
     set payment_started_at = v_now
   where id = p_order_id;

  return jsonb_build_object('ok', true, 'started_at', v_now);
end;
$$;

revoke all on function public.fn_claim_order_payment(text, uuid) from public, anon, authenticated;
grant execute on function public.fn_claim_order_payment(text, uuid) to service_role;

-- 토스 승인 실패 때 호출(service_role). claim 이 돌려준 시각과 같은 표시만 지운다.
-- 그 사이 같은 주문을 다시 결제해 표시가 새 시각으로 바뀌었으면 건드리지 않는다.
create or replace function public.fn_release_order_payment(p_order_id text, p_started_at timestamptz) returns void
  language sql security definer
  set search_path to 'public', 'pg_temp'
  as $$
  update public.orders
     set payment_started_at = null
   where id = p_order_id
     and payment_started_at = p_started_at;
$$;

revoke all on function public.fn_release_order_payment(text, timestamptz) from public, anon, authenticated;
grant execute on function public.fn_release_order_payment(text, timestamptz) to service_role;

-- 반려 게이트. 본문은 20261204094227_coupon_valid_from.sql 의 최신 정의 그대로이고 WC040 검사 바로 뒤에 결제 시작 표시 검사만 더했다.
CREATE OR REPLACE FUNCTION "public"."fn_respond_enrollment"("p_order_id" "text", "p_approve" boolean, "p_reject_reason" "text" DEFAULT NULL::"text", "p_coupon_ids" "uuid"[] DEFAULT NULL::"uuid"[]) RETURNS TABLE("order_id" "text", "status" "text", "approval_status" "text", "amount" integer, "discount_amount" integer, "applied_coupon_ids" "uuid"[], "skipped_coupon_ids" "uuid"[])
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_order              public.orders;
  v_now                timestamptz := now();
  v_coupon             record;
  v_coupon_discount    integer := 0;
  v_applied_ids        uuid[] := '{}';
  v_applied_discounts  integer[] := '{}';
  -- 그 쿠폰이 귀속될 소유자, granted 는 학생 또는 학부모, auto 는 항상
  -- NULL. v_cand_*/v_applied_* 는 항상 같은 인덱스로 append 된다(sql/68
  -- 5-d절과 동일 정합 원칙, sql/69 1-f절에서 이관).
  v_applied_owners     uuid[] := '{}';
  v_skipped_ids        uuid[] := '{}';
  v_cand_ids           uuid[] := '{}';
  v_cand_discounts     integer[] := '{}';
  v_cand_stackable     boolean[] := '{}';
  v_cand_owners        uuid[] := '{}';
  v_owner              uuid;
  v_best_nonstack_idx  integer;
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
               c.max_uses_per_user, c.max_redemptions, c.stackable, c.grant_type, c.tenant_id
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

        v_cand_ids       := array_append(v_cand_ids, v_coupon.id);
        v_cand_discounts := array_append(v_cand_discounts, v_coupon.discount_amount);
        v_cand_stackable := array_append(v_cand_stackable, v_coupon.stackable);
        v_cand_owners    := array_append(v_cand_owners, v_owner);
      end loop;

      -- 2) stacking 정산, sql/69 원문과 동일.
      v_best_nonstack_idx := null;
      for v_i in 1 .. coalesce(array_length(v_cand_ids, 1), 0) loop
        if not v_cand_stackable[v_i] then
          if v_best_nonstack_idx is null
             or v_cand_discounts[v_i] > v_cand_discounts[v_best_nonstack_idx] then
            v_best_nonstack_idx := v_i;
          end if;
        end if;
      end loop;

      -- 3) 최종 적용 목록 조립, sql/69 원문과 동일.
      for v_i in 1 .. coalesce(array_length(v_cand_ids, 1), 0) loop
        if v_cand_stackable[v_i] or v_i = v_best_nonstack_idx then
          if v_coupon_discount + v_cand_discounts[v_i] >= v_subtotal then
            continue;
          end if;
          v_applied_ids       := array_append(v_applied_ids, v_cand_ids[v_i]);
          v_applied_discounts := array_append(v_applied_discounts, v_cand_discounts[v_i]);
          v_applied_owners     := array_append(v_applied_owners, v_cand_owners[v_i]);
          v_coupon_discount    := v_coupon_discount + v_cand_discounts[v_i];
        end if;
      end loop;

      v_coupon_discount := least(v_coupon_discount, v_subtotal);

      -- skipped_coupon_ids: 요청(p_coupon_ids)에는 있었지만 최종 적용
      -- 목록(v_applied_ids)에 들지 못한 id 전부. 판정 루프의 continue
      -- 지점(비활성/기간만료/최소금액 미달/미보유/이미소진/전역 소진/
      -- org 쿠폰 불일치/org 상품 포함 주문)과 stacking 단계의 continue
      -- (non-stackable 탈락, 누적액 초과 충돌)를 각각 따로 추적하는 대신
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
      insert into public.coupon_redemptions (coupon_id, user_id, order_id, discount_amount)
      select v_applied_ids[gs.i], v_applied_owners[gs.i], p_order_id, v_applied_discounts[gs.i]
      from generate_subscripts(v_applied_ids, 1) as gs(i);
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
