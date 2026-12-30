-- 교육칼럼(galleries) 조회수(BRD-002). increment_board_view 의 화이트리스트에 galleries 를 더하고,
-- 조회수만 바뀐 UPDATE 는 다른 게시판처럼 updated_at 을 두게 한다.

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
  if p_source is null or p_source not in ('company_news', 'notices', 'galleries') then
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

comment on function public.increment_board_view(text, uuid, text) is '게시판 조회수 +1 (IP + 글 기준 p_tz 달력의 하루 1회, service_role 전용). p_source 는 company_news|notices|galleries 화이트리스트, p_tz 는 IANA 시간대. 반환값은 반영 후 view_count.';

revoke all on function public.increment_board_view(text, uuid, text) from public, anon, authenticated;
grant execute on function public.increment_board_view(text, uuid, text) to service_role;

create or replace trigger zz_galleries_keep_updated_at before update on public.galleries for each row execute function public.keep_updated_at_on_view_count_only();
