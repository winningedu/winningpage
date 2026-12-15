-- 기관 시간대와 학년도에는 기본값이 없다(소유자 결정 2026-12-15).
-- tenants.time_zone, school_year 는 NOT NULL 그대로이고, 새 기관의 시간대는 만드는 관리자의 브라우저 시간대다.
-- 기존 행은 바꾸지 않는다.

alter table public.tenants alter column time_zone drop default;
alter table public.tenants alter column school_year drop default;

-- 시간대 없이 부를 수 없도록 4인자 함수를 지운다.
drop function public.fn_create_tenant(text, text, text, text);

create function public.fn_create_tenant(p_name text, p_region text, p_org_type text, p_tier text, p_time_zone text)
returns public.tenants
language plpgsql security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_row  public.tenants;
  v_code text;
  v_i    integer;
begin
  if not public.fn_is_super_admin() then
    raise exception 'not_super_admin' using errcode = 'WC067';
  end if;

  -- null, 공백, 모르는 이름을 모두 거절한다.
  if not public.fn_is_valid_time_zone(p_time_zone) then
    raise exception 'invalid time zone' using errcode = '22023';
  end if;

  for v_i in 1 .. 10 loop
    v_code := public.fn_generate_tenant_code();

    begin
      insert into public.tenants (code, name, region, org_type, tier, created_by, time_zone, school_year)
      values (v_code, p_name, p_region, p_org_type, p_tier, auth.uid(), p_time_zone, public.fn_school_year(now(), p_time_zone))
      returning * into v_row;

      return v_row;
    exception when unique_violation then
      -- 코드 충돌(31^8 공간에서 극히 희박하지만 발생 시 새 코드로 재시도).
      continue;
    end;
  end loop;

  raise exception 'tenant_code_generation_failed';
end;
$$;

comment on function public.fn_create_tenant(text, text, text, text, text) is '최고 관리자 전용 테넌트 발급(WC067). p_time_zone 은 만드는 관리자의 IANA 시간대이고 school_year 도 그 시간대로 정한다(기본값 없음). 코드는 fn_generate_tenant_code 로 생성하고 unique_violation 시 최대 10회 재시도한다. tier 등 내부 분류는 회원에게 노출하지 않는다.';

revoke all on function public.fn_create_tenant(text, text, text, text, text) from public;
grant execute on function public.fn_create_tenant(text, text, text, text, text) to authenticated;
grant execute on function public.fn_create_tenant(text, text, text, text, text) to service_role;
