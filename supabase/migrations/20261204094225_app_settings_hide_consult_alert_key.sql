-- 문의 알림 수신자 목록(직원 profiles id)은 anon 과 일반 로그인 사용자에게 보이지 않게 한다.
-- 서버(service_role)는 RLS 를 거치지 않고, 본사 관리자는 app_settings_admin_write 정책으로 계속 읽는다.
DROP POLICY IF EXISTS "app_settings_public_read" ON "public"."app_settings";
CREATE POLICY "app_settings_public_read" ON "public"."app_settings" FOR SELECT TO "authenticated", "anon" USING ("key" <> 'consult_alert_recipient_ids');
