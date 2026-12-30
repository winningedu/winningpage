-- 상담 요청은 이름과 연락처를 담아 서버(service role)만 읽고 쓴다.
drop policy if exists "premium_consult_requests_admin_all" on public.premium_consult_requests;
revoke all on table public.premium_consult_requests from public, anon, authenticated;
grant all on table public.premium_consult_requests to service_role;
revoke all on sequence public.premium_consult_requests_id_seq from public, anon, authenticated;
grant all on sequence public.premium_consult_requests_id_seq to service_role;
