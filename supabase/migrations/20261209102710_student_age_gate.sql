-- 학생 결제 나이 확인: 만 14세 미만 학생과 생년월일이 없는 학생은 본인 명의로 결제하지 못한다.
-- 근거: docs/현황/parent-student-payment/decisions.md "(2) 학생 결제" (2)-1. 만 14세는 생일 당일부터이고, 나이는 학생에게 저장된 시간대(profiles.time_zone)의 오늘로 센다.

-- 만 14세가 됐는가. 생일 당일부터이고, 2월 29일생은 평년에 3월 1일부터다(민법 제160조 제3항).
-- 생일 + 14년 은 윤년 생일을 평년 2월 28일로 당겨 하루 일찍 열리므로, 기준일 - 14년 이 생일 이후가 아닌지로 비교한다.
create or replace function public.fn_age_14_reached(p_birth date, p_on date)
returns boolean
language sql
immutable
set search_path to 'public', 'pg_temp'
as $$
  select p_birth <= (p_on - interval '14 years')::date;
$$;

comment on function public.fn_age_14_reached(date, date) is '기준일(p_on)에 만 14세가 됐는가. 생일 당일부터, 2월 29일생은 평년 3월 1일부터. 둘 중 하나가 null 이면 null.';

revoke all on function public.fn_age_14_reached(date, date) from public;
revoke all on function public.fn_age_14_reached(date, date) from anon;
revoke all on function public.fn_age_14_reached(date, date) from authenticated;
grant execute on function public.fn_age_14_reached(date, date) to service_role;

-- 생년월일 첫 입력 규칙을 DB 가 지킨다. profiles 는 본인 행 UPDATE 가 열려 있어 REST 로 바로 고칠 수 있으므로 라우트 검사만으로는 막지 못한다.
-- 비어 있던 생년월일에 값이 들어갈 때, 로그인 세션(관리자 제외)은 학생이어야 하고(WC160), 날짜는 회원 시간대의 오늘보다 앞서야 하고(WC159),
-- 법정대리인 본인확인(under14_guardian)이 있으면 그 확인 날짜에 만 14세 미만이어야 한다(WC161). 이미 값이 있는 변경 잠금은 그대로다.
-- 가입 RPC(complete_signup_profile)는 member_type 게이트(app.member_type_set_via_rpc)를 열어 두므로 이 검사를 건너뛴다(가입 RPC 가 스스로 검증한다).
-- service_role 과 관리자는 20260825093331 의 예외 원칙대로 이 게이트를 타지 않는다.
create or replace function public.fn_profiles_lock_identity_fields()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_verified_at timestamptz;
begin
  if auth.role() = 'authenticated' and not public.is_admin() then
    if old.name is not null and new.name is distinct from old.name then
      raise exception using errcode = 'P0001',
        message = '이름, 생년월일, 성별은 변경할 수 없습니다.';
    end if;

    if old.birth_date is not null and new.birth_date is distinct from old.birth_date then
      raise exception using errcode = 'P0001',
        message = '이름, 생년월일, 성별은 변경할 수 없습니다.';
    end if;

    if old.gender is not null and new.gender is distinct from old.gender then
      raise exception using errcode = 'P0001',
        message = '이름, 생년월일, 성별은 변경할 수 없습니다.';
    end if;

    if old.birth_date is null and new.birth_date is not null
       and coalesce(current_setting('app.member_type_set_via_rpc', true), '') <> 'on' then
      if new.member_type is distinct from 'student' then
        raise exception using errcode = 'WC160',
          message = 'birth_date_student_only';
      end if;

      if new.birth_date >= public.fn_local_date(now(), new.time_zone) then
        raise exception using errcode = 'WC159',
          message = 'birth_date_not_past';
      end if;

      select max(iv.verified_at) into v_verified_at
        from public.identity_verifications iv
       where iv.user_id = new.id
         and iv.purpose = 'under14_guardian'
         and iv.status = 'verified';

      if v_verified_at is not null
         and public.fn_age_14_reached(new.birth_date, public.fn_local_date(v_verified_at, new.time_zone)) then
        raise exception using errcode = 'WC161',
          message = 'birth_date_not_under14';
      end if;
    end if;
  end if;

  return new;
end;
$$;

comment on function public.fn_profiles_lock_identity_fields() is '20260825093331 profiles.name/birth_date/gender 변경 잠금 트리거 함수. 20261209102710 에서 비어 있던 생년월일의 첫 입력 규칙을 더했다(학생만 WC160, 오늘보다 앞선 날짜 WC159, 법정대리인 본인확인이 있으면 그 날짜에 만 14세 미만 WC161). 가입 RPC, service_role, 관리자는 예외.';

-- 학생이 본인 명의로 결제할 수 있는가. 생년월일이나 시간대나 프로필이 없으면 false 다(기본 시간대로 대신하지 않는다).
create or replace function public.fn_student_can_pay_alone(p_student_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_birth date;
  v_tz    text;
begin
  select pr.birth_date, pr.time_zone into v_birth, v_tz
    from public.profiles pr
   where pr.id = p_student_id;

  if v_birth is null or v_tz is null then
    return false;
  end if;

  -- 생일 당일부터 만 14세다. 알 수 없는 시간대 이름은 profiles_time_zone_valid 검사가 이미 막는다.
  return public.fn_age_14_reached(v_birth, public.fn_local_date(now(), v_tz));
end;
$$;

comment on function public.fn_student_can_pay_alone(uuid) is '학생이 본인 명의로 결제할 수 있는가(만 14세 이상). 나이는 profiles.birth_date 와 profiles.time_zone 의 오늘로 센다. 생일 당일부터 만 14세. 생년월일, 시간대, 프로필이 없으면 false.';

revoke all on function public.fn_student_can_pay_alone(uuid) from public, anon, authenticated;
grant execute on function public.fn_student_can_pay_alone(uuid) to service_role;

-- 학부모가 결제 없이 동의만 한다. 쿠폰은 붙이지 않고(쿠폰 홀드 30분 안에 학생이 결제하지 않으면 금액이 바뀌므로) 상품도 바꾸지 못한다.
-- 승인 상태와 승인 방식, 동의한 학부모와 시각, 결제자(user_id = 학생)를 한 문장으로 남긴다.
-- 만 14세 미만이거나 생년월일이 없는 학생의 주문에는 동의만 할 수 없다(WC044). 이 경우 학부모는 반려하고 직접 결제한다.
create or replace function public.fn_consent_enrollment(p_order_id text)
returns table(
  order_id text,
  status text,
  approval_status text,
  approval_method text,
  amount integer,
  consented_at timestamptz
)
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_order public.orders;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'order_not_found' using errcode = 'WC021';
  end if;

  if v_order.parent_profile_id is distinct from auth.uid() then
    raise exception 'not_order_parent' using errcode = 'WC022';
  end if;

  if v_order.approval_status <> 'requested' then
    raise exception 'enrollment_not_pending' using errcode = 'WC023';
  end if;

  if v_order.status <> 'pending' then
    raise exception 'order_not_pending' using errcode = 'WC040';
  end if;

  -- 동의는 연결된 학부모만 한다. 연결이 해제됐으면 막는다.
  if not public.fn_is_linked_pair(v_order.student_profile_id, v_order.parent_profile_id) then
    raise exception 'pair_not_linked' using errcode = 'WC042';
  end if;

  -- 동의만 함은 학생이 본인 명의로 결제하는 주문이다. 만 14세 미만이거나 생년월일이 없으면 막는다.
  if not public.fn_student_can_pay_alone(v_order.student_profile_id) then
    raise exception 'student_cannot_pay_alone' using errcode = 'WC044';
  end if;

  update public.orders o
     set approval_status = 'approved',
         approval_method = 'consent_only',
         responded_at    = now(),
         consented_by    = auth.uid(),
         consented_at    = now(),
         user_id         = o.student_profile_id
   where o.id = p_order_id
  returning * into v_order;

  return query
    select v_order.id, v_order.status, v_order.approval_status, v_order.approval_method,
           v_order.amount, v_order.consented_at;
end;
$$;

comment on function public.fn_consent_enrollment(text) is '학부모가 결제 없이 동의만 한다(approval_method = consent_only). 쿠폰은 붙이지 않고 user_id 를 학생(결제자)으로 바꾼다. 주문 없음 WC021, 학부모 아님 WC022, 이미 처리됨 WC023/WC040, 연결 해제 WC042, 학생이 만 14세 미만이거나 생년월일이 없음 WC044.';

revoke all on function public.fn_consent_enrollment(text) from public;
revoke all on function public.fn_consent_enrollment(text) from anon;
grant execute on function public.fn_consent_enrollment(text) to authenticated;

-- 위닝 가입 완료: 만 14세 미만 가입에서 학생의 생년월일과 성별을 법정대리인의 PASS 값으로 덮던 것을 걷어낸다.
-- 대신 만 14세 미만 가입도 폼의 생년월일(p_birth_date)이 없으면 birth_date_required 로 거절한다(성별은 요구하지 않는다).
-- 20261123153447 의 정의에서 그 덮어쓰기만 뺐다. 그 밖의 본문, 인자, 권한(EXECUTE)은 그대로다.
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

  -- 회원 시간대(D5): 가입 때 브라우저가 signUp 메타데이터에 실어 보낸 값. 없거나 틀리면 열 기본값과 같은 기본 시간대.
  -- 만 나이 검증이 먼저 쓰므로 여기서 정한다. 충돌 갱신(재호출, dev 의 handle_new_user 가 먼저 만든 행)은 time_zone 을 건드리지 않는다.
  v_time_zone := coalesce(public.fn_signup_time_zone(v_user_id), 'Asia/Seoul'); -- tz-literal-ok: D1 열 기본값과 같은 기본 시간대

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

  -- fn_profiles_lock_tenant(20260922) 게이트를 통과시킨다 - 아래 INSERT ...
  -- ON CONFLICT DO UPDATE 가 재호출 시 UPDATE 경로를 탈 수 있어서다.
  perform set_config('app.tenant_set_via_rpc', '1', true);
  -- member_type 이 이미 있는 회원은 같은 유형일 때만 트리거 게이트를 연다.
  -- 다른 유형으로의 재호출(유형 갈아타기)은 막는다. 행을 잠가 검사와 upsert 사이에 안 바뀌게 한다.
  if exists (
    select 1 from public.profiles
     where id = v_user_id
       and member_type is not null
       and member_type is distinct from v_member_type
     for update
  ) then
    raise exception 'member_type_locked' using errcode = 'WC102';
  end if;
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

