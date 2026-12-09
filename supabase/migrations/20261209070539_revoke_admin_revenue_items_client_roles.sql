-- 매출 상세 뷰(admin_revenue_items)를 브라우저 역할(anon, authenticated)이 읽지 못하게 한다.
-- 읽는 곳은 서버 키(service_role)뿐이다: api/_routes/admin/revenue.ts 의 supabaseAdmin 조회, 정산 함수 fn_settlement_days 와 기관 요약 fn_hq_b2c_summary(둘 다 service_role 에만 실행 권한). src/ 에는 호출이 없다.
-- service_role 권한은 그대로다.

revoke all on public.admin_revenue_items from anon, authenticated;
