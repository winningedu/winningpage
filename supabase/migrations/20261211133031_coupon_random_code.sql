-- 코드 발행 쿠폰의 무작위 코드(CPN-05). code_shape 가 'random' 이면 한 번만 쓰는 코드를 발행 수량만큼 coupon_codes 에 둔다.
alter table public.coupons add column code_shape text;

comment on column public.coupons.code_shape is '코드 발행 쿠폰의 코드 모양. random = 한 번만 쓰는 무작위 코드 여러 개. NULL = 코드 발행 쿠폰의 무작위 코드가 아님.';

alter table public.coupons add constraint coupons_code_shape_check
  check (code_shape in ('random'));
alter table public.coupons add constraint coupons_random_code_check
  check (code_shape is null or (code is null and grant_type = 'auto'));
-- 위 끝 10000 은 한 번의 등록이 만드는 행 수의 안전 한도다.
alter table public.coupons add constraint coupons_random_quantity_check
  check (code_shape is null or is_draft or (max_redemptions is not null and max_redemptions <= 10000));

create table public.coupon_codes (
  id uuid primary key default gen_random_uuid(),
  coupon_id uuid not null references public.coupons (id),
  code text not null unique check (code = upper(code)),
  created_at timestamp with time zone not null default now()
);

comment on table public.coupon_codes is '무작위 코드 쿠폰의 코드. 서버(service_role)만 읽고, 쓰기는 coupons 의 트리거만 한다.';

create index coupon_codes_coupon_id_idx on public.coupon_codes (coupon_id);

alter table public.coupon_codes enable row level security;
revoke all on table public.coupon_codes from anon;
revoke all on table public.coupon_codes from authenticated;
revoke all on table public.coupon_codes from service_role;
grant select on table public.coupon_codes to service_role;

create trigger trg_qa_admin_write_block before insert or delete or update on public.coupon_codes for each statement execute function public.fn_block_qa_admin_write();

-- 등록한 쿠폰의 코드 모양과, 코드를 이미 만든 쿠폰의 발행 수량과 상태는 되돌리지 않는다.
create function public.fn_guard_coupon_codes() returns trigger
language plpgsql set search_path to '' as $$
begin
  if not old.is_draft and (
    new.code_shape is distinct from old.code_shape
    or (old.code_shape = 'random'
        and (new.is_draft or new.max_redemptions is distinct from old.max_redemptions))
  ) then
    raise exception 'coupon_codes_already_issued' using errcode = 'check_violation';
  end if;
  return new;
end $$;

create trigger coupons_guard_codes before update on public.coupons
  for each row execute function public.fn_guard_coupon_codes();

-- 등록(임시저장이 아닌 저장)과 같은 트랜잭션에서 코드를 만든다. 32글자(0, O, 1, I 제외)라 바이트의 나머지가 치우치지 않는다.
create function public.fn_issue_coupon_codes() returns trigger
language plpgsql security definer set search_path to '' as $$
declare
  v_bytes bytea;
  v_made integer := 0;
begin
  if tg_op = 'UPDATE' and not old.is_draft then
    return new;
  end if;
  while v_made < new.max_redemptions loop
    v_bytes := extensions.gen_random_bytes(16);
    insert into public.coupon_codes (coupon_id, code)
    select new.id,
           regexp_replace(
             string_agg(substr('23456789ABCDEFGHJKLMNPQRSTUVWXYZ', get_byte(v_bytes, i) % 32 + 1, 1), '' order by i),
             '(.{4})(?=.)', '\1-', 'g')
      from generate_series(0, 15) as i
    on conflict (code) do nothing;
    if found then
      v_made := v_made + 1;
    end if;
  end loop;
  return new;
end $$;

create trigger coupons_issue_codes after insert or update on public.coupons
  for each row when (new.code_shape = 'random' and not new.is_draft)
  execute function public.fn_issue_coupon_codes();
