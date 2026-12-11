-- 고객사가 내건 쿠폰 3종(회원가입 2,000원, 4만원 이상 3,000원, 10만원 이상 5,000원)을 정본 값으로 맞춘다.
-- 목적: 원장 CPN-01#6.5. 없는 slug 만 넣고(on conflict do nothing), 이미 있는 행이 정본과 다르면 raise 하고 전부 롤백한다.
-- 근거: 정본 docs/기획/어드민/CPN-쿠폰-관리.md 74줄(쿠폰 3종과 중복할인 없음), 473줄(회원가입 쿠폰의 9월 30일은 종료일로 저장하지 않는다).
--       자동발급 쿠폰의 기한은 발급일부터 세고, 멈출 때는 종료하기를 쓰므로 valid_until 과 ended_at 은 비워 둔다.
-- 대상 DB: dev, Winning prod, Schoolmentor prod. 세 DB 모두 이미 같은 값이라 실제로는 0행을 바꾼다.
-- 멱등: 다시 실행해도 넣을 행이 없고 가드만 통과한다.

begin;

insert into public.coupons (
  slug, title, discount_type, discount_amount, min_amount, grant_type, max_uses_per_user, grant_on_signup
)
values
  ('signup-2000', '회원가입 축하 쿠폰', 'amount', 2000, 0, 'granted', 1, true),
  ('over40k-3000', '4만원 이상 결제 시 3,000원 할인', 'amount', 3000, 40000, 'auto', null, false),
  ('over100k-5000', '10만원 이상 결제 시 5,000원 할인', 'amount', 5000, 100000, 'auto', null, false)
on conflict (slug) do nothing;

-- 안전 가드: 세 행 중 하나라도 정본 값과 다르면 raise 하고 전부 롤백한다. 값은 고치지 않는다.
do $$
declare
  bad text;
begin
  select string_agg(c.slug, ', ' order by c.slug) into bad
  from public.coupons c
  join (values
    ('signup-2000', 2000, 0),
    ('over40k-3000', 3000, 40000),
    ('over100k-5000', 5000, 100000)
  ) as v (slug, amount, min_amount) on v.slug = c.slug
  where c.discount_type is distinct from 'amount'
     or c.discount_amount is distinct from v.amount
     or c.min_amount is distinct from v.min_amount
     or c.stackable
     or not c.is_active
     or c.valid_until is not null
     or c.ended_at is not null;
  if bad is not null then
    raise exception 'CPN-01#6.5: 쿠폰이 정본 값과 다릅니다: %', bad;
  end if;
end
$$;

commit;

-- 실행 기록
-- 2026-12-12 dev(gjowqdiopinhixfivnkx): 3회 실행, 모두 exit 0. 전후 대상 3행, 값 같음(바뀐 행 0).
-- 2026-12-12 Winning prod(ykrpjcsubmbenfcnwlzd): 1회 실행, exit 0. 전후 대상 3행, 값 같음(바뀐 행 0).
-- 2026-12-12 Schoolmentor prod(aalujumpwlnwlemnqrus): 1회 실행, exit 0. 전후 대상 3행, 값 같음(바뀐 행 0).
