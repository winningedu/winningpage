-- 보안 후속(2026-12-03) 1단계: 로그인 전 공개 라우트의 IP 당 시도 한도 장치. 추가만 하는 마이그레이션이다(권한 회수, 정책 삭제 없음).
--
-- ip_attempts 와 fn_take_ip_attempt: IP 당 시간 창 안의 시도 수를 세는 한 장치. 소속코드 조회(tenant_code_attempts,
-- fn_signup_tenant_lookup)와 같은 방식이다. 시도 기록 테이블은 RLS 를 켜고 모든 role 권한을 걷어 definer 함수로만 닿는다.
-- 서버 라우트가 범위(scope), 한도, 창을 넘긴다. 한도에 닿으면 WC109 로 거절하고 기록을 남기지 않는다.
-- 같은 범위, 같은 키의 동시 호출은 트랜잭션 advisory lock 으로 줄 세워 세기와 기록 사이에 끼어들지 못하게 한다.
-- IPv6 는 한 회선이 /64 를 통째로 받으므로 /64 로 묶어 센다. IPv4 와 IPv4 를 담은 IPv6(::ffff:a.b.c.d)는 주소 하나로 센다.
-- 정리: 지금 있는 크론은 모두 도메인 라우트(리포트, 보관, 첨부 정리)라 맞는 것이 없다. 호출마다 이 범위의 창 지난 행을
-- 100행까지 지워(잠긴 행은 건너뜀) 표가 창 안의 시도 수 정도로만 남게 한다.

create table public.ip_attempts (
  id bigint generated always as identity primary key,
  scope text not null check (scope <> ''),
  ip text not null check (ip <> ''),
  attempted_at timestamptz not null default now()
);

comment on table public.ip_attempts is 'IP 당 시도 기록(fn_take_ip_attempt 전용). ip 는 IPv4 주소 또는 IPv6 /64 대역이다. scope 마다 한도와 시간 창은 서버 라우트가 정한다. 창이 지난 행은 호출 때 그 scope 것을 100행씩 지운다. RLS on, 정책 없음, 모든 role 권한 회수.';

create index ip_attempts_scope_ip_attempted_at_idx on public.ip_attempts (scope, ip, attempted_at);

create index ip_attempts_scope_attempted_at_idx on public.ip_attempts (scope, attempted_at);

alter table public.ip_attempts enable row level security;

create or replace trigger trg_qa_admin_write_block before insert or delete or update on public.ip_attempts for each statement execute function public.fn_block_qa_admin_write();

revoke all on table public.ip_attempts from public;
revoke all on table public.ip_attempts from anon;
revoke all on table public.ip_attempts from authenticated;
revoke all on table public.ip_attempts from service_role;
revoke all on sequence public.ip_attempts_id_seq from public;
revoke all on sequence public.ip_attempts_id_seq from anon;
revoke all on sequence public.ip_attempts_id_seq from authenticated;
revoke all on sequence public.ip_attempts_id_seq from service_role;

create or replace function public.fn_take_ip_attempt(p_scope text, p_ip text, p_max integer, p_window_seconds integer) returns void
  language plpgsql security definer
  set search_path to ''
  as $$
declare
  v_scope text := nullif(btrim(p_scope), '');
  v_raw text := nullif(btrim(p_ip), '');
  v_inet inet;
  v_ip text;
  v_since timestamptz;
  v_count integer;
begin
  if v_scope is null or v_raw is null then
    raise exception 'scope and ip required' using errcode = '22023';
  end if;
  if p_max is null or p_max < 1 or p_window_seconds is null or p_window_seconds < 1 then
    raise exception 'max and window must be positive' using errcode = '22023';
  end if;

  -- 주소로 읽히지 않는 값은 받은 글자 그대로 센다.
  begin
    v_inet := v_raw::inet;
  exception when invalid_text_representation then
    v_inet := null;
  end;

  if v_inet is null then
    v_ip := v_raw;
  elsif family(v_inet) = 6 and not (v_inet <<= '::ffff:0:0/96'::inet) then
    v_ip := network(set_masklen(v_inet, 64))::text;
  else
    v_ip := host(v_inet);
  end if;

  v_since := now() - make_interval(secs => p_window_seconds);

  perform pg_advisory_xact_lock(hashtextextended('ip_attempts:' || v_scope || ':' || v_ip, 0));

  delete from public.ip_attempts a
   where a.id in (
     select b.id from public.ip_attempts b
      where b.scope = v_scope and b.attempted_at <= v_since
      limit 100
      for update skip locked
   );

  select count(*) into v_count from public.ip_attempts a
   where a.scope = v_scope and a.ip = v_ip and a.attempted_at > v_since;
  if v_count >= p_max then
    raise exception 'ip_attempts_exceeded' using errcode = 'WC109';
  end if;

  insert into public.ip_attempts (scope, ip) values (v_scope, v_ip);
end;
$$;

comment on function public.fn_take_ip_attempt(text, text, integer, integer) is 'IP 당 시도 한 번을 센다(service_role 전용). IPv6 는 /64 로 묶는다. 창(p_window_seconds) 안의 같은 scope, 키 기록이 p_max 개 이상이면 WC109 로 거절하고 기록하지 않는다. 호출마다 그 scope 의 창 지난 행을 100행까지 지운다. scope 나 ip 가 비거나 한도, 창이 1 미만이면 22023.';

revoke all on function public.fn_take_ip_attempt(text, text, integer, integer) from public, anon, authenticated;
grant execute on function public.fn_take_ip_attempt(text, text, integer, integer) to service_role;
