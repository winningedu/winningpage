-- 배포 순서: PATCH /api/mypage/profile 이 update 를 쓰는 앱이 운영에 나간 뒤의 릴리스에서 적용한다.
-- 옛 앱의 upsert 는 INSERT 권한이 필요해 먼저 적용하면 저장이 실패한다.

-- profiles 직접 INSERT 를 브라우저 롤에서 걷는다. handle_new_user 트리거가 없는 DB(운영 W, S)에서는 새 계정이 REST 로
-- 성인 학생 행을 만들 수 있었다. 행은 가입 함수(SECURITY DEFINER)와 service_role 만 만든다.
-- profiles_admin_insert_all 정책은 남긴다(권한이 없어 지금은 쓰이지 않는다). fn_profiles_lock_tenant 의 브라우저 INSERT 분기도 같다.
REVOKE INSERT ON TABLE "public"."profiles" FROM "anon";
REVOKE INSERT ON TABLE "public"."profiles" FROM "authenticated";
DROP POLICY IF EXISTS "profiles_insert_own" ON "public"."profiles";
