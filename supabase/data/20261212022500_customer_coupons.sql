-- 고객사가 내건 쿠폰 3종(회원가입 2,000원, 4만원 이상 3,000원, 10만원 이상 5,000원)을 정본 값으로 맞춘다.
-- 목적: 원장 CPN-01#6.5. 없는 slug 만 넣고(on conflict do nothing), 이미 있는 행이 정본과 다르면 raise 하고 전부 롤백한다.
-- 근거: 정본 docs/기획/어드민/CPN-쿠폰-관리.md 74줄(쿠폰 3종과 중복할인 없음), 473줄(회원가입 쿠폰의 9월 30일은 종료일로 저장하지 않는다).
--       자동발급 쿠폰의 기한은 발급일부터 세고, 멈출 때는 종료하기를 쓰므로 valid_until 과 ended_at 은 비워 둔다.
-- 대상 DB: dev, Winning prod, Schoolmentor prod. 세 DB 모두 이미 같은 값이라 실제로는 0행을 바꾼다.
-- 멱등: 다시 실행해도 넣을 행이 없고 가드만 통과한다.

begin;

insert into public.coupons (
  slug, title, discount_type, discount_amount, min_amount, grant_type, grant_on_signup
)
values
  ('signup-2000', '회원가입 축하 쿠폰', 'amount', 2000, 0, 'granted', true),
  ('over40k-3000', '4만원 이상 결제 시 3,000원 할인', 'amount', 3000, 40000, 'auto', false),
  ('over100k-5000', '10만원 이상 결제 시 5,000원 할인', 'amount', 5000, 100000, 'auto', false)
on conflict (slug) do nothing;

commit;
