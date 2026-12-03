-- =====================================================================
-- 멱등 키 저장소(20261203081303_idempotency_keys.sql) 검증
--   fn_idempotency_claim: 처음 claimed, 처리 중 in_flight, 다른 본문 mismatch, 끝난 키 done 재생, 사용자별 분리,
--     24시간 지난 행 정리와 다시 잡기, 오래된 처리 중 행은 24시간까지 in_flight, 입력 검사
--   fn_idempotency_complete: 2xx, 5xx 만 저장, fn_idempotency_release: 처리 중 행만 지운다
--   권한: 표와 함수에 anon, authenticated 가 닿지 않는다
--
-- 실행: psql "$db_url" -v ON_ERROR_STOP=1 -f scripts/security-idempotency-keys.spec.sql (CI db-migrations-ci.yml)
-- 전체가 한 트랜잭션이고 마지막에 ROLLBACK 한다. 단언 실패는 예외로 터진다.
-- =====================================================================
begin;

create function pg_temp.expect_text(t text, got text, want text) returns void
language plpgsql as $$
begin
  if got is distinct from want then
    raise exception '[FAIL] %: got %, want %', t, got, want;
  end if;
  raise notice '[PASS] % = %', t, want;
end $$;

create function pg_temp.expect_int(t text, got bigint, want bigint) returns void
language plpgsql as $$
begin
  if got is distinct from want then
    raise exception '[FAIL] %: got %, want %', t, got, want;
  end if;
  raise notice '[PASS] % = %', t, want;
end $$;

create function pg_temp.expect_bool(t text, got boolean, want boolean) returns void
language plpgsql as $$
begin
  if got is distinct from want then
    raise exception '[FAIL] %: got %, want %', t, got, want;
  end if;
  raise notice '[PASS] % = %', t, want;
end $$;

create function pg_temp.expect_error(t text, stmt text, want_state text) returns void
language plpgsql as $$
begin
  execute stmt;
  raise exception '[FAIL] %: 오류 없이 끝났다', t;
exception when others then
  if sqlstate is distinct from want_state then
    raise exception '[FAIL] %: sqlstate %, want % (%)', t, sqlstate, want_state, sqlerrm;
  end if;
  raise notice '[PASS] % (%)', t, want_state;
end $$;

-- ---------------------------------------------------------------------
-- 잡기, 처리 중, 다른 본문, 끝난 키 재생
-- ---------------------------------------------------------------------
select pg_temp.expect_text('처음 키는 claimed',
  public.fn_idempotency_claim('00000000-0000-0000-0000-0000000000a1', 'POST /api/x', 'k1', 'h1')->>'state', 'claimed');
select pg_temp.expect_text('같은 키가 처리 중이면 in_flight',
  public.fn_idempotency_claim('00000000-0000-0000-0000-0000000000a1', 'POST /api/x', 'k1', 'h1')->>'state', 'in_flight');
select pg_temp.expect_text('같은 키에 다른 본문은 mismatch',
  public.fn_idempotency_claim('00000000-0000-0000-0000-0000000000a1', 'POST /api/x', 'k1', 'h2')->>'state', 'mismatch');

select pg_temp.expect_error('2xx, 5xx 가 아닌 응답은 저장하지 않는다(22023)',
  $q$select public.fn_idempotency_complete('00000000-0000-0000-0000-0000000000a1', 'POST /api/x', 'k1', 409, '{}'::jsonb)$q$, '22023');
select public.fn_idempotency_complete('00000000-0000-0000-0000-0000000000a1', 'POST /api/x', 'k1', 201, '{"id": 7}'::jsonb);
select pg_temp.expect_text('끝난 키는 done',
  public.fn_idempotency_claim('00000000-0000-0000-0000-0000000000a1', 'POST /api/x', 'k1', 'h1')->>'state', 'done');
select pg_temp.expect_int('끝난 키는 저장한 상태 코드를 돌려준다',
  (public.fn_idempotency_claim('00000000-0000-0000-0000-0000000000a1', 'POST /api/x', 'k1', 'h1')->>'status')::int, 201);
select pg_temp.expect_text('끝난 키는 저장한 본문을 돌려준다',
  public.fn_idempotency_claim('00000000-0000-0000-0000-0000000000a1', 'POST /api/x', 'k1', 'h1')->'body'->>'id', '7');
select pg_temp.expect_text('끝난 키도 다른 본문이면 mismatch',
  public.fn_idempotency_claim('00000000-0000-0000-0000-0000000000a1', 'POST /api/x', 'k1', 'h2')->>'state', 'mismatch');

-- 5xx 도 끝난 결과로 저장해 같은 키는 다시 처리하지 않고 그 응답을 돌려준다.
select public.fn_idempotency_claim('00000000-0000-0000-0000-0000000000a1', 'POST /api/x', 'k5', 'h1');
select public.fn_idempotency_complete('00000000-0000-0000-0000-0000000000a1', 'POST /api/x', 'k5', 500, '{"code": "INTERNAL_ERROR"}'::jsonb);
select pg_temp.expect_int('5xx 로 끝난 키는 저장한 500 을 돌려준다',
  (public.fn_idempotency_claim('00000000-0000-0000-0000-0000000000a1', 'POST /api/x', 'k5', 'h1')->>'status')::int, 500);

-- ---------------------------------------------------------------------
-- 사용자와 라우트마다 따로
-- ---------------------------------------------------------------------
select pg_temp.expect_text('다른 사용자의 같은 키는 따로 잡는다',
  public.fn_idempotency_claim('00000000-0000-0000-0000-0000000000b2', 'POST /api/x', 'k1', 'h1')->>'state', 'claimed');
select pg_temp.expect_text('다른 라우트의 같은 키는 따로 잡는다',
  public.fn_idempotency_claim('00000000-0000-0000-0000-0000000000a1', 'POST /api/y', 'k1', 'h1')->>'state', 'claimed');

-- ---------------------------------------------------------------------
-- 실패한 처리는 풀어 재시도를 막지 않는다. 끝난 행은 풀지 않는다.
-- ---------------------------------------------------------------------
select public.fn_idempotency_release('00000000-0000-0000-0000-0000000000b2', 'POST /api/x', 'k1');
select pg_temp.expect_text('풀린 키는 다시 claimed',
  public.fn_idempotency_claim('00000000-0000-0000-0000-0000000000b2', 'POST /api/x', 'k1', 'h9')->>'state', 'claimed');
select public.fn_idempotency_release('00000000-0000-0000-0000-0000000000a1', 'POST /api/x', 'k1');
select pg_temp.expect_text('끝난 키는 release 로 지워지지 않는다',
  public.fn_idempotency_claim('00000000-0000-0000-0000-0000000000a1', 'POST /api/x', 'k1', 'h1')->>'state', 'done');

-- ---------------------------------------------------------------------
-- 오래된 처리 중 행, 24시간 지난 행
-- ---------------------------------------------------------------------
-- 처리 중 행은 누구도 가로채지 않는다. 오래돼도 24시간 전에는 in_flight 로 막는다(닫힌 쪽으로 실패).
update public.idempotency_keys set created_at = now() - interval '10 hours'
 where user_id = '00000000-0000-0000-0000-0000000000a1' and route = 'POST /api/y';
select pg_temp.expect_text('오래된 처리 중 행도 24시간 전에는 in_flight 다',
  public.fn_idempotency_claim('00000000-0000-0000-0000-0000000000a1', 'POST /api/y', 'k1', 'h1')->>'state', 'in_flight');
update public.idempotency_keys set created_at = now() - interval '25 hours'
 where user_id = '00000000-0000-0000-0000-0000000000a1' and route = 'POST /api/y';
select pg_temp.expect_text('24시간 지난 처리 중 행의 키는 다시 claimed',
  public.fn_idempotency_claim('00000000-0000-0000-0000-0000000000a1', 'POST /api/y', 'k1', 'h1')->>'state', 'claimed');

update public.idempotency_keys set created_at = now() - interval '25 hours'
 where user_id = '00000000-0000-0000-0000-0000000000a1' and route = 'POST /api/x';
select public.fn_idempotency_claim('00000000-0000-0000-0000-0000000000c3', 'POST /api/z', 'k1', 'h1');
select pg_temp.expect_int('24시간 지난 행은 다른 키의 호출 때 지운다',
  (select count(*) from public.idempotency_keys where user_id = '00000000-0000-0000-0000-0000000000a1' and route = 'POST /api/x'), 0);

-- ---------------------------------------------------------------------
-- 입력 검사
-- ---------------------------------------------------------------------
select pg_temp.expect_error('빈 키는 22023',
  $q$select public.fn_idempotency_claim('00000000-0000-0000-0000-0000000000a1', 'POST /api/x', '', 'h1')$q$, '22023');

-- ---------------------------------------------------------------------
-- 권한
-- ---------------------------------------------------------------------
select pg_temp.expect_bool('anon 은 idempotency_keys 를 읽지 못한다',
  has_table_privilege('anon', 'public.idempotency_keys', 'select'), false);
select pg_temp.expect_bool('authenticated 는 idempotency_keys 에 쓰지 못한다',
  has_table_privilege('authenticated', 'public.idempotency_keys', 'insert'), false);
select pg_temp.expect_bool('idempotency_keys 는 RLS 가 켜져 있다',
  (select relrowsecurity from pg_class where oid = 'public.idempotency_keys'::regclass), true);
select pg_temp.expect_bool('anon 은 fn_idempotency_claim 을 실행하지 못한다',
  has_function_privilege('anon', 'public.fn_idempotency_claim(uuid, text, text, text)', 'execute'), false);
select pg_temp.expect_bool('authenticated 는 fn_idempotency_complete 를 실행하지 못한다',
  has_function_privilege('authenticated', 'public.fn_idempotency_complete(uuid, text, text, integer, jsonb)', 'execute'), false);
select pg_temp.expect_bool('authenticated 는 fn_idempotency_release 를 실행하지 못한다',
  has_function_privilege('authenticated', 'public.fn_idempotency_release(uuid, text, text)', 'execute'), false);
select pg_temp.expect_bool('service_role 은 fn_idempotency_claim 을 실행한다',
  has_function_privilege('service_role', 'public.fn_idempotency_claim(uuid, text, text, text)', 'execute'), true);

rollback;
