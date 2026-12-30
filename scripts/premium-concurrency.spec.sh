#!/usr/bin/env bash
# 프리미엄 지정의 동시성 검사. 두 접속이 필요해 SQL 파일 한 개로는 못 한다.
# 인자는 로컬(또는 CI 가 재생한) DB 에 붙는 psql 명령이다. 원격 DB 에는 돌리지 않는다. 행을 커밋하고 남긴다.
#   bash scripts/premium-concurrency.spec.sh psql "$db_url"
set -euo pipefail

psql_cmd=("$@" -v ON_ERROR_STOP=1 -Atq)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

sql() { "${psql_cmd[@]}" <<<"$1"; }
fail() { echo "[FAIL] $1" >&2; exit 1; }
expect() { [[ "$2" == "$3" ]] || fail "$1: got $2, want $3"; echo "[PASS] $1 = $2"; }

# 첫 접속이 트랜잭션을 연 채 잠금을 쥐고 있는 동안 둘째 접속을 돌린다.
# 둘째가 잠금을 기다렸는지까지 확인한다. 결과는 second_out, second_status 에 남는다.
race() {
  local first=$1 second=$2
  "${psql_cmd[@]}" >"$work/first" 2>&1 <<SQL &
set application_name = 'premium_race_first';
begin;
$first;
select pg_sleep(3);
commit;
SQL
  local first_pid=$!
  for _ in $(seq 50); do
    [[ "$(sql "select count(*) from pg_stat_activity where application_name = 'premium_race_first' and wait_event = 'PgSleep'")" == 1 ]] && break
    sleep 0.1
  done
  "${psql_cmd[@]}" >"$work/second" 2>&1 <<SQL &
set application_name = 'premium_race_second';
\\set VERBOSITY verbose
$second;
SQL
  local second_pid=$! waited=0
  for _ in $(seq 20); do
    if [[ "$(sql "select count(*) from pg_stat_activity where application_name = 'premium_race_second' and wait_event_type = 'Lock'")" == 1 ]]; then
      waited=1
      break
    fi
    sleep 0.1
  done
  wait "$first_pid" || { cat "$work/first" >&2; fail '첫 접속 실패'; }
  second_status=ok
  wait "$second_pid" || second_status=$(grep -oE 'ERROR: +[0-9A-Z]{5}' "$work/second" | head -1 | awk '{print $2}')
  [[ $waited == 1 ]] || { cat "$work/second" >&2; fail '둘째 접속이 잠금을 기다리지 않았다'; }
}

# 실행마다 새 기관과 학생을 만든다.
run=$(LC_ALL=C tr -dc 'A-HJ-KM-NP-Z2-9' </dev/urandom | head -c 6 || true)
sql "
insert into public.tenants (code, name, region, org_type, tier, time_zone, school_year, product_kind) values
  ('P$run' || 'P', 'race-premium-$run', '서울', '학원', 'B', 'Asia/Kathmandu', 2026, '프리미엄'),
  ('P$run' || 'S', 'race-school-$run', '서울', '학교', 'B', 'Asia/Kathmandu', 2026, '일반'),
  ('P$run' || 'T', 'race-other-$run', '서울', '학원', 'B', 'Asia/Kathmandu', 2026, '일반');
insert into public.classes (tenant_id, school_year, name) select id, 2026, 'C1' from public.tenants where code = 'P$run' || 'P';
with t as (
  insert into public.teachers (tenant_id, name, phone, role)
  select id, '컨설턴트', '01000000001', 'homeroom' from public.tenants where code = 'P$run' || 'P' returning id, tenant_id
)
insert into public.teacher_class_assignments (teacher_id, tenant_id, class_id)
select t.id, t.tenant_id, c.id from t join public.classes c on c.tenant_id = t.tenant_id;
" >/dev/null

tenant() { sql "select id from public.tenants where code = 'P$run' || '$1'"; }
premium=$(tenant P)
school=$(tenant S)
other=$(tenant T)
class=$(sql "select id from public.classes where tenant_id = '$premium'")

mk_user() {
  sql "
with u as (
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, created_at, updated_at)
  values (gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
          'race-$run-$1@test.local', 'x', now(), now())
  returning id
), p as (
  insert into public.profiles (id, name, role, time_zone, member_type)
  select id, '$1', 'user', 'Asia/Kathmandu', $2 from u
  on conflict (id) do update set member_type = excluded.member_type
  returning id
)
select id from p;"
}
admin=$(mk_user admin null)
student() {
  local id
  id=$(mk_user "$1" "'student'")
  sql "update public.profiles set tenant_id = '$school' where id = '$id'" >/dev/null
  echo "$id"
}

designate() {
  echo "select public.fn_premium_designate('$admin', null, '$1', '$premium', '$class', '고1',
    current_date - 1, current_date + 30, 'Asia/Kathmandu', '01011112222', null, ${2:-null}, false, false)"
}
designation() { sql "select id from public.premium_designations where student_id = '$1' order by created_at desc limit 1"; }
release() { echo "select * from public.fn_premium_release('$admin', null, '$1', 1)"; }
extend() {
  echo "select public.fn_premium_update('$admin', null, d.id, 1, d.start_date, d.end_date + 10, d.time_zone, d.phone,
    d.birth_date, d.contract_parent_id, d.under14_consent, d.parent_share_consent)
    from public.premium_designations d where d.id = '$1'"
}
move() { echo "select * from public.fn_admin_move_student_tenant('$admin', '$1', '$2', null, null, null, null)"; }

s=$(student twice)
race "$(designate "$s")" "$(designate "$s")"
expect '같은 학생 동시 지정의 둘째' "$second_status" WC192
expect '열린 지정 수' "$(sql "select count(*) from public.premium_designations where student_id = '$s' and released_at is null")" 1

s=$(student edit_first)
sql "$(designate "$s")" >/dev/null
d=$(designation "$s")
race "$(extend "$d")" "$(release "$d")"
expect '종료일 수정 중의 해제' "$second_status" WC194
expect '해제되지 않았다' "$(sql "select released_at is null from public.premium_designations where id = '$d'")" t

s=$(student release_first)
sql "$(designate "$s")" >/dev/null
d=$(designation "$s")
race "$(release "$d")" "$(extend "$d")"
expect '해제 중의 종료일 수정' "$second_status" WC194
expect '닫힌 기록의 종료일 그대로' "$(sql "select end_date = current_date + 30 from public.premium_designations where id = '$d'")" t

s=$(student move_late)
race "$(designate "$s")" "$(move "$s" "$other")"
expect '지정 중의 본사 이동' "$second_status" WC196

s=$(student update_late)
race "$(designate "$s")" "update public.profiles set tenant_id = '$other' where id = '$s'"
expect '지정 중의 소속 update' "$second_status" WC196

s=$(student move_first)
race "$(move "$s" "$other")" "$(designate "$s")"
expect '본사 이동 중의 지정' "$second_status" ok
expect '직전 소속은 옮긴 뒤 기관' "$(sql "select prev_tenant_id = '$other' from public.premium_designations where student_id = '$s'")" t

delete_account() { echo "select public.fn_delete_account('$1')"; }
left() { sql "select count(*) from public.premium_designations where student_id = '$1' and (released_at is null or phone is not null)"; }

s=$(student release_then_delete)
sql "$(designate "$s")" >/dev/null
d=$(designation "$s")
race "$(release "$d")" "$(delete_account "$s")"
expect '해제 중의 탈퇴' "$second_status" ok
expect '탈퇴 뒤 열린 지정과 휴대폰' "$(left "$s")" 0

# 결제 기록이 있으면 행이 남고 익명화된다.
s=$(student delete_then_release)
sql "insert into public.orders (id, user_id, student_profile_id, list_amount, discount_amount, amount, customer_email,
  approval_method, approval_status, responded_at)
  values ('race-$run', '$s', '$s', 1000, 0, 1000, 'race@test.local', 'self', 'approved', now())" >/dev/null
sql "$(designate "$s")" >/dev/null
d=$(designation "$s")
race "$(delete_account "$s")" "$(release "$d")"
expect '탈퇴 중의 해제' "$second_status" WC195
expect '익명화 뒤 열린 지정과 휴대폰' "$(left "$s")" 0

# C1 담당 컨설턴트에 계정을 붙인다.
consultant=$(mk_user consultant null)
sql "update public.teachers set profile_id = '$consultant', login_id = (select code from public.tenants where id = '$premium') || 'AAAAAA'
  where tenant_id = '$premium' and name = '컨설턴트'" >/dev/null

# 계약 학부모의 탈퇴가 커밋되기 전에 반 변경이나 지정이 겹쳐도 탈퇴 계정에 알림이 남지 않는다.
# 결제 기록이 있으면 익명화되고, 없으면 회원 행이 지워진다.
sql "insert into public.classes (tenant_id, school_year, name) values ('$premium', 2026, 'C2')" >/dev/null
class2=$(sql "select id from public.classes where tenant_id = '$premium' and name = 'C2'")

parent_of() {
  local id
  id=$(mk_user "p-$2" "'parent'")
  sql "insert into public.parent_child_links (parent_id, student_id, status) values ('$id', '$1', 'approved')" >/dev/null
  echo "$id"
}
keep_record() {
  sql "insert into public.orders (id, user_id, parent_profile_id, student_profile_id, list_amount, discount_amount, amount,
    customer_email, approval_method, approval_status, responded_at)
    values ('race-$run-$2', '$1', '$1', '$3', 1000, 0, 1000, 'race@test.local', 'parent_pays', 'approved', now())" >/dev/null
}
change_class() {
  echo "select * from public.fn_enrollment_update('$1', (select version from public.student_enrollments
    where student_id = '$1' and tenant_id = '$premium'), '고1', '$class2', null, 'admin_direct', 'correction', null, '$admin', '$premium')"
}
notified() { sql "select count(*) from public.premium_notifications where recipient_id = '$1' and notification_id = '$2'"; }

for how in anonymized deleted; do
  s=$(student "change_$how")
  p=$(parent_of "$s" "change_$how")
  [[ $how == deleted ]] || keep_record "$p" "change_$how" "$s"
  sql "$(designate "$s" "'$p'")" >/dev/null
  race "$(delete_account "$p")" "$(change_class "$s")"
  expect "학부모 탈퇴($how) 중의 반 변경" "$second_status" ok
  expect '탈퇴한 학부모의 담당 변경 알림' "$(notified "$p" N-13)" 0
  expect '학생의 담당 변경 알림' "$(notified "$s" N-13)" 1
  expect '남은 학부모 행' "$(sql "select coalesce(max(case when is_active then 'active' else 'anonymized' end), 'deleted') from public.profiles where id = '$p'")" "$how"
done

# 지정은 승인 연결을 탈퇴 전에 읽는다. 행이 지워지는 탈퇴는 지정 기록의 외래키가 먼저 막아 익명화만 본다.
s=$(student designate_parent_leaves)
p=$(parent_of "$s" designate_parent_leaves)
keep_record "$p" designate_parent_leaves "$s"
race "$(delete_account "$p")" "$(designate "$s" "'$p'")"
expect '학부모 탈퇴 중의 지정' "$second_status" ok
expect '탈퇴한 학부모의 지정 알림' "$(notified "$p" N-01)" 0
expect '학생의 지정 알림' "$(notified "$s" N-01)" 1

# 자료, 학생 계정 진입, 상담 요청을 쓰는 함수.
sql "insert into public.admin_members (profile_id, status) values ('$admin', 'active')" >/dev/null

round_of() {
  sql "insert into public.premium_rounds (student_id, school_year, item, round, status)
    values ('$1', 2026, '수학', 1, '등록') returning id"
}
add_material() {
  echo "select * from public.fn_premium_add_material('$admin', null, '$1', '정기', '$2', '수학', 'a.pdf', 'race/$run/$3', 10, 'pdf')"
}
count_of() { sql "select count(*) from $1"; }

s=$(student material_twice)
sql "$(designate "$s")" >/dev/null
r=$(round_of "$s")
race "$(add_material "$s" "$r" twice)" "$(add_material "$s" "$r" twice)"
expect '같은 저장 경로 동시 등록의 둘째' "$second_status" ok
expect '자료 행' "$(count_of "public.premium_materials where student_id = '$s'")" 1
expect '자료 알림 행' "$(count_of "public.premium_notifications where student_id = '$s' and notification_id = 'N-06'")" 1
expect '자료 등록 로그' "$(count_of "public.admin_access_logs where target_id = '$s' and action = 'premium_material_upload'")" 1

release_round() { echo "update public.premium_rounds set status = '해제' where id = '$1'"; }
s=$(student round_released)
sql "$(designate "$s")" >/dev/null
r=$(round_of "$s")
race "$(release_round "$r")" "$(add_material "$s" "$r" released)"
expect '회차 해제 중의 자료 등록' "$second_status" WC190
expect '해제된 회차의 새 자료' "$(count_of "public.premium_materials where student_id = '$s'")" 0

s=$(student round_add_first)
sql "$(designate "$s")" >/dev/null
r=$(round_of "$s")
race "$(add_material "$s" "$r" first)" "$(release_round "$r")"
expect '자료 등록 중의 회차 해제는 기다렸다 된다' "$second_status" ok

# 해제와 겹친 담당의 자료 등록은 기다린 뒤의 담당 여부로 판정한다.
s=$(student material_after_release)
sql "$(designate "$s")" >/dev/null
d=$(designation "$s")
r=$(round_of "$s")
race "$(release "$d")" "select * from public.fn_premium_add_material('$consultant', null, '$s', '정기', '$r', '수학', 'a.pdf', 'race/$run/moved', 10, 'pdf')"
expect '해제 중의 담당 자료 등록' "$second_status" 42501
expect '옛 담당의 자료 행' "$(count_of "public.premium_materials where student_id = '$s'")" 0

entry_start() { echo "select public.fn_premium_entry_start('$consultant', null, '$1', '수행평가')"; }
s=$(student entry_first)
s2=$(student entry_second)
sql "$(designate "$s")" >/dev/null
sql "$(designate "$s2")" >/dev/null
race "$(entry_start "$s")" "$(entry_start "$s2")"
expect '같은 컨설턴트의 동시 시작 둘째' "$second_status" ok
expect '열린 진입 세션' "$(count_of "public.premium_entry_sessions where consultant_id = '$consultant' and ended_at is null")" 1
expect '나중 학생이 열림' "$(count_of "public.premium_entry_sessions where student_id = '$s2' and ended_at is null")" 1
expect '먼저 세션은 replaced' "$(sql "select end_reason from public.premium_entry_sessions where student_id = '$s'")" replaced

# 컨설턴트 계정 삭제와 진입 시작/끝이 겹쳐도 교착 없이 둘 다 끝난다.
# 첫 접속은 삭제 함수의 첫 단계인 회원 행 잠금을 쥔 채 쉬었다가 삭제를 이어 간다.
for how in end start; do
  consultant=$(mk_user "consultant-$how" null)
  sql "update public.teachers set profile_id = '$consultant', login_id = (select code from public.tenants where id = '$premium') || 'AAAAAA'
    where tenant_id = '$premium' and name = '컨설턴트'" >/dev/null
  s=$(student "consultant_leaves_$how")
  sql "$(designate "$s")" >/dev/null
  sql "$(entry_start "$s")" >/dev/null
  if [[ $how == end ]]; then
    second="select public.fn_premium_entry_end('$consultant', null)" want=ok
  else
    second=$(entry_start "$s") want=42501
  fi
  race "select 1 from public.profiles where id = '$consultant' for update; select pg_sleep(1); $(delete_account "$consultant")" "$second"
  expect "컨설턴트 삭제 중의 진입 $how" "$second_status" "$want"
  expect '삭제한 컨설턴트의 열린 세션' "$(count_of "public.premium_entry_sessions where consultant_id = '$consultant' and ended_at is null")" 0
done

request_consult() { echo "select * from public.fn_premium_request_consult('$1', '수행평가', 'race $run')"; }
requests_of() { count_of "public.premium_consult_requests where message = 'race $run' and $1"; }

s=$(student consult_leaving)
sql "$(designate "$s")" >/dev/null
race "$(delete_account "$s")" "$(request_consult "$s")"
expect '학생 탈퇴 중의 상담 요청' "$second_status" WC190
expect '탈퇴한 학생의 요청 행' "$(requests_of true)" 0

s=$(student consult_first)
sql "$(designate "$s")" >/dev/null
race "$(request_consult "$s")" "$(delete_account "$s")"
expect '상담 요청 중의 학생 탈퇴는 기다렸다 된다' "$second_status" ok
expect '탈퇴한 학생에게 남은 알림' "$(count_of "public.premium_notifications where recipient_id = '$s'")" 0
