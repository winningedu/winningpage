-- =====================================================================
-- 호출자 토큰으로 읽는 refund_requests 칸의 SELECT 권한 SQL 스펙
--   authenticated 는 칸 단위 SELECT 권한만 가진다(20261211060735_refund_request_memo.sql).
--   호출자 토큰의 클라이언트가 읽는 칸(apps/api/_routes/mypage/orders.ts 의 REFUND_COLUMNS 와 필터 칸)에 권한이 없으면 그 조회 전체가 42501 로 깨진다.
--   mypage/orders.ts 가 읽는 칸을 늘리면 여기 목록도 늘린다.
--
-- 실행: 마이그레이션이 전부 적용된 스택에서
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f scripts/security-refund-request-select.spec.sql
--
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

select pg_temp.expect_text('authenticated SELECT: ' || c,
  has_column_privilege('authenticated', 'public.refund_requests', c, 'SELECT')::text, 'true')
  from unnest(array[
    'id', 'order_id', 'order_name', 'amount', 'gross_amount', 'reason', 'status', 'approval_status',
    'student_profile_id', 'parent_profile_id', 'created_at', 'quote', 'order_item_ids', 'terms_version',
    'account_parent_named', 'created_by_system', 'refund_bank', 'refund_account_rejected_at'
  ]) as c;

select pg_temp.expect_text('authenticated SELECT 거부: admin_memo',
  has_column_privilege('authenticated', 'public.refund_requests', 'admin_memo', 'SELECT')::text, 'false');

rollback;
