-- 학생 결제 나이 확인: 만 14세 미만 학생과 생년월일이 없는 학생은 본인 명의로 결제하지 못한다.
-- 근거: docs/현황/parent-student-payment/decisions.md "(2) 학생 결제" (2)-1. 만 14세는 생일 당일부터이고, 나이는 학생에게 저장된 시간대(profiles.time_zone)의 오늘로 센다.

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
  return (v_birth + interval '14 years')::date <= public.fn_local_date(now(), v_tz);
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

grant execute on function public.fn_consent_enrollment(text) to authenticated;
