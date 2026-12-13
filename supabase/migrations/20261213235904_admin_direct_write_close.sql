-- 관리자 표, profiles, 접근 기록의 직접 쓰기를 닫는다(관리자 권한 변경 기록 설계 v9 C, AUD-C).
-- 브라우저 토큰으로 Data API 를 직접 부르면 서버 라우트의 접근 기록 없이 권한을 바꿀 수 있었다.
-- 쓰는 길은 서버(service_role)와 SECURITY DEFINER 함수만 남는다. TRUNCATE 는 RLS 를 받지 않아 권한으로 걷는다.

-- 관리자 표 5개: _read 정책과 authenticated SELECT 만 남긴다.
DROP POLICY IF EXISTS "admin_members_super_all" ON "public"."admin_members";
DROP POLICY IF EXISTS "admin_roles_super_all" ON "public"."admin_roles";
DROP POLICY IF EXISTS "admin_role_permissions_super_all" ON "public"."admin_role_permissions";
DROP POLICY IF EXISTS "admin_member_permissions_super_all" ON "public"."admin_member_permissions";
DROP POLICY IF EXISTS "admin_resources_super_all" ON "public"."admin_resources";

REVOKE ALL ON TABLE "public"."admin_members" FROM "anon", "authenticated";
REVOKE ALL ON TABLE "public"."admin_roles" FROM "anon", "authenticated";
REVOKE ALL ON TABLE "public"."admin_role_permissions" FROM "anon", "authenticated";
REVOKE ALL ON TABLE "public"."admin_member_permissions" FROM "anon", "authenticated";
REVOKE ALL ON TABLE "public"."admin_resources" FROM "anon", "authenticated";

GRANT SELECT ON TABLE "public"."admin_members" TO "authenticated";
GRANT SELECT ON TABLE "public"."admin_roles" TO "authenticated";
GRANT SELECT ON TABLE "public"."admin_role_permissions" TO "authenticated";
GRANT SELECT ON TABLE "public"."admin_member_permissions" TO "authenticated";
GRANT SELECT ON TABLE "public"."admin_resources" TO "authenticated";

-- profiles: 본인 UPDATE(profiles_update_own, "내 정보" 저장)만 남긴다. role 은 그 정책의 WITH CHECK 가 지금 값으로 묶는다.
DROP POLICY IF EXISTS "profiles_admin_update_all" ON "public"."profiles";
DROP POLICY IF EXISTS "profiles_admin_delete_all" ON "public"."profiles";
DROP POLICY IF EXISTS "profiles_admin_insert_all" ON "public"."profiles";

REVOKE TRUNCATE, DELETE ON TABLE "public"."profiles" FROM "anon", "authenticated";

-- 접근 기록: 브라우저는 서버 API 로만 적재한다. 최고 관리자의 열람(SELECT 정책)은 남는다.
DROP POLICY IF EXISTS "admin access log self insert" ON "public"."admin_access_logs";

REVOKE ALL ON TABLE "public"."admin_access_logs" FROM "anon", "authenticated";
GRANT SELECT ON TABLE "public"."admin_access_logs" TO "authenticated";

COMMENT ON TABLE "public"."admin_access_logs" IS '관리자 접근 기록. 서버(service_role)와 SECURITY DEFINER 함수만 넣는다. anon, authenticated 의 쓰기 권한이 없어 브라우저에서는 넣거나 고칠 수 없다.';
