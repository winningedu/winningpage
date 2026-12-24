-- 프리미엄 뒷정리: 팝업 공개 읽기, N-13 조건, 알림함 문구.

-- 역할을 정한 팝업은 브라우저 롤이 직접 읽지 않는다. 서버(site/popups)는 service role 로 읽고 역할을 거른다.
alter policy popups_public_read on public.popups
  using ((is_active = true and target_role is null) or public.is_admin());
