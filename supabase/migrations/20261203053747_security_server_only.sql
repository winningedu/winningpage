-- 보안 후속(2026-12-03) 2단계: 서버 라우트로 옮긴 쓰기와 RPC 를 브라우저 키에서 닫는다. 1단계(20261203051649_security_ip_limits.sql)와
-- 이 단계의 서버 코드가 배포된 뒤에 적용한다.
--
-- 1. increment_board_view: 하루 1회 중복 기준을 IP + 글 + 날짜로 바꾼다. user-agent 를 바꿔 가며 조회수와 board_views 행을 늘리지 못한다.
-- 2. check_email_signup_state, increment_board_view: 브라우저는 /api 라우트로만 부른다(src 에 직접 호출 없음).
--    anon, authenticated EXECUTE 를 걷어 Data API 로 라우트의 IP 한도를 건너뛰지 못하게 한다. 서버(service_role)만 부른다.
-- 3. activity_records, student_profiles: 쓰기는 서버 라우트(/api/growth/manual-activity, /api/student-profile, 성장설계,
--    자기평가, 심화탐구 라우트)가 service_role 로 한다. src 에 직접 쓰는 곳이 없다. authenticated 의 INSERT, UPDATE, DELETE
--    정책을 지워 Data API 로 직접 입력 한도와 글자 수 한도를 건너뛰지 못하게 한다. 읽기(SELECT) 정책은 남긴다.
-- 4. 직접 입력 활동(source_program manual)은 학생당 120개까지다(shared/growth/manual-activity.ts MANUAL_ACTIVITY_MAX 와 같은 값).
--    BEFORE INSERT 와 BEFORE UPDATE OF source_program, profile_id 행 트리거가 학생마다 advisory lock 을 잡고 세어,
--    120개면 WC110 으로 거절한다. 수정은 새 행이 직접 입력이고 학생이 바뀌었거나 직접 입력으로 바뀐 때만 센다.
--    동시 요청도 줄을 서고, 거절된 행은 처음부터 들어가지 않는다. 서버 라우트(성장설계, 자기평가)는 WC110 을 409 MANUAL_ACTIVITY_LIMIT 로 바꾼다.

create or replace function public.increment_board_view(p_source text, p_id uuid, p_tz text) returns integer
  language plpgsql security definer
  set search_path to 'public'
  as $_$
declare
  v_headers    json;
  v_ip         text;
  v_today      date;
  v_viewer_key text;
  v_count      integer;
  v_visible    boolean;
begin
  -- 화이트리스트를 통과하기 전에는 동적 SQL 을 조립하지 않는다.
  if p_source is null or p_source not in ('company_news', 'notices') then
    raise exception 'increment_board_view: unsupported source %', p_source
      using errcode = '22023';
  end if;

  if p_id is null then
    raise exception 'increment_board_view: p_id is required'
      using errcode = '22023';
  end if;

  -- 하루 1회 집계의 하루는 보는 사람의 시간대 기준이다. 모르는 시간대는 거절한다.
  if not public.fn_is_valid_time_zone(p_tz) then
    raise exception 'increment_board_view: invalid time zone %', p_tz
      using errcode = '22023';
  end if;

  -- 대상 글의 존재와 활성 확인은 board_views insert 보다 먼저다. 없는 글이나 비활성 글은 대장에 흔적을 남기지 않는다.
  execute format(
    'select exists(select 1 from public.%I where id = $1 and coalesce(is_active, true))',
    p_source
  )
     into v_visible
    using p_id;

  if not coalesce(v_visible, false) then
    return 0;
  end if;

  v_today := public.fn_local_date(now(), p_tz);

  -- PostgREST 가 넘겨주는 요청 헤더. 서버 라우트가 보는 사람의 IP 를 x-forwarded-for 로 싣는다. HTTP 밖 호출이면 NULL 이다.
  v_headers := nullif(current_setting('request.headers', true), '')::json;
  v_ip := nullif(btrim(split_part(coalesce(v_headers ->> 'x-forwarded-for', ''), ',', 1)), '');

  -- 중복 기준은 IP + 글 + 날짜다. 브라우저 종류(UA) 헤더는 보지 않는다(바꿔 가며 조회수를 늘리지 못하게).
  -- 원본 IP 는 해시로 접히고 저장되지 않는다. IP 가 없는 호출(SQL Editor 등)은 'unknown' 하나로 묶인다.
  v_viewer_key := md5(
    coalesce(v_ip, 'unknown') || '|' ||
    v_today::text || '|' || p_source || '|' || p_id::text
  );

  insert into public.board_views (source, post_id, viewer_key, viewed_on)
  values (p_source, p_id, v_viewer_key, v_today)
  on conflict do nothing;

  -- 아무 행도 안 들어갔으면 오늘 이미 센 방문이다. 증가 없이 현재 값만 돌려준다.
  if not found then
    execute format('select view_count from public.%I where id = $1', p_source)
       into v_count
      using p_id;
    return coalesce(v_count, 0);
  end if;

  execute format(
    'update public.%I set view_count = coalesce(view_count, 0) + 1 '
    ' where id = $1 and coalesce(is_active, true) '
    ' returning view_count',
    p_source
  )
     into v_count
    using p_id;

  return coalesce(v_count, 0);
end;
$_$;

comment on function public.increment_board_view(text, uuid, text) is '게시판 조회수 +1 (IP + 글 기준 p_tz 달력의 하루 1회, service_role 전용). p_source 는 company_news|notices 화이트리스트, p_tz 는 IANA 시간대. 반환값은 반영 후 view_count.';

revoke all on function public.increment_board_view(text, uuid, text) from public, anon, authenticated;
grant execute on function public.increment_board_view(text, uuid, text) to service_role;

revoke all on function public.check_email_signup_state(text) from public, anon, authenticated;
grant execute on function public.check_email_signup_state(text) to service_role;

drop policy if exists "activity_records insert own manual" on public.activity_records;
drop policy if exists "activity_records update own manual" on public.activity_records;
drop policy if exists "activity_records delete own manual" on public.activity_records;
drop policy if exists "student_profiles insert own" on public.student_profiles;
drop policy if exists "student_profiles update own" on public.student_profiles;

create or replace function public.fn_activity_records_manual_cap() returns trigger
  language plpgsql security definer
  set search_path to ''
  as $$
declare
  v_count integer;
begin
  if new.source_program is distinct from 'manual' then
    return new;
  end if;
  -- 이미 그 학생의 직접 입력 행을 고치는 것은 개수가 늘지 않는다.
  if tg_op = 'UPDATE' and old.profile_id = new.profile_id and old.source_program = 'manual' then
    return new;
  end if;

  perform pg_advisory_xact_lock(hashtextextended('activity_records_manual:' || new.profile_id::text, 0));

  select count(*) into v_count from public.activity_records a
   where a.profile_id = new.profile_id and a.source_program = 'manual';
  if v_count >= 120 then
    raise exception 'manual_activity_limit' using errcode = 'WC110';
  end if;

  return new;
end;
$$;

comment on function public.fn_activity_records_manual_cap() is '직접 입력 활동(source_program manual) 학생당 120개 한도. 넣을 때와, 학생이 바뀌거나 직접 입력으로 바뀌는 수정에서 학생마다 잠그고 세어 120개면 WC110.';

revoke all on function public.fn_activity_records_manual_cap() from public, anon, authenticated;

create or replace trigger trg_activity_records_manual_cap before insert or update of source_program, profile_id on public.activity_records for each row execute function public.fn_activity_records_manual_cap();
