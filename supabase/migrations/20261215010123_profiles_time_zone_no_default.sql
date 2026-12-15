-- 프로필 시간대에는 기본값이 없다(소유자 결정 2026-12-15, 2026-11-23 의 D1 을 바꾼다).
-- profiles.time_zone 은 NOT NULL 그대로이고, 브라우저 시간대를 모르는 가입은 실패한다.
-- tenants.time_zone 기본값과 fn_create_tenant 는 바꾸지 않는다.

alter table public.profiles alter column time_zone drop default;

CREATE OR REPLACE FUNCTION "public"."handle_new_user"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare
  v_time_zone text := public.fn_signup_time_zone(new.id);
begin
  -- 시간대를 모르면 행을 만들지 않는다(기본값 없음). 가입 RPC 가 시간대와 함께 만든다.
  if v_time_zone is null then
    return new;
  end if;

  insert into public.profiles (
    id,
    email,
    role,
    time_zone,
    updated_at
  )
  values (
    new.id,
    coalesce(new.email, ''),
    'user',
    v_time_zone,
    now()
  )
  on conflict (id) do update
  set
    email = coalesce(nullif(excluded.email, ''), public.profiles.email),
    role = coalesce(public.profiles.role, 'user'),
    updated_at = now();

  return new;
end;
$$;

CREATE OR REPLACE FUNCTION "public"."complete_signup_profile"("p_name" "text", "p_username" "text", "p_phone" "text", "p_email" "text", "p_region" "text", "p_school_type" "text", "p_school_name" "text", "p_member_type" "text", "p_terms_service_agreed" boolean, "p_privacy_required_agreed" boolean, "p_identity_required_agreed" boolean, "p_privacy_optional_agreed" boolean, "p_marketing_agreed" boolean, "p_ads_agreed" boolean, "p_guardian_phone" "text" DEFAULT NULL::"text", "p_guardian_consent" boolean DEFAULT false, "p_identity_request_id" "text" DEFAULT NULL::"text", "p_birth_date" "date" DEFAULT NULL::"date", "p_gender" "text" DEFAULT NULL::"text", "p_org_code" "text" DEFAULT NULL::"text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $_$
declare
  v_user_id        uuid;
  v_name           text;
  v_username       text;
  v_phone          text;
  v_phone_digits   text;
  v_pv_id          uuid;
  v_email          text;
  v_region         text;
  v_school_type    text;
  v_school_name    text;
  v_member_type    text;
  v_link_code      text;
  v_guardian_phone        text;
  v_guardian_phone_digits text;
  v_identity_rid   text;
  v_iv_id          uuid;
  v_iv_purpose     text;
  v_iv_under14     boolean;
  v_iv_mobile      text;
  v_under14        boolean := false;
  v_birth_date     date;
  v_gender         text;
  v_org_code_input text;
  v_tenant_id      uuid;
  v_require_tenant boolean;
  v_signup_enabled boolean;
  v_enroll_tenant  uuid;
  v_enroll_grade   text;
  v_enroll_year    smallint;
  v_site_key       text;
  v_time_zone      text;
  v_saved_type     text;
  v_saved_email    text;
begin
  v_user_id := auth.uid();

  if v_user_id is null then
    raise exception 'not_authenticated';
  end if;

  -- ── 가입 on/off 게이트 (2026-09-22, S 가입 차단용) ────────────────
  -- 다른 검증보다 먼저 확인한다 - 꺼져 있으면 이후 어떤 입력도 볼 필요가
  -- 없다. 행이 없으면(설정 자체가 안 심겼으면) false 로 취급해 막는다 -
  -- 폴백으로 열어주지 않는다.
  select ((s.value #>> '{}')::boolean) into v_signup_enabled
    from public.app_settings s where s.key = 'signup_enabled';
  if not coalesce(v_signup_enabled, false) then
    raise exception 'signup_disabled' using errcode = 'WC074';
  end if;

  v_name        := trim(coalesce(p_name, ''));
  v_email       := lower(trim(coalesce(p_email, '')));
  v_username    := lower(trim(coalesce(nullif(p_username, ''), v_email)));
  v_phone       := trim(coalesce(p_phone, ''));
  v_region      := trim(coalesce(p_region, ''));
  v_school_type := trim(coalesce(p_school_type, ''));
  v_school_name := trim(coalesce(p_school_name, ''));
  v_member_type := lower(trim(coalesce(p_member_type, '')));

  v_guardian_phone := trim(coalesce(p_guardian_phone, ''));
  v_identity_rid   := trim(coalesce(p_identity_request_id, ''));

  -- 저장은 입력값 그대로 두고(기존 동작 유지), 조회만 숫자로 정규화한다.
  v_phone_digits := regexp_replace(v_phone, '[^0-9]', '', 'g');

  if v_name = '' then
    raise exception 'name_required';
  end if;

  if v_email = '' then
    raise exception 'email_required';
  end if;

  if v_username = '' then
    v_username := v_email;
  end if;

  if v_member_type = '' then
    raise exception 'member_type_required';
  end if;

  if v_member_type not in ('student', 'parent', 'mentor') then
    raise exception 'invalid_member_type';
  end if;

  -- 사이트 표식(app_settings.site_key): 프로젝트마다 데이터 SQL 로 "winning" 또는 "schoolmentor" 를 심는다.
  -- 스쿨멘토 학생은 /api/signup/school-student(fn_student_signup)로만 가입한다. 이 RPC 로 가입하면
  -- 이메일 인증과 기관별 전화번호 검사를 건너뛰므로 막는다. 표식이 없으면(마이그레이션만 먼저 배포) 막지 않는다.
  select (s.value #>> '{}') into v_site_key from public.app_settings s where s.key = 'site_key';
  if v_site_key = 'schoolmentor' and v_member_type = 'student' then
    raise exception 'student_signup_not_allowed' using errcode = 'WC107';
  end if;

  -- 같은 계정의 동시 호출을 줄 세운다(fn_student_signup 과 같은 잠금).
  perform pg_advisory_xact_lock(hashtext(v_user_id::text));

  -- 가입을 마친 계정(member_type 있음)의 재호출은 인증을 확인하거나 소비하기 전에 끝낸다. 같은 유형이면 아무것도 쓰지 않고
  -- 저장된 값으로 첫 호출과 같은 모양을 돌려주고, 다른 유형(유형 갈아타기)은 막는다.
  select pr.member_type, pr.email into v_saved_type, v_saved_email
    from public.profiles pr where pr.id = v_user_id for update;
  if v_saved_type is not null then
    if v_saved_type is distinct from v_member_type then
      raise exception 'member_type_locked' using errcode = 'WC102';
    end if;

    -- 쓰지 않으므로 연결코드는 새로 발급하지 않는다(살아 있는 코드가 없으면 null).
    if v_saved_type = 'student' then
      select code into v_link_code
        from public.student_link_codes
       where student_id = v_user_id
         and is_active;
    end if;

    return jsonb_build_object(
      'ok', true,
      'id', v_user_id,
      'email', v_saved_email,
      'member_type', v_saved_type,
      'under14', exists (
        select 1 from public.identity_verifications iv
         where iv.user_id = v_user_id and iv.purpose = 'under14_guardian' and iv.consumed_at is not null
      ),
      'link_code', v_link_code
    );
  end if;

  -- 지역,재학 구분은 학생에게만 필수([13]).
  if v_member_type = 'student' and v_region = '' then
    raise exception 'region_required';
  end if;

  if v_member_type = 'student' and v_school_type = '' then
    raise exception 'school_type_required';
  end if;

  if coalesce(p_terms_service_agreed, false) is not true then
    raise exception 'terms_service_required';
  end if;

  if coalesce(p_privacy_required_agreed, false) is not true then
    raise exception 'privacy_required';
  end if;

  -- 본인 인증 정보 수집 동의는 학생 약관에만 있는 항목이다.
  if v_member_type = 'student'
     and coalesce(p_identity_required_agreed, false) is not true then
    raise exception 'identity_required';
  end if;

  -- ── 생년월일,성별 (QA 2026-08-22) ──────────────────────────────
  -- 입력값을 그대로 정규화,검증한다. 14세 미만 흐름도 이 값을 쓴다(PASS 값은 법정대리인의 것이라 덮지 않는다).
  -- 14세 미만은 성별을 보내지 않으며, 생년월일은 아래 본인확인 블록이 필수로 확인한다.
  v_birth_date := p_birth_date;
  v_gender     := nullif(trim(coalesce(p_gender, '')), '');

  -- 회원 시간대: 브라우저가 Auth 메타데이터에 실어 보낸 값. 없거나 틀리면 거절한다(기본값 없음).
  -- 만 나이 검증이 먼저 쓰므로 여기서 정한다. 충돌 갱신(재호출, dev 의 handle_new_user 가 먼저 만든 행)은 time_zone 을 건드리지 않는다.
  v_time_zone := public.fn_signup_time_zone(v_user_id);
  if v_time_zone is null then
    raise exception 'time_zone_required';
  end if;

  -- ── 소속 코드 (2026-09-22, tenants 전환) ────────────────────────
  -- p_org_code 는 이제 8자 tenant 코드다(fn_generate_tenant_code 출력 형식).
  -- 값이 있으면 fn_resolve_tenant_code 가 정규화,조회,레이트리밋(WC068)을
  -- 하고, 못 찾으면 실패 기록을 남긴 뒤 NULL 을 돌려준다(raise 하지 않음 -
  -- 그래야 기록 insert 가 이 가입 트랜잭션과 함께 커밋된다). 소속이
  -- 필수(require_tenant_on_signup)가 아니면 잘못된 코드는 조용히 무시하고
  -- (선택 입력이라 오타로 가입 자체를 막지 않는다), 필수면 아래에서 WC073.
  v_org_code_input := trim(coalesce(p_org_code, ''));
  if v_org_code_input <> '' then
    v_tenant_id := public.fn_resolve_tenant_code(v_org_code_input);
  end if;

  -- jsonb 를 안전하게 boolean 으로 - #>>'{}' 는 스칼라 jsonb(true/false 이든
  -- 문자열 "true" 이든) 를 text 로 뽑는다. value::text::boolean 은 값이
  -- json 문자열 '"true"' 로 저장되면 22P02 로 터져 가입 전체를 막는다.
  select ((s.value #>> '{}')::boolean) into v_require_tenant
    from public.app_settings s
   where s.key = 'require_tenant_on_signup';

  if coalesce(v_require_tenant, false) and v_tenant_id is null then
    raise exception 'tenant_required' using errcode = 'WC073';
  end if;

  if v_gender is not null and v_gender not in ('남', '여') then
    raise exception 'invalid_gender';
  end if;

  -- ── 법정대리인 본인확인 (만 14세 미만) ──────────────────────────
  if v_identity_rid <> '' then
    select id, purpose, is_under14, mobile
      into v_iv_id, v_iv_purpose, v_iv_under14, v_iv_mobile
    from public.identity_verifications
    where request_id = v_identity_rid
      and status = 'verified'
      and consumed_at is null
      and verified_at > now() - interval '30 minutes'
    limit 1;

    if v_iv_id is null then
      raise exception 'identity_not_verified';
    end if;

    if v_iv_purpose is distinct from 'under14_guardian' then
      raise exception 'identity_purpose_mismatch';
    end if;

    -- 법정대리인 본인확인은 학생 가입에만 쓴다. 학부모나 멘토가 보내면 목적이 맞지 않는 인증이다.
    if v_member_type <> 'student' then
      raise exception 'identity_purpose_mismatch';
    end if;

    -- 법정대리인이 만 14세 미만이면 대리인이 될 수 없다.
    if coalesce(v_iv_under14, false) then
      raise exception 'guardian_age';
    end if;

    v_under14 := true;

    -- PASS 는 법정대리인(성인)의 본인확인이다. 학생의 생년월일과 성별은 폼 값(p_birth_date, p_gender)을 그대로 쓰고
    -- PASS 값으로 덮지 않는다(덮으면 성인의 생일이 학생 프로필에 들어가 fn_student_can_pay_alone 이 열린다).
    -- 생년월일은 이 가입 경로에서도 필수다. 폼이 보내지 않으면 가입을 거절한다(생년월일 없는 학생을 만들지 않는다).
    -- 성별은 이 화면이 보내지 않으므로 요구하지 않는다.
    if v_birth_date is null then
      raise exception 'birth_date_required';
    end if;

    -- 오늘(회원 시간대) 이후의 날짜는 생년월일이 아니다(트리거의 WC159 와 같은 기준).
    if v_birth_date >= public.fn_local_date(now(), v_time_zone) then
      raise exception 'birth_date_not_past';
    end if;

    -- 법정대리인이 가입시키는 학생은 만 14세 미만이다. 성인 날짜를 보내 본인 결제를 여는 길을 막는다(나이는 회원 시간대의 오늘로 센다).
    if public.fn_age_14_reached(v_birth_date, public.fn_local_date(now(), v_time_zone)) then
      raise exception 'birth_date_not_under14';
    end if;

    -- 법정대리인(학부모) 번호도 PASS 콜백이 저장한 mobile_no가 정본이다 - 있으면
    -- 폼 입력값(p_guardian_phone)을 무시하고 덮어쓴다. 없으면 입력값을 그대로 쓴다.
    v_guardian_phone := coalesce(
      nullif(regexp_replace(coalesce(v_iv_mobile, ''), '[^0-9]', '', 'g'), ''),
      v_guardian_phone
    );
  end if;

  v_guardian_phone_digits := regexp_replace(v_guardian_phone, '[^0-9]', '', 'g');

  -- 표기 정규화 - profiles.phone은 사용자가 입력한 형식(예: 010-1234-5678)을 그대로
  -- 저장하는 관행이라, guardian_phone도 저장 직전에 같은 하이픈 형식으로 맞춘다. PASS
  -- mobile_no(하이픈 없는 숫자열)와 폼 입력값(하이픈 유무가 제각각) 둘 다 위에서 이미
  -- v_guardian_phone에 합쳐졌으므로 여기 한 곳에서만 처리하면 된다. 인증 조회,중복
  -- 비교는 계속 v_guardian_phone_digits(숫자만)를 쓴다.
  v_guardian_phone := case
    when v_guardian_phone_digits = '' then ''
    when length(v_guardian_phone_digits) = 11 then
      substr(v_guardian_phone_digits, 1, 3) || '-' || substr(v_guardian_phone_digits, 4, 4) || '-' || substr(v_guardian_phone_digits, 8, 4)
    when length(v_guardian_phone_digits) = 10 then
      substr(v_guardian_phone_digits, 1, 3) || '-' || substr(v_guardian_phone_digits, 4, 3) || '-' || substr(v_guardian_phone_digits, 7, 4)
    else v_guardian_phone
  end;

  if v_under14 then
    if v_guardian_phone = '' then
      raise exception 'guardian_phone_required';
    end if;

    if coalesce(p_guardian_consent, false) is not true then
      raise exception 'guardian_consent_required';
    end if;
  end if;

  -- 14세 이상 학생,학부모는 생년월일,성별이 필수다(멘토는 가입 화면이 아직 없어 제외).
  if not v_under14 and v_member_type in ('student', 'parent') then
    if v_birth_date is null then
      raise exception 'birth_date_required';
    end if;

    if v_gender is null then
      raise exception 'gender_required';
    end if;

    -- 만 14세 미만 학생은 법정대리인 본인확인으로만 가입한다(fn_student_signup 과 같은 규칙, 나이는 회원 시간대의 오늘로 센다).
    if v_member_type = 'student'
       and not public.fn_age_14_reached(v_birth_date, public.fn_local_date(now(), v_time_zone)) then
      raise exception 'identity_not_verified';
    end if;
  end if;

  -- 학생은 본인 명의 번호 또는 학부모 번호 중 하나가 있어야 한다("학생 명의의
  -- 핸드폰이 없어요" 체크 시 phone을 비우고 guardian_phone을 채워 보낸다).
  -- 14세 미만은 위 guardian_phone_required가 이미 걸러내므로 여기는 14세 이상
  -- 학생이 phone도 guardian_phone도 안 보낸 경우를 막는 안전망이다.
  if v_member_type = 'student'
     and v_phone_digits = ''
     and v_guardian_phone_digits = '' then
    raise exception 'phone_or_guardian_required';
  end if;

  -- ── 휴대폰 인증 확인 (본인 번호) ─────────────────────────────────
  -- purpose는 가입 목적으로 발송된 것만 인정한다(find_account/reset_password 등
  -- 다른 목적 인증을 가입에 재사용하지 못하게). TTL은 30분 to 10분으로 단축한다.
  if v_phone_digits <> '' then
    select id into v_pv_id
    from public.phone_verifications
    where phone = v_phone_digits
      and purpose in ('signup', 'parent_signup')
      and verified_at is not null
      and consumed_at is null
      and verified_at > now() - interval '10 minutes'
    order by verified_at desc
    limit 1;
  end if;

  -- ── 휴대폰 인증 확인 (학부모 번호 - 14세 이상 학생이 본인 번호 대신 보낸 경우) ──
  -- 본인 번호를 비우고 학부모 번호를 보낸 14세 이상 학생만 해당한다. 14세 미만은
  -- PASS 본인확인으로 이미 검증된 번호라 별도 인증이 필요 없다.
  if v_member_type = 'student'
     and not v_under14
     and v_phone_digits = ''
     and v_guardian_phone_digits <> '' then
    select id into v_pv_id
    from public.phone_verifications
    where phone = v_guardian_phone_digits
      and purpose = 'guardian_signup'
      and verified_at is not null
      and consumed_at is null
      and verified_at > now() - interval '10 minutes'
    order by verified_at desc
    limit 1;

    if v_pv_id is null then
      raise exception 'guardian_phone_not_verified';
    end if;
  end if;

  -- [15]: 학생도 포함. 멘토는 가입 화면이 생길 때 추가한다.
  -- 만 14세 미만이 본인 번호를 비운 경우만 면제한다(위 (3)-c 주석). 14세 이상
  -- 학생이 학부모 번호 경로를 탄 경우는 바로 위 블록에서 이미 v_pv_id를 채웠거나
  -- guardian_phone_not_verified로 걸러졌으므로 여기서 추가로 막을 필요가 없다.
  if v_member_type in ('parent', 'student')
     and v_pv_id is null
     and not (v_under14 and v_phone_digits = '') then
    raise exception 'phone_not_verified';
  end if;

  if exists (
    select 1
    from public.profiles
    where lower(trim(email)) = v_email
      and id <> v_user_id
  ) then
    raise exception 'duplicate_email';
  end if;

  -- ── [16] 전화번호 중복 ──────────────────────────────────────────
  -- guardian_phone은 검사하지 않는다(학부모 본인 계정 번호,형제 공유가 정상).
  if v_phone_digits <> '' and exists (
    select 1
    from public.profiles
    where id <> v_user_id
      and member_type is not null
      and regexp_replace(coalesce(phone, ''), '[^0-9]', '', 'g') = v_phone_digits
  ) then
    raise exception 'duplicate_phone';
  end if;

  -- fn_profiles_lock_tenant(20260922) 게이트를 통과시킨다 - 아래 INSERT ... ON CONFLICT DO UPDATE 는
  -- 행이 이미 있으면(dev 의 handle_new_user) UPDATE 경로를 탄다. 여기까지 온 계정은 member_type 이 없다(위에서 끝냈다).
  perform set_config('app.tenant_set_via_rpc', '1', true);
  perform set_config('app.member_type_set_via_rpc', 'on', true);

  insert into public.profiles (
    id, name, username, phone, email, region,
    school_type, school_name, member_type, role,
    terms_service_agreed, privacy_required_agreed, privacy_optional_agreed,
    marketing_agreed, ads_agreed, guardian_phone, guardian_consent,
    birth_date, gender, tenant_id, time_zone, updated_at
  )
  values (
    v_user_id, v_name, v_username, nullif(v_phone, ''), v_email, nullif(v_region, ''),
    nullif(v_school_type, ''), nullif(v_school_name, ''), v_member_type, 'user',
    coalesce(p_terms_service_agreed, false),
    coalesce(p_privacy_required_agreed, false),
    coalesce(p_privacy_optional_agreed, false),
    coalesce(p_marketing_agreed, false),
    coalesce(p_ads_agreed, false),
    nullif(v_guardian_phone, ''),
    coalesce(p_guardian_consent, false),
    v_birth_date, v_gender, v_tenant_id, v_time_zone,
    now()
  )
  on conflict (id) do update
  set
    name                    = excluded.name,
    username                = excluded.username,
    phone                   = excluded.phone,
    email                   = excluded.email,
    region                  = excluded.region,
    school_type             = excluded.school_type,
    school_name             = excluded.school_name,
    member_type             = excluded.member_type,
    role                    = coalesce(public.profiles.role, 'user'),
    terms_service_agreed    = excluded.terms_service_agreed,
    privacy_required_agreed = excluded.privacy_required_agreed,
    privacy_optional_agreed = excluded.privacy_optional_agreed,
    marketing_agreed        = excluded.marketing_agreed,
    ads_agreed              = excluded.ads_agreed,
    -- 재호출로 이미 채운 법정대리인 정보를 빈 값이 덮지 않게 한다.
    guardian_phone          = coalesce(excluded.guardian_phone, public.profiles.guardian_phone),
    guardian_consent        = excluded.guardian_consent or coalesce(public.profiles.guardian_consent, false),
    -- 생년월일,성별,소속도 같은 원칙 - 재호출(예: 재시도)로 이번엔 비어 온 값이
    -- 이전에 채워진 값을 지우지 않게 한다.
    birth_date              = coalesce(excluded.birth_date, public.profiles.birth_date),
    gender                  = coalesce(excluded.gender, public.profiles.gender),
    tenant_id               = coalesce(excluded.tenant_id, public.profiles.tenant_id),
    updated_at              = now();

  -- 인증 기록을 소비 처리한다. 같은 인증으로 두 번 가입할 수 없게 한다.
  if v_pv_id is not null then
    update public.phone_verifications
    set consumed_at = now()
    where id = v_pv_id;
  end if;

  -- 본인확인도 같은 원칙으로 소비하고, 이제서야 생긴 계정과 잇는다.
  -- user_id를 여기서 채우는 이유는 가입 전 인증이라 그 시점엔 계정이 없어서다([11]).
  if v_iv_id is not null then
    update public.identity_verifications
    set consumed_at = now(),
        user_id     = v_user_id
    where id = v_iv_id;
  end if;

  -- 약관 동의 이력 (버전 단위).
  insert into public.user_term_agreements (user_id, term_id, agreed)
  select
    v_user_id,
    t.id,
    case
      when t.code ~ '_identity$'                        then coalesce(p_identity_required_agreed, false)
      when t.profile_column = 'terms_service_agreed'    then coalesce(p_terms_service_agreed, false)
      when t.profile_column = 'privacy_required_agreed' then coalesce(p_privacy_required_agreed, false)
      when t.profile_column = 'marketing_agreed'        then coalesce(p_marketing_agreed, false)
      when t.profile_column = 'ads_agreed'              then coalesce(p_ads_agreed, false)
      else false
    end
  from public.terms t
  where t.is_active
    and t.audience in (v_member_type, 'common')
  on conflict (user_id, term_id) do update
  set agreed    = excluded.agreed,
      agreed_at = now();

  -- 학생 연결코드: 없을 때만 발급한다(재호출로 코드가 회전하면 안 된다).
  if v_member_type = 'student' then
    select code into v_link_code
    from public.student_link_codes
    where student_id = v_user_id
      and is_active;

    if v_link_code is null then
      v_link_code := public.issue_student_link_code(v_user_id);
    end if;
  end if;

  -- 위닝 가입 학생도 스쿨멘토 선생님 화면이 읽는 학적(student_enrollments)을 갖는다.
  -- 소속은 방금 저장한 profiles.tenant_id 로 본다(재호출에서 기존 소속이 유지될 수 있다).
  -- 학급과 번호는 없이 만들고, 학년은 student_profiles.grade 가 중1~고3 일 때만 쓴다.
  -- 그 기관의 올해 학적이 이미 있으면(재호출) 건드리지 않고, 올해 학적이 다른 기관에 있으면 WC100 으로 막아 소속과 학적이 갈라지지 않게 한다.
  -- 사이트 표식이 "winning" 일 때만 만든다(표식이 없으면 이전처럼 소속만 정한다).
  if v_member_type = 'student' and v_site_key = 'winning' then
    select pr.tenant_id into v_enroll_tenant from public.profiles pr where pr.id = v_user_id;

    if v_enroll_tenant is not null then
      select t.school_year into v_enroll_year from public.tenants t where t.id = v_enroll_tenant;

      if exists (
        select 1 from public.student_enrollments e
         where e.student_id = v_user_id and e.school_year = v_enroll_year and e.tenant_id <> v_enroll_tenant
      ) then
        raise exception 'other_tenant_enrollment' using errcode = 'WC100';
      end if;
    end if;

    if v_enroll_tenant is not null and not exists (
      select 1 from public.student_enrollments e
       where e.student_id = v_user_id and e.school_year = v_enroll_year and e.tenant_id = v_enroll_tenant
    ) then
      select sp.grade into v_enroll_grade from public.student_profiles sp where sp.profile_id = v_user_id;
      v_enroll_grade := case
        when v_enroll_grade = any (array['중1', '중2', '중3', '고1', '고2', '고3']) then v_enroll_grade
      end;
      perform public.fn_enrollment_join(v_user_id, v_enroll_tenant, v_enroll_grade, null, null, null);
    end if;
  end if;

  return jsonb_build_object(
    'ok', true,
    'id', v_user_id,
    'email', v_email,
    'member_type', v_member_type,
    'under14', v_under14,
    'link_code', v_link_code   -- 학생이 아니면 null
  );
end;
$_$;

CREATE OR REPLACE FUNCTION "public"."fn_student_signup"("p_user_id" "uuid", "p_username" "text", "p_name" "text", "p_email" "text", "p_phone" "text", "p_birth_date" "date", "p_gender" "text", "p_tenant_id" "uuid", "p_grade" "text", "p_group_name" "text", "p_class_name" "text", "p_number" smallint, "p_guardian_name" "text", "p_guardian_phone" "text", "p_guardian_relation" "text", "p_guardian_consent" boolean, "p_identity_request_id" "text", "p_agree_service" boolean, "p_agree_privacy" boolean, "p_agree_marketing" boolean, "p_agree_privacy_additional" boolean DEFAULT false, "p_agree_db_transfer" boolean DEFAULT NULL) RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_email text;
  v_email_confirmed_at timestamptz;
  v_phone text := btrim(coalesce(p_phone, ''));
  v_gender text := nullif(btrim(coalesce(p_gender, '')), '');
  v_phone_digits text;
  v_tenant public.tenants;
  v_pv_id uuid;
  v_gpv_id uuid;
  v_guardian_phone text := btrim(coalesce(p_guardian_phone, ''));
  v_guardian_digits text;
  v_guardian_relation text := nullif(btrim(coalesce(p_guardian_relation, '')), '');
  v_link_code text;
  v_signup_enabled boolean;
  v_member_type text;
  v_birth_date date := p_birth_date;
  v_identity_rid text := btrim(coalesce(p_identity_request_id, ''));
  v_iv_id uuid;
  v_iv_purpose text;
  v_iv_under14 boolean;
  v_iv_mobile text;
  v_under14 boolean := false;
  v_constraint text;
  v_time_zone text;
begin
  -- 같은 계정의 동시 호출을 가장 먼저 줄 세운다. 두 번째 호출은 첫 호출이 끝난 뒤 아래 already_signed_up 에 걸린다.
  perform pg_advisory_xact_lock(hashtext(p_user_id::text));

  -- 가입 on/off 게이트(complete_signup_profile 과 같다). 설정 행이 없으면 닫는다(폴백으로 열지 않는다).
  select ((s.value #>> '{}')::boolean) into v_signup_enabled
    from public.app_settings s where s.key = 'signup_enabled';
  if not coalesce(v_signup_enabled, false) then
    raise exception 'signup_disabled' using errcode = 'WC074';
  end if;

  -- 이메일은 인증 코드를 마친 auth 계정의 것만 쓴다. p_email 과 p_username 은 받기만 하고 무시한다(옛 호출과의 호환).
  select lower(btrim(coalesce(u.email, ''))), u.email_confirmed_at
    into v_email, v_email_confirmed_at
    from auth.users u where u.id = p_user_id;
  if not found then
    raise exception 'user_not_found';
  end if;
  if v_email_confirmed_at is null then
    raise exception 'email_not_verified';
  end if;

  -- 같은 계정의 동시 호출을 줄 세우고, 이미 가입을 끝낸 계정은 다시 쓰지 못하게 한다.
  select pr.member_type into v_member_type from public.profiles pr where pr.id = p_user_id for update;
  if v_member_type is not null then
    raise exception 'already_signed_up';
  end if;

  -- 회원 시간대: 브라우저가 Auth 메타데이터에 실어 보낸 값. 없거나 틀리면 거절한다(기본값 없음).
  v_time_zone := public.fn_signup_time_zone(p_user_id);
  if v_time_zone is null then
    raise exception 'time_zone_required';
  end if;

  if v_name = '' then
    raise exception 'name_required';
  end if;
  if v_email = '' then
    raise exception 'email_required';
  end if;
  if nullif(btrim(coalesce(p_grade, '')), '') is null then
    raise exception 'grade_required';
  end if;
  if coalesce(p_agree_service, false) is not true then
    raise exception 'terms_service_required';
  end if;
  if coalesce(p_agree_privacy, false) is not true then
    raise exception 'privacy_required';
  end if;

  if v_gender is not null and v_gender not in ('남', '여') then
    raise exception 'invalid_gender';
  end if;

  -- 만 14세 미만: PASS 본인확인(under14_guardian)은 법정대리인(성인)의 것이다. 학생의 생년월일과 성별은 폼 값을 그대로 쓰고,
  -- PASS 에서는 학부모 번호만 받는다. 행을 잠가 같은 본인확인으로 두 계정이 만들어지지 않게 한다.
  if v_identity_rid <> '' then
    select iv.id, iv.purpose, iv.is_under14, iv.mobile
      into v_iv_id, v_iv_purpose, v_iv_under14, v_iv_mobile
      from public.identity_verifications iv
     where iv.request_id = v_identity_rid
       and iv.status = 'verified'
       and iv.consumed_at is null
       and iv.verified_at > now() - interval '30 minutes'
     limit 1
       for update;

    if v_iv_id is null then
      raise exception 'identity_not_verified';
    end if;
    if v_iv_purpose is distinct from 'under14_guardian' then
      raise exception 'identity_purpose_mismatch';
    end if;
    -- 법정대리인이 만 14세 미만이면 대리인이 될 수 없다.
    if coalesce(v_iv_under14, false) then
      raise exception 'guardian_age';
    end if;

    v_under14 := true;
    v_guardian_phone := coalesce(nullif(regexp_replace(coalesce(v_iv_mobile, ''), '[^0-9]', '', 'g'), ''), v_guardian_phone);
  end if;

  -- 생년월일과 성별은 14세 미만도 필수다.
  if v_birth_date is null then
    raise exception 'birth_date_required';
  end if;
  if v_gender is null then
    raise exception 'gender_required';
  end if;
  -- 만 14세는 생일 당일부터이고 오늘은 회원 시간대로 센다. 본인확인이 없는 가입은 만 14세 이상만,
  -- 법정대리인 본인확인 가입은 만 14세 미만만 받는다(complete_signup_profile 과 같은 규칙).
  if v_under14 then
    if v_birth_date >= public.fn_local_date(now(), v_time_zone) then
      raise exception 'birth_date_not_past';
    end if;
    if public.fn_age_14_reached(v_birth_date, public.fn_local_date(now(), v_time_zone)) then
      raise exception 'birth_date_not_under14';
    end if;
  elsif not public.fn_age_14_reached(v_birth_date, public.fn_local_date(now(), v_time_zone)) then
    raise exception 'identity_not_verified';
  end if;

  if exists (select 1 from public.profiles pr where lower(btrim(pr.email)) = v_email and pr.id <> p_user_id) then
    raise exception 'duplicate_email';
  end if;

  -- 본인 번호는 14세 이상 필수, 14세 미만은 선택이다(결정 72).
  v_phone_digits := regexp_replace(v_phone, '[^0-9]', '', 'g');
  if v_phone_digits = '' and not v_under14 then
    raise exception 'phone_required';
  end if;

  if v_guardian_relation is not null and v_guardian_relation not in ('아버지', '어머니', '기타') then
    raise exception 'invalid_guardian_relation';
  end if;

  -- 학부모 번호 표기를 complete_signup_profile 과 같은 하이픈 형식으로 맞춘다(아이디 찾기가 같은 열을 읽는다).
  v_guardian_digits := regexp_replace(v_guardian_phone, '[^0-9]', '', 'g');
  v_guardian_phone := case
    when v_guardian_digits = '' then ''
    when length(v_guardian_digits) = 11 then
      substr(v_guardian_digits, 1, 3) || '-' || substr(v_guardian_digits, 4, 4) || '-' || substr(v_guardian_digits, 8, 4)
    when length(v_guardian_digits) = 10 then
      substr(v_guardian_digits, 1, 3) || '-' || substr(v_guardian_digits, 4, 3) || '-' || substr(v_guardian_digits, 7, 4)
    else v_guardian_phone
  end;

  if v_under14 then
    if v_guardian_digits = '' then
      raise exception 'guardian_phone_required';
    end if;
    if coalesce(p_guardian_consent, false) is not true then
      raise exception 'guardian_consent_required';
    end if;
  end if;

  -- 소속: 코드를 모르면 null 로 보내 기타 기관에 둔다. 기타 기관은 반과 번호를 받지 않는다(결정 r4).
  if p_tenant_id is null then
    select * into v_tenant from public.tenants t where t.is_catch_all;
  else
    select * into v_tenant from public.tenants t where t.id = p_tenant_id;
  end if;
  if v_tenant.id is null then
    raise exception 'tenant_not_found' using errcode = 'WC097';
  end if;

  -- 본인 번호 문자 인증(가입 목적, 10분 안, 아직 안 쓴 것). 행 잠금 아래에서 소비한다.
  if v_phone_digits <> '' then
    select v.id into v_pv_id
      from public.phone_verifications v
     where v.phone = v_phone_digits
       and v.purpose = 'signup'
       and v.verified_at is not null
       and v.consumed_at is null
       and v.verified_at > now() - interval '10 minutes'
     order by v.verified_at desc
     limit 1
       for update;

    if v_pv_id is null then
      raise exception 'phone_not_verified';
    end if;
  end if;

  -- 14세 이상이 학부모 번호를 넣었으면 학부모 문자 인증(guardian_signup)도 같은 규칙으로 확인한다.
  -- 14세 미만의 학부모 번호는 PASS 로 이미 확인됐다. 학부모 번호는 유일성 검사를 하지 않는다(형제 공유).
  if v_guardian_digits <> '' and not v_under14 then
    select v.id into v_gpv_id
      from public.phone_verifications v
     where v.phone = v_guardian_digits
       and v.purpose = 'guardian_signup'
       and v.verified_at is not null
       and v.consumed_at is null
       and v.verified_at > now() - interval '10 minutes'
     order by v.verified_at desc
     limit 1
       for update;
    if v_gpv_id is null then
      raise exception 'guardian_phone_not_verified';
    end if;
  end if;

  -- 번호 유일성은 기관 안에서만 본다(profiles_tenant_phone_unique_idx 와 같은 기준). 동시 가입은 아래 unique_violation 이 받는다.
  if v_phone_digits <> '' and exists (
    select 1 from public.profiles pr
     where pr.id <> p_user_id
       and pr.member_type is not null
       and pr.tenant_id = v_tenant.id
       and regexp_replace(coalesce(pr.phone, ''), '[^0-9]', '', 'g') = v_phone_digits
  ) then
    raise exception 'phone_taken' using errcode = 'WC096';
  end if;

  perform set_config('app.tenant_set_via_rpc', '1', true);

  -- 동시 가입이 사전 검사를 같이 통과해도 유일 인덱스가 하나만 통과시킨다. 어느 인덱스인지에 따라 오류를 나눈다.
  begin
    insert into public.profiles (
      id, name, username, phone, email, school_name, member_type, role,
      terms_service_agreed, privacy_required_agreed, marketing_agreed, privacy_optional_agreed,
      birth_date, gender, tenant_id, time_zone, updated_at,
      guardian_name, guardian_phone, guardian_relation, guardian_consent, guardian_phone_verified_at
    ) values (
      p_user_id, v_name, null, nullif(v_phone, ''), v_email,
      case when v_tenant.org_type = '학교' then v_tenant.name end, 'student', 'user',
      coalesce(p_agree_service, false), coalesce(p_agree_privacy, false), coalesce(p_agree_marketing, false),
      coalesce(p_agree_privacy_additional, false),
      v_birth_date, v_gender, v_tenant.id, v_time_zone, now(),
      nullif(btrim(coalesce(p_guardian_name, '')), ''), nullif(v_guardian_phone, ''), v_guardian_relation,
      coalesce(p_guardian_consent, false), case when v_gpv_id is not null then now() end
    )
    on conflict (id) do update set
      name = excluded.name, username = excluded.username, phone = excluded.phone, email = excluded.email,
      school_name = excluded.school_name, member_type = excluded.member_type,
      terms_service_agreed = excluded.terms_service_agreed,
      privacy_required_agreed = excluded.privacy_required_agreed,
      marketing_agreed = excluded.marketing_agreed,
      privacy_optional_agreed = excluded.privacy_optional_agreed,
      birth_date = excluded.birth_date, gender = excluded.gender, tenant_id = excluded.tenant_id,
      guardian_name = excluded.guardian_name, guardian_phone = excluded.guardian_phone,
      guardian_relation = excluded.guardian_relation, guardian_consent = excluded.guardian_consent,
      guardian_phone_verified_at = excluded.guardian_phone_verified_at,
      updated_at = now();
  exception when unique_violation then
    get stacked diagnostics v_constraint = constraint_name;
    if v_constraint = 'profiles_tenant_phone_unique_idx' then
      raise exception 'phone_taken' using errcode = 'WC096';
    elsif v_constraint = 'profiles_email_unique_idx' then
      raise exception 'duplicate_email';
    end if;
    raise;
  end;

  update public.phone_verifications set consumed_at = now()
   where id in (v_pv_id, v_gpv_id) and consumed_at is null;

  -- 본인확인도 같은 원칙으로 소비하고 새 계정과 잇는다(가입 전 인증이라 그 시점엔 계정이 없었다).
  if v_iv_id is not null then
    update public.identity_verifications set consumed_at = now(), user_id = p_user_id where id = v_iv_id;
  end if;

  insert into public.student_profiles (profile_id, grade) values (p_user_id, p_grade)
  on conflict (profile_id) do update set grade = excluded.grade, updated_at = now();

  insert into public.user_term_agreements (user_id, term_id, agreed)
  select p_user_id, t.id,
    case t.code
      when 'student_service' then coalesce(p_agree_service, false)
      when 'student_privacy' then coalesce(p_agree_privacy, false)
      when 'student_identity' then coalesce(p_agree_privacy, false)
      when 'student_marketing' then coalesce(p_agree_marketing, false)
      when 'privacy_additional' then coalesce(p_agree_privacy_additional, false)
    end
    from public.terms t
   where t.is_active
     and t.code in ('student_service', 'student_privacy', 'student_identity', 'student_marketing', 'privacy_additional')
  on conflict (user_id, term_id) do update set agreed = excluded.agreed, agreed_at = now();

  v_link_code := public.issue_student_link_code(p_user_id);

  perform public.fn_enrollment_join(
    p_user_id, v_tenant.id, p_grade,
    case when v_tenant.is_catch_all then null else p_group_name end,
    case when v_tenant.is_catch_all then null else p_class_name end,
    case when v_tenant.is_catch_all then null else p_number end);

  return jsonb_build_object(
    'ok', true,
    'id', p_user_id,
    'email', v_email,
    'under14', v_under14,
    'tenant_id', v_tenant.id,
    'tenant_name', v_tenant.name,
    'link_code', v_link_code
  );
end;
$$;

CREATE OR REPLACE FUNCTION "public"."fn_teacher_attach_account"("p_teacher_id" "uuid", "p_profile_id" "uuid", "p_login_id" "text", "p_temp_hash" "text") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_t public.teachers;
begin
  select * into v_t from public.teachers where id = p_teacher_id and deleted_at is null for update;
  if not found then
    raise exception 'teacher not found' using errcode = 'WC088';
  end if;
  if v_t.login_id is distinct from p_login_id
     or (v_t.profile_id is not null and v_t.profile_id <> p_profile_id) then
    raise exception 'teacher account mismatch' using errcode = 'WC089';
  end if;
  if v_t.password_set_at is not null then
    raise exception 'password already set' using errcode = 'WC090';
  end if;

  -- 재발급은 있는 행을 고친다. INSERT ... ON CONFLICT 는 충돌 판정 전에 NOT NULL 을 보므로 시간대 없이 쓸 수 없다.
  update public.profiles
     set role = 'user', member_type = 'teacher', username = p_login_id,
         tenant_id = v_t.tenant_id, name = v_t.name, email = null, phone = null,
         updated_at = now()
   where id = p_profile_id;
  if not found then
    -- 새 교사 프로필은 소속 기관의 시간대를 받는다. 기관 행에 값이 없으면 NOT NULL 로 실패한다.
    insert into public.profiles (id, role, member_type, username, tenant_id, name, time_zone)
    values (p_profile_id, 'user', 'teacher', p_login_id, v_t.tenant_id, v_t.name,
            (select time_zone from public.tenants where id = v_t.tenant_id));
  end if;

  update public.teachers
     set profile_id = p_profile_id,
         temp_password_hash = p_temp_hash,
         temp_password_issued_at = now(),
         must_change_password = true,
         -- 재발급(계정이 이미 붙은 교사)은 Auth 비밀번호를 바꿀 때까지 fn_teacher_reissue_claim 을 유지한다.
         issue_claimed_at = case when v_t.profile_id is null then null else v_t.issue_claimed_at end
   where id = p_teacher_id;
end;
$$;
