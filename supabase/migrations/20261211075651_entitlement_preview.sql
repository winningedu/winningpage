-- 결제 전 이용기간 미리보기(어드민 PRD-04#5.6, 10.6). 부여와 같은 fn_entitlement_window 를 써서 날짜 규칙이 한 벌이다.

-- 1. 아직 부여하지 않은 앞 줄의 끝(p_prior_end)을 받는다. 부여는 앞 줄이 이미 원장에 있어 넘기지 않는다.
-- 인자를 더하면 새 함수가 생겨 옛 것과 호출이 모호해지므로 지우고 다시 만든다. 그 밖의 본문은 20261211035638 그대로다.
drop function public.fn_entitlement_window(uuid, text, timestamptz, text, integer, integer, integer, boolean, boolean);

create function public.fn_entitlement_window(
  p_profile uuid, p_program_key text, p_anchor timestamptz, p_tz text,
  p_months integer, p_sessions integer, p_validity_days integer, p_new_order boolean, p_addon boolean,
  p_prior_end timestamptz default null,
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
  select case when p_addon or (p_new_order and p_months is not null and p_sessions is not null) then p_anchor else greatest(p_anchor, max(coalesce(g.period_ends_at, g.expires_at)), p_prior_end) end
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

-- 2. 주문을 지금(p_paid_at) 결제하면 받을 서비스별 시작과 끝. p_product_ids 가 있으면 주문 줄 대신 그 상품을 지금 조건으로
-- 읽는다(학부모가 상품을 바꿔 고른 화면). 끝나는 날이 없는 부여는 싣지 않는다.
create function public.fn_entitlement_preview(
  p_order_id text, p_tz text, p_product_ids uuid[] default null, p_paid_at timestamptz default null)
    returns table (program_key text, program_name text, starts_at timestamptz, expires_at timestamptz)
    language plpgsql stable
    set search_path to 'public', 'pg_temp'
    as $$
declare
  v_student uuid;
  v_anchor  timestamptz;
  v_part    record;
  v_window  record;
  v_prior   jsonb := '{}'::jsonb;
begin
  select o.student_profile_id into v_student from public.orders o where o.id = p_order_id;
  if v_student is null then
    return;
  end if;
  v_anchor := public.fn_day_start(public.fn_local_date(coalesce(p_paid_at, now()), p_tz), p_tz);

  for v_part in
    with line as (
      select oi.id as n, p.program_key, p.addon_only,
             oi.entitlement_snapshot is not null as is_new,
             coalesce(oi.entitlement_snapshot, public.fn_product_entitlement_terms(p.id)) as terms
        from public.order_items oi
        left join public.products p
               on p.id = oi.product_id
               or (oi.product_id is null and p.slug = oi.product_slug)
       where oi.order_id = p_order_id and p_product_ids is null
      union all
      select s.n, p.program_key, p.addon_only, true, public.fn_product_entitlement_terms(p.id)
        from unnest(p_product_ids) with ordinality as s(id, n)
        join public.products p on p.id = s.id
    )
    select pg.program_key, pg.name as program_name, l.is_new,
           c.program_key is null and l.addon_only as addon,
           case when c.program_key is null then (l.terms ->> 'duration_months')::int else c.duration_months end as months,
           case when c.program_key is null then (l.terms ->> 'session_quota')::int else c.session_quota end as sessions,
           case when c.program_key is null then (l.terms ->> 'validity_days')::int else c.validity_days end as validity_days
      from line l
      left join lateral jsonb_to_recordset(
        case when jsonb_typeof(l.terms -> 'components') = 'array' then l.terms -> 'components' else '[]'::jsonb end
      ) as c(program_key text, duration_months int, session_quota int, validity_days int) on true
      join public.programs pg on pg.program_key = coalesce(c.program_key, l.program_key)
     order by l.n, pg.program_key
  loop
    select w.starts_at, w.expires_at, w.period_ends_at
      into v_window
      from public.fn_entitlement_window(
             v_student, v_part.program_key, v_anchor, p_tz,
             v_part.months, v_part.sessions, v_part.validity_days, v_part.is_new, v_part.addon,
             (v_prior ->> v_part.program_key)::timestamptz) w;
    v_prior := v_prior || jsonb_build_object(
      v_part.program_key,
      greatest((v_prior ->> v_part.program_key)::timestamptz, coalesce(v_window.period_ends_at, v_window.expires_at)));
    if v_window.expires_at is not null then
      program_key  := v_part.program_key;
      program_name := v_part.program_name;
      starts_at    := v_window.starts_at;
      expires_at   := v_window.expires_at;
      return next;
    end if;
  end loop;
end $$;
