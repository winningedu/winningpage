-- 쿠폰 상태(CPN-01#8)에 필요한 두 칸. 대기와 진행 중은 사용기간에서 구하므로 저장하지 않는다.
-- is_draft: "임시저장"만 하고 아직 "등록"하지 않은 쿠폰. ended_at: 관리자가 "종료하기"로 끝낸 시각(CPN-01#14).
alter table public.coupons add column is_draft boolean not null default false;
alter table public.coupons add column ended_at timestamp with time zone;

comment on column public.coupons.is_draft is '임시저장만 하고 아직 등록하지 않은 쿠폰이면 true.';
comment on column public.coupons.ended_at is '관리자가 종료하기로 끝낸 시각. 되돌리지 않는다.';

-- 쿠폰 판정 함수와 공개 정책은 is_active 가 켜진 행만 쓴다. 임시저장과 종료한 쿠폰이 켜지지 않게 묶는다.
alter table public.coupons add constraint coupons_draft_inactive_check
  check (not (is_draft and is_active));
alter table public.coupons add constraint coupons_ended_inactive_check
  check (ended_at is null or not is_active);
