-- 없앤 관리자 메뉴의 객체를 지운다.
--   REV-01#1.10 「수강 신청 내역」의 목록 뷰 admin_enrollment_entries
--   REV-03#1.4 「환불 수기 대장」의 테이블 refunds (소유자 결정 2026-12-11, 운영 행 0)
-- 적용 순서: 코드 배포 뒤에 적용한다. 이 객체를 읽는 코드가 먼저 없어져야 한다.
-- 남는 것: public.enrollments(입장 판정이 읽는다), public.manual_refunds.
-- cascade 를 쓰지 않는다. 다른 객체가 기대고 있으면 여기서 실패해야 한다.

drop view public.admin_enrollment_entries;
drop table public.refunds;
