-- 환불 산정을 약관 Ver11 로 맞춘다(REV-01-2#6). fn_refund_quote 의 최신 정의(20261211053656_split_refund_paid_share.sql)에서 바꾼다.
-- 1) 기간제의 경과일은 부여 시작이 아니라 이용 개시 시점(first_accessed_at, 별표 1)부터 센다. 7일 청약철회는 지금처럼 공급일부터다.
-- 2) p_grant_ids 로 패키지의 구성(부여)을 골라 환불한다. 인자가 늘어 옛 시그니처를 지우고 권한을 다시 준다.
-- 3) 수동처리 예약, 완료, 이용권 회수, 환불 창 맥락에 구성 선택을 더한다.

drop function if exists public.fn_refund_quote(text, bigint[], boolean, timestamptz);

CREATE OR REPLACE FUNCTION "public"."fn_refund_quote"("p_order_id" "text", "p_order_item_ids" bigint[] DEFAULT NULL::bigint[], "p_company_fault" boolean DEFAULT false, "p_at" timestamp with time zone DEFAULT "now"(), "p_grant_ids" uuid[] DEFAULT NULL::uuid[]) RETURNS TABLE("order_id" "text", "gross_amount" integer, "refund_amount" integer, "fee_amount" integer, "started" boolean, "needs_review" boolean, "policy_code" "text", "lines" "jsonb", "scope" "text", "terms_version" "text", "within_withdrawal" boolean, "company_fault" boolean, "bundle_return_amount" integer, "coupon_restore" boolean)
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_order        public.orders;
  v_caller       uuid := auth.uid();
  v_items        bigint[];
  v_grants       uuid[];       -- 환불할 구성(부여). 없으면 대상 항목의 모든 구성
  v_scope        text;
  v_sum_list     bigint := 0;   -- 정가 합계액(주문의 모든 order_items, 회수 라인 포함)
  v_grant_count  integer := 0;  -- 대상 라인 수
  v_live_count   integer := 0;  -- 주문 전체의 살아있는 라인 수
  v_line_list    integer;       -- 개별 정가
  v_line_paid    integer;       -- 안분결제액 P_i
  v_step2        integer;       -- 제33조의1 적용 결과(공제 전)
  v_line_refund  integer;
  v_used         integer;
  v_ratio        numeric;
  v_months       integer;
  v_k            integer;       -- 완료 개월 수
  v_c            numeric;       -- 해당 월 계단 차감률(0 / 1/3 / 1/2 / 1)
  v_monthly      numeric;       -- L(정가 월액) 또는 M(안분 월액, ⑪ 예외)
  v_ms           timestamptz;
  v_me           timestamptz;
  v_wd           boolean;
  v_all_wd       boolean := true;
  v_all_before   boolean := true;
  v_cap          integer;
  v_code         text;
  v_started      boolean := false;
  v_review       boolean := false;
  v_sum_refund   bigint := 0;
  v_bundle_sum   integer := 0;
  v_codes        text[] := '{}';
  -- grant 단위 원본 라인(루프가 쌓는다) - order_item_id 로 다시 합쳐 v_lines 로
  -- 만든다(아래 "표시 라인 합산" 블록).
  v_grant_lines  jsonb := '[]'::jsonb;
  v_lines        jsonb := '[]'::jsonb;
  v_idx          integer := 0;
  v_restore      boolean := false;
  g              record;
  v_tz           text;
  v_use          timestamptz;  -- 이용 개시 시점(약관 별표 1). 기간제의 경과일을 여기서 센다.
begin
  select * into v_order from public.orders o where o.id = p_order_id;

  -- 소유권 - fn_request_refund 와 같은 쌍 판정(존재 스캐닝 방지, Ver9 유지).
  if v_order.id is null
     or (v_caller is distinct from v_order.student_profile_id
         and v_caller is distinct from v_order.parent_profile_id
         and not public.is_admin()) then
    raise exception 'order_not_found_or_not_owned' using errcode = 'WC005';
  end if;

  -- 구매자(결제자)의 시간대. 부여 때와 같은 시간대로 월 단계를 센다.
  select pr.time_zone into v_tz from public.profiles pr where pr.id = v_order.user_id;
  if v_tz is null then
    raise exception 'buyer_profile_not_found' using errcode = 'WC010';
  end if;

  if v_order.status <> 'paid' then
    raise exception 'order_not_refundable' using errcode = 'WC006';
  end if;

  -- 대상 항목 정규화 - 중복 제거. 빈 배열은 신청이 아니다.
  if p_order_item_ids is not null then
    select array_agg(distinct x order by x) into v_items
      from unnest(p_order_item_ids) x;
    if v_items is null then
      raise exception 'refund_items_invalid'
        using errcode = 'WC060', detail = 'order_item_ids is empty';
    end if;
    -- 주문 밖의 항목은 거부한다.
    if exists (
      select 1 from unnest(v_items) x
       where not exists (
         select 1 from public.order_items oi
          where oi.id = x and oi.order_id = p_order_id)
    ) then
      raise exception 'refund_items_invalid'
        using errcode = 'WC060',
              detail  = format('order_id=%s items=%s - 주문에 속하지 않는 항목', p_order_id, v_items);
    end if;
    -- 살아있는 부여가 없는 항목(이미 회수됐거나 부여 자체가 없던 라인)은
    -- 환불할 실체가 없다.
    if exists (
      select 1 from unnest(v_items) x
       where not exists (
         select 1 from public.program_access_grants pg
          where pg.order_item_id = x and pg.revoked_at is null)
    ) then
      raise exception 'refund_items_invalid'
        using errcode = 'WC060',
              detail  = format('order_id=%s items=%s - 살아있는 부여가 없는 항목', p_order_id, v_items);
    end if;
  end if;

  -- 구성 선택(REV-01-2#6) - 고른 항목의 살아있는 부여만 고르고, 고른 항목마다 구성이 하나는 있어야 한다.
  if p_grant_ids is not null then
    select array_agg(distinct x) into v_grants from unnest(p_grant_ids) x;
    if v_grants is null or v_items is null
       or exists (
         select 1 from unnest(v_grants) x
          where not exists (
            select 1 from public.program_access_grants pg
             where pg.id = x and pg.order_id = p_order_id and pg.revoked_at is null
               and pg.order_item_id = any(v_items)))
       or exists (
         select 1 from unnest(v_items) x
          where not exists (
            select 1 from public.program_access_grants pg
             where pg.order_item_id = x and pg.id = any(v_grants))) then
      raise exception 'refund_items_invalid'
        using errcode = 'WC060',
              detail  = format('order_id=%s grants=%s - 고른 항목의 살아있는 구성이 아니다', p_order_id, p_grant_ids);
    end if;
  end if;

  select count(*) into v_live_count
    from public.program_access_grants pg
   where pg.order_id = p_order_id and pg.revoked_at is null
     and not (pg.paid_amount = 0
                and exists (select 1 from public.order_items gi
                             where gi.id = pg.order_item_id and gi.list_price > 0));

  -- 대상이 살아있는 라인 전부를 덮으면 주문 전체 신청으로 승격한다 -
  -- "전부 해지" 판정(⑦-5 다목, 제33조의3 ⑤)과 유니크 인덱스 축이 한
  -- 표현으로 모인다(§2-10). RefundRequestModal 의 전체 선택도 이 경로다.
  if v_items is not null
     and not exists (
       select 1 from public.program_access_grants pg
        where pg.order_id = p_order_id
          and pg.revoked_at is null
          and not (pg.paid_amount = 0
                and exists (select 1 from public.order_items gi
                             where gi.id = pg.order_item_id and gi.list_price > 0))
          and not (pg.order_item_id = any(v_items)
                   and (v_grants is null or pg.id = any(v_grants)))
     ) then
    v_items := null;
  end if;

  v_scope := case when v_items is null then 'order' else 'items' end;

  -- 부여 원장이 없는 주문 - 산정 근거 없음. 전액 + 검토 플래그(Ver9 유지).
  if v_live_count = 0 then
    return query select
      v_order.id, v_order.amount, v_order.amount, 0,
      false, true, 'no_grant'::text, '[]'::jsonb,
      'order'::text, 'v10'::text, null::boolean, p_company_fault, 0, false;
    return;
  end if;

  -- 정가 합계액(제33조의2 ⑤ 분모) - 주문의 모든 order_items. 회수된 라인도
  -- 포함한다: 분모는 주문 시점에 고정돼야 부분환불을 거듭해도 배분이 흔들리지
  -- 않는다(§3-1 1단계).
  select coalesce(sum(oi.list_price::bigint * oi.quantity), 0) into v_sum_list
    from public.order_items oi
   where oi.order_id = p_order_id;

  select count(*) into v_grant_count
    from public.program_access_grants pg
   where pg.order_id = p_order_id
     and pg.revoked_at is null
     and not (pg.paid_amount = 0
                and exists (select 1 from public.order_items gi
                             where gi.id = pg.order_item_id and gi.list_price > 0))
     and (v_items is null or pg.order_item_id = any(v_items))
     and (v_grants is null or pg.id = any(v_grants));

  for g in
    select pg.id, pg.program_key, pg.product_slug, pg.paid_amount,
           pg.granted_months, pg.granted_sessions, pg.validity_days,
           pg.starts_at, pg.expires_at, pg.first_accessed_at,
           pg.order_item_id,
           oi.list_price, oi.quantity, oi.name as item_name
      from public.program_access_grants pg
      left join public.order_items oi on oi.id = pg.order_item_id
     where pg.order_id = p_order_id
       and pg.revoked_at is null
       and not (pg.paid_amount = 0
                and exists (select 1 from public.order_items gi
                             where gi.id = pg.order_item_id and gi.list_price > 0))
       and (v_items is null or pg.order_item_id = any(v_items))
       and (v_grants is null or pg.id = any(v_grants))
     order by pg.id
  loop
    v_idx := v_idx + 1;

    v_line_list := coalesce(g.list_price, 0) * coalesce(g.quantity, 1);

    -- 1/2단계 - 안분결제액 P_i = 줄의 판매가 - 줄의 쿠폰 몫(쿠폰 할인액을 줄의 개별 정가 비율로 나눠 내린 값). 구성별
    -- 몫은 절상(제33조의2 ⑤, ※ 절상 차액은 회사 부담). 줄 몫은 fn_order_paid_split 이 정하고 부여 때와 같은 값이다. 패키지 줄의 부여는 줄 전체가 아니라 그 구성의 몫이다(REV 462). 정가 0 라인은 무상 취득분
    -- (제33조의3 ⑥) - 배분 0. 정가 합계 0은 orders_amount_check 상 도달
    -- 불가지만, 그래도 오면 사람이 보게 검토 플래그만 세운다.
    if v_sum_list > 0 then
      select coalesce(sum(s.paid_amount), 0)::integer into v_line_paid
        from public.fn_order_paid_split(p_order_id) s
       where s.order_item_id = g.order_item_id
         and s.program_key = g.program_key;
    else
      v_line_paid := ceil(v_order.amount::numeric / v_grant_count)::integer;
      v_review := true;
    end if;

    -- 청약철회기간(제32조 ①, 7일) - 기산은 이용 가능일(starts_at)과 결제
    -- 시각 중 늦은 쪽(§2-9: 재구매 체이닝으로 starts_at 이 미래일 수 있다).
    v_wd := p_at < greatest(g.starts_at, coalesce(v_order.paid_at, g.starts_at))
                   + interval '7 days';

    -- 회차 순소비(Ver9 유지).
    select coalesce(sum(-l.delta), 0)::integer into v_used
      from public.performance_credit_ledger l
     where l.grant_id = g.id;

    v_started := v_started or v_used > 0 or g.first_accessed_at is not null;

    v_ratio   := null;
    v_k       := null;
    v_c       := null;
    v_monthly := null;

    if v_line_list = 0 and v_sum_list > 0 then
      -- 무상 취득분(제33조의3 ⑥) - 환불 대상 아님, 검토 대상도 아님(§2-2).
      v_step2 := 0;
      v_code  := 'free_item';

    elsif g.expires_at is not null and p_at >= g.expires_at then
      -- 유효기간/이용기간 만료(제33조의1 ⑤/⑥) - 잔여 가치 소멸.
      v_step2 := 0;
      v_code  := 'expired';

    elsif g.granted_sessions is not null then
      -- 회차제(⑧). 기간+회차 혼합 상품도 회차제다(⑧ 후문 단서 + 고객사
      -- 회신 8/31, §2-6) - 기간은 위 만료 축으로만 작동한다.
      if v_used <= 0 then
        v_step2 := v_line_paid;
        v_code  := 'before_start';
      elsif g.granted_sessions = 1 then
        -- 1회권 개시 후 청약철회 제한(④ + 제32조 ②).
        v_step2 := 0;
        v_code  := 'single_use_closed';
      else
        -- 회차 단가 × 미사용 잔여, 절상(⑧ + ⑤ ※).
        v_step2 := ceil(
          v_line_paid::numeric
          * greatest(g.granted_sessions - v_used, 0)
          / g.granted_sessions
        )::integer;
        v_code := 'sessions_prorated';
      end if;

    elsif g.first_accessed_at is null then
      -- 기간제 미개시 - 이용 시작 전 전액(②-1).
      v_step2 := v_line_paid;
      v_code  := 'before_start';

    else
      v_months := g.granted_months;
      -- 경과일은 이용 개시 시점(첫 접속, 별표 1)부터 센다(REV-01-2#6). 부여 시작보다 앞선 접속은 부여 시작으로 본다.
      v_use    := greatest(g.first_accessed_at, g.starts_at);

      if g.expires_at is null or g.expires_at <= g.starts_at then
        -- 무기한/비정상 기간은 경과율을 정의할 수 없다(Ver9 유지).
        v_step2 := v_line_paid;
        v_code  := 'period_unbounded';

      elsif v_months = 1 then
        -- 1개월 이내 과정 - ②-2 계단, 절상.
        v_ratio := extract(epoch from (p_at - v_use))
                 / extract(epoch from (g.expires_at - g.starts_at));
        v_step2 := case
          when v_ratio < (1.0/3.0) then ceil(v_line_paid::numeric * 2 / 3)::integer
          when v_ratio < 0.5       then ceil(v_line_paid::numeric / 2)::integer
          else 0
        end;
        v_code := 'period_tier';

      else
        -- 1개월 초과 과정 - 환불 = max(0, P − L×(k+c)) (§2-4 권장 (a)=(b):
        -- ②-3호 월 계단과 ⑪ 정가 재산정을 어느 순서로 읽어도 같은 값).
        --   k = 완료 개월 수, c = 해당 월 계단 차감률(그 월 안의 경과율로
        --   ②-2와 같은 기준), L = 정가 월액. 회사 귀책/청약철회기간 내면
        --   ⑪ 예외 - L 을 안분결제 월액(M = P/N)으로 바꿔 같은 식을 쓴다.
        select count(*)::integer into v_k
          from generate_series(1, v_months) i
         where public.fn_add_months(v_use, i, v_tz) <= p_at;
        v_k := least(v_k, v_months);

        v_ms := public.fn_add_months(v_use, v_k, v_tz);
        if p_at > v_ms and v_k < v_months then
          v_me := public.fn_add_months(v_use, v_k + 1, v_tz);
          v_ratio := extract(epoch from (p_at - v_ms))
                   / extract(epoch from (v_me - v_ms));
          v_c := case
            when v_ratio < (1.0/3.0) then 1.0/3.0
            when v_ratio < 0.5       then 0.5
            else 1.0
          end;
        else
          v_c := 0;
        end if;

        if p_company_fault or v_wd then
          v_monthly := v_line_paid::numeric / v_months;
          v_code    := 'period_monthly_tier_noreprice';
        else
          v_monthly := v_line_list::numeric / v_months;
          v_code    := 'period_monthly_tier';
        end if;

        v_step2 := ceil(greatest(0::numeric, v_line_paid - v_monthly * (v_k + v_c)))::integer;
      end if;
    end if;

    -- 3단계 - 제33조의2 ⑦ 동시결제 조건부 할인 반환금. 현 데이터 모델에는
    -- 조건부 할인 컬럼이 없어 항상 0(§2-5 확정 - ⑦-1이 장기할인/쿠폰을
    -- 명시 제외). 컬럼이 생기면 ⑦-2 산식 + ⑦-4 표시 전제 + ⑦-5 면제
    -- (회사 귀책 ∨ 철회기간 내 ∨ 전부 해지)를 여기서 계산한다.
    v_line_refund := greatest(0, v_step2);
    v_sum_refund  := v_sum_refund + v_line_refund;
    v_codes       := v_codes || v_code;
    v_all_wd      := v_all_wd and v_wd;
    v_all_before  := v_all_before and v_code = 'before_start';
    v_review      := v_review or v_code = 'period_unbounded';

    v_grant_lines := v_grant_lines || jsonb_build_object(
      'grant_id',          g.id,
      'order_item_id',     g.order_item_id,
      'program_key',       g.program_key,
      'product_slug',      g.product_slug,
      'item_name',         g.item_name,
      'list_price',        v_line_list,
      'paid_allocated',    v_line_paid,
      'list_amount',       v_line_list,
      'granted_months',    g.granted_months,
      'granted_sessions',  g.granted_sessions,
      'used_sessions',     v_used,
      'first_accessed_at', g.first_accessed_at,
      'expires_at',        g.expires_at,
      'within_withdrawal', v_wd,
      'elapsed_ratio',     v_ratio,
      'charge_months',     v_k,
      'month_tier',        case when v_c is null then null else round(v_c, 4) end,
      'monthly_list',      case when v_monthly is null then null
                                else round(v_monthly, 2) end,
      'step2_amount',      v_step2,
      'bundle_return',     0,
      'refund',            v_line_refund,
      'policy_code',       v_code
    );
  end loop;

  -- 표시 라인 합산 - order_item_id 단위로 grant 라인을 다시 묶는다(위 설명
  -- 주석 참고). grant 가 하나뿐인 order_item은 원본 라인을 그대로 내보내고,
  -- 여럿(번들)이면 금액을 합산한 라인 하나로 합친다.
  with numbered as (
    select row_number() over () as seq,
           elem,
           (elem->>'order_item_id')::bigint as item_id
      from jsonb_array_elements(v_grant_lines) elem
  ),
  grouped as (
    select
      item_id,
      count(*) as n,
      min(seq) as first_seq,
      (array_agg(elem order by seq))[1] as sole_elem,
      jsonb_build_object(
        'grant_id',          null,
        'order_item_id',     item_id,
        'program_key',       null,
        'product_slug',      null,
        'item_name',         min(elem->>'item_name'),
        'list_price',        sum((elem->>'list_price')::bigint),
        'paid_allocated',    sum((elem->>'paid_allocated')::bigint),
        'list_amount',       sum((elem->>'list_amount')::bigint),
        'granted_months',    null,
        'granted_sessions',  null,
        'used_sessions',     null,
        'first_accessed_at', null,
        'expires_at',        null,
        'within_withdrawal', bool_and((elem->>'within_withdrawal')::boolean),
        'elapsed_ratio',     null,
        'charge_months',     null,
        'month_tier',        null,
        'monthly_list',      null,
        'step2_amount',      sum((elem->>'step2_amount')::bigint),
        'bundle_return',     0,
        'refund',            sum((elem->>'refund')::bigint),
        'policy_code',       case when count(distinct elem->>'policy_code') = 1
                                   then min(elem->>'policy_code')
                                   else 'mixed' end
      ) as merged_elem
      from numbered
     group by item_id
  )
  select coalesce(
           jsonb_agg(
             case when n = 1 then sole_elem else merged_elem end
             order by first_seq
           ),
           '[]'::jsonb
         )
    into v_lines
    from grouped;

  -- 합산 - 100원 내림은 폐지(⑤ ※ 전면 절상). 클램프 상한은 누적 완료
  -- 환불을 반영한다(§3-1 8단계 - Ver9 는 orders.amount 만 봤다).
  v_cap := greatest(0, v_order.amount - public.fn_refund_completed_amount(p_order_id));
  v_sum_refund := greatest(0, least(v_sum_refund, v_cap));

  -- 전부 청약철회 쿠폰 복원(제33조의3 ⑤) - 주문 전체 + 모든 라인 철회기간
  -- 내 + 모든 라인 미개시 + 살아있는 쿠폰 사용이 있을 때.
  v_restore := v_scope = 'order'
    and v_all_wd
    and v_all_before
    and exists (
      select 1 from public.coupon_redemptions cr
       where cr.order_id = p_order_id and cr.voided_at is null);

  select case when count(distinct c) = 1 then min(c) else 'mixed' end
    into v_code
    from unnest(v_codes) c;

  return query select
    v_order.id,
    v_order.amount,
    v_sum_refund::integer,
    (v_order.amount - v_sum_refund)::integer,
    v_started,
    v_review,
    v_code,
    v_lines,
    v_scope,
    'v10'::text,
    v_all_wd,
    p_company_fault,
    v_bundle_sum,
    v_restore;
end;
$$;
comment on function public.fn_refund_quote(text, bigint[], boolean, timestamptz, uuid[]) is '약관 제33조의1~3 환불 산정 정본. 안분결제액(제33조의2 ⑤)에 구성마다 기간 계단(②), 회차(⑧), 장기할인 재산정(⑪)을 적용한다. 기간제 경과일은 이용 개시 시점(first_accessed_at)부터, 청약철회 7일은 공급일부터 센다. p_order_item_ids 로 항목을, p_grant_ids 로 그 항목의 구성을 골라 부분 산정한다. 동시결제 조건부 할인 반환금은 빼지 않는다. 응답 lines 는 order_item_id 로 합친 줄이다. 정가가 있는 항목의 증정(paid_amount 0) 부여는 산정에서 뺀다. 소유권 WC005, 결제 상태 WC006, 대상 항목 검증 WC060, 구매자 시간대 없음 WC010.';

revoke all on function public.fn_refund_quote(text, bigint[], boolean, timestamptz, uuid[]) from public, anon;
grant execute on function public.fn_refund_quote(text, bigint[], boolean, timestamptz, uuid[]) to authenticated, service_role;

-- 3) 수동처리가 고른 구성(부여)을 남기고, 그 구성의 이용권만 거둔다(REV-01-2#10). 해지하지 않은 구성은 남는다.
alter table public.manual_refunds add column grant_ids uuid[];

comment on column public.manual_refunds.grant_ids is '환불로 고른 구성(program_access_grants.id). 고른 항목의 구성을 모두 환불하면 비어 있다.';

drop function if exists public.fn_revoke_program_access_for_order(text, uuid, text, text, bigint[]);

create or replace function "public"."fn_revoke_program_access_for_order"("p_order_id" "text", "p_user_id" "uuid", "p_payment_status" "text" DEFAULT 'refunded'::"text", "p_reason" "text" DEFAULT 'order_revoked'::"text", "p_order_item_ids" bigint[] DEFAULT NULL::bigint[], "p_grant_ids" uuid[] DEFAULT NULL::uuid[]) RETURNS "jsonb"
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
       and (p_grant_ids is null or g.id = any(p_grant_ids))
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

comment on function public.fn_revoke_program_access_for_order(text, uuid, text, text, bigint[], uuid[]) is '주문의 이용 권한을 회수한다. p_order_item_ids 가 있으면 그 항목만, p_grant_ids 가 있으면 그 구성(부여)만 닫는다(제33조의2 ②). 회수 대상은 orders.student_profile_id(학생), p_user_id 는 WC011 가드 전용. 원장 행은 지우지 않고 revoked_at/revoke_reason 으로 닫는다. 캐시는 fn_sync_program_access_cache 가 살아있는 부여에서 다시 계산한다.';

revoke all on function public.fn_revoke_program_access_for_order(text, uuid, text, text, bigint[], uuid[]) from public, anon, authenticated;
grant execute on function public.fn_revoke_program_access_for_order(text, uuid, text, text, bigint[], uuid[]) to service_role;

drop function if exists public.fn_manual_refund_apply_completion(text, uuid, bigint[]);

create or replace function public.fn_manual_refund_apply_completion(p_order_id text, p_user_id uuid, p_order_item_ids bigint[], p_grant_ids uuid[]) returns void
  language plpgsql security definer
  set search_path to 'public', 'pg_temp'
  as $$
begin
  if p_order_item_ids is not null and cardinality(p_order_item_ids) > 0 then
    perform public.fn_revoke_program_access_for_order(
      p_order_id, p_user_id, 'refunded', 'refund_completed', p_order_item_ids, p_grant_ids);
  end if;

  if not exists (
    select 1
      from public.program_access_grants g
     where g.order_id = p_order_id
       and g.revoked_at is null
  ) then
    update public.orders
       set status = 'refunded'
     where id = p_order_id;
  end if;
end;
$$;

comment on function public.fn_manual_refund_apply_completion(text, uuid, bigint[], uuid[]) is '수동처리 환불 완료 뒷일. 고른 항목(구성을 골랐으면 그 구성)의 이용권을 거두고 살아 있는 부여가 없으면 주문을 환불로 닫는다. 서버 함수 안에서만 부른다.';

revoke all on function public.fn_manual_refund_apply_completion(text, uuid, bigint[], uuid[]) from public, anon, authenticated;

create or replace function public.fn_manual_refund_finalize(p_window_key text, p_toss_cancel jsonb) returns public.manual_refunds
  language plpgsql security definer
  set search_path to 'public', 'pg_temp'
  as $$
declare
  v_order_id text;
  v_row      public.manual_refunds;
  v_order    public.orders;
begin
  if not public.is_admin() then
    raise exception 'not_authorized' using errcode = '42501';
  end if;

  select m.order_id into v_order_id
    from public.manual_refunds m
   where m.window_key = p_window_key;
  if v_order_id is null then
    raise exception 'manual_refund_not_found' using errcode = 'WC153';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_order_id, 100));

  select * into v_row from public.manual_refunds where window_key = p_window_key for update;
  select * into v_order from public.orders where id = v_row.order_id for update;

  if v_row.status = 'completed' then
    return v_row;
  end if;

  if v_row.status <> 'processing' then
    raise exception 'manual_refund_not_processable'
      using errcode = 'WC154',
            detail  = format('window_key=%s status=%s', p_window_key, v_row.status);
  end if;

  update public.manual_refunds
     set status = 'completed',
         completed_at = now(),
         toss_cancel = p_toss_cancel
   where id = v_row.id
  returning * into v_row;

  perform public.fn_manual_refund_apply_completion(v_row.order_id, v_order.user_id, v_row.order_item_ids, v_row.grant_ids);

  return v_row;
end;
$$;

create or replace function public.fn_manual_refund_complete_cash(p_manual_refund_id bigint, p_transfer_proof text) returns public.manual_refunds
  language plpgsql security definer
  set search_path to 'public', 'pg_temp'
  as $$
declare
  v_order_id text;
  v_row      public.manual_refunds;
  v_order    public.orders;
  v_proof    text := nullif(btrim(p_transfer_proof), '');
begin
  if not public.is_admin() then
    raise exception 'not_authorized' using errcode = '42501';
  end if;

  if v_proof is null then
    raise exception 'transfer_proof_required' using errcode = 'WC130';
  end if;

  select m.order_id into v_order_id
    from public.manual_refunds m
   where m.id = p_manual_refund_id;
  if v_order_id is null then
    raise exception 'manual_refund_not_found' using errcode = 'WC153';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_order_id, 100));

  select * into v_row from public.manual_refunds where id = p_manual_refund_id for update;
  select * into v_order from public.orders where id = v_row.order_id for update;

  if v_row.status <> 'cash_pending' then
    raise exception 'manual_refund_not_processable'
      using errcode = 'WC154',
            detail  = format('manual_refund_id=%s status=%s', p_manual_refund_id, v_row.status);
  end if;

  update public.manual_refunds
     set status = 'completed',
         completed_at = now(),
         transfer_proof = v_proof
   where id = p_manual_refund_id
  returning * into v_row;

  perform public.fn_manual_refund_apply_completion(v_row.order_id, v_order.user_id, v_row.order_item_ids, v_row.grant_ids);

  return v_row;
end;
$$;

drop function if exists public.fn_manual_refund_reserve(text, text, integer, text, date, text, text, bigint[], boolean, text, text, text, text);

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
  p_fingerprint text,
  p_grant_ids uuid[] default null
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
  v_grants       uuid[];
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

  if v_order.status in ('pending', 'waiting_deposit', 'failed')
     or (v_order.status not in ('paid', 'refunded') and v_order.paid_at is null) then
    raise exception '결제가 끝나지 않은 주문입니다. 창을 다시 열어 주세요.' using errcode = 'WC164';
  end if;
  if v_order.status not in ('paid', 'refunded') then
    raise exception '매출취소된 주문입니다. 창을 다시 열어 주세요.' using errcode = 'WC142';
  end if;

  if exists (
       select 1
         from public.refund_requests r
        where r.order_id = p_order_id
          and r.status in ('requested', 'reviewing', 'approved', 'processing', 'cash_pending')
          and r.approval_status <> 'rejected') then
    raise exception '이 주문에 처리 중인 환불 신청이 있습니다. 환불 신청 내역에서 처리해 주세요.' using errcode = 'WC143';
  end if;
  if exists (
       select 1
         from public.manual_refunds m
        where m.order_id = p_order_id
          and m.status = 'processing') then
    raise exception '이 주문에 처리 중인 수동처리가 있습니다. "처리 중"에서 마무리해 주세요.' using errcode = 'WC163';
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

  -- 구성 선택(REV-01-2#6): 고른 항목의 살아있는 부여만 받고, 부여가 남은 항목마다 하나 이상 골라야 한다. 법정대리인 취소는 전부라 받지 않는다.
  if p_grant_ids is not null then
    if p_kind = 'legal_guardian_cancel' then
      raise exception '법정대리인 취소는 이용권이 남은 항목을 모두 골라야 합니다.' using errcode = 'WC149';
    end if;
    v_grants := array(select distinct x from unnest(p_grant_ids) x order by 1);
    if cardinality(v_grants) = 0
       or exists (
         select 1 from unnest(v_grants) x
          where not exists (
            select 1 from public.program_access_grants g
             where g.id = x and g.order_id = p_order_id and g.revoked_at is null
               and g.order_item_id = any(v_ids)))
       or exists (
         select 1 from unnest(v_ids) i
          where exists (
                  select 1 from public.program_access_grants g
                   where g.order_item_id = i and g.revoked_at is null)
            and not exists (
                  select 1 from public.program_access_grants g
                   where g.order_item_id = i and g.id = any(v_grants))) then
      raise exception '환불할 항목을 하나 이상 골라 주세요.' using errcode = 'WC150';
    end if;
  end if;

  v_virtual := (v_order.raw -> 'virtualAccount') is not null
    and (v_order.raw -> 'virtualAccount') <> 'null'::jsonb;

  v_parent_named := public.fn_manual_refund_parent_named(p_order_id);

  if p_method = '카드취소' then
    if v_parent_named then
      raise exception '학부모 명의 계좌는 결제사 취소로 처리할 수 없습니다. 현금 환급으로 처리해 주세요.' using errcode = 'WC152';
    end if;
    if v_virtual and (v_bank is null or v_account is null or v_holder is null) then
      raise exception '가상계좌 결제의 카드취소는 환불 계좌의 은행, 계좌번호, 예금주가 모두 필요합니다.' using errcode = 'WC151';
    end if;
  end if;

  -- 현금 환급은 송금할 계좌를 꼭 받는다(REV-01-2#7).
  if p_method = '계좌이체' and (v_bank is null or v_account is null or v_holder is null) then
    raise exception '환불 계좌 정보를 모두 입력해주세요.' using errcode = 'WC058';
  end if;
  -- 현금 환급은 원 결제수단으로 돌려줄 수 없을 때만이다(REV-01-2#7).
  if p_method = '계좌이체' and not public.fn_manual_refund_cash_allowed(p_order_id) then
    raise exception 'card_cancel_still_possible' using errcode = 'WC132';
  end if;

  insert into public.manual_refunds (
    order_id, payer_user_id, amount, reason, request_date, refund_kind, refund_method, status,
    order_item_ids, grant_ids, adjusted, refund_bank, refund_account, refund_holder, account_parent_named,
    window_key, request_fingerprint, processed_by, cash_pending_at
  ) values (
    p_order_id, v_order.user_id, p_amount, v_reason, p_request_date, p_kind, p_method,
    case when p_method = '카드취소' then 'processing' else 'cash_pending' end,
    nullif(v_ids, '{}'::bigint[]), v_grants, coalesce(p_adjusted, false), v_bank, v_account, v_holder, v_parent_named,
    p_window_key, p_fingerprint, auth.uid(),
    case when p_method = '카드취소' then null else now() end
  )
  returning * into v_existing;

  return v_existing;
end;
$$;

comment on function public.fn_manual_refund_reserve(text, text, integer, text, date, text, text, bigint[], boolean, text, text, text, text, uuid[]) is '수동처리 환불 예약. 주문 잠금 아래에서 한도, 열린 신청, 요청일, 항목, 구성, 계좌를 다시 확인하고 카드는 processing, 현금은 cash_pending 줄을 만든다. 같은 창 키와 같은 지문의 재시도는 그 줄을 돌려준다.';

revoke all on function public.fn_manual_refund_reserve(text, text, integer, text, date, text, text, bigint[], boolean, text, text, text, text, uuid[]) from public, anon;
grant execute on function public.fn_manual_refund_reserve(text, text, integer, text, date, text, text, bigint[], boolean, text, text, text, text, uuid[]) to authenticated;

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

  v_student_paid := v_order.approval_method in ('consent_only', 'self');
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
                         where g.order_item_id = oi.id and g.revoked_at is null),
           -- 따로 환불할 수 있는 구성(REV-01-2#6). 거둔 부여와 정가 있는 항목의 증정 부여는 뺀다.
           'components', (
             select coalesce(jsonb_agg(jsonb_build_object(
                      'grant_id', g.id,
                      'name', coalesce(pr.name, g.program_key)
                    ) order by g.created_at, g.program_key), '[]'::jsonb)
               from public.program_access_grants g
               left join public.programs pr on pr.program_key = g.program_key
              where g.order_item_id = oi.id
                and g.revoked_at is null
                and not (coalesce(g.paid_amount, 0) = 0 and coalesce(oi.list_price, 0) > 0))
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
