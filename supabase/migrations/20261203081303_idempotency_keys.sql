-- 멱등 키(Idempotency-Key) 저장소. 돈, 이용횟수, 쿠폰을 바꾸는 POST 가 같은 요청을 두 번 처리하지 않게 한다(소유자 결정 S3, 2026-11-24).
--
-- 서버 미들웨어(api/_lib/hono/idempotency.ts)만 definer 함수 세 개로 닿는다. 표는 RLS 를 켜고 모든 role 권한을 걷는다.
-- 키는 사용자, 라우트, 키 세 값으로 하나다. 한 사용자의 키가 다른 사용자의 응답을 돌려주는 일은 없다.
--   fn_idempotency_claim: insert 충돌로 키를 잡는다(읽고 나서 넣지 않는다). 결과 state 는
--     claimed(처음, 처리 진행), done(끝난 응답 재생), in_flight(처리 중, 409), mismatch(같은 키에 다른 본문, 422).
--   fn_idempotency_complete: 2xx 와 5xx 응답을 저장하고 done 으로 바꾼다. 5xx 는 쓰기 뒤에 났을 수 있어 같은 키로 다시 처리하지 않는다.
--   fn_idempotency_release: 4xx(검증, 충돌, 쓰기 전 거절)로 끝나면 처리 중 행을 지워 고친 재시도를 막지 않는다.
-- 24시간 지난 행은 세지 않는다. 호출마다 24시간 지난 행을 100행까지 지운다(잠긴 행은 건너뜀).
-- 처리 중 행은 누구도 가로채지 않는다. 24시간이 지나기 전 같은 키는 409 로 막고(닫힌 쪽으로 실패), 관리자는 상태를 확인한 뒤 새 키로 다시 한다.

create table public.idempotency_keys (
  user_id uuid not null,
  route text not null check (route <> ''),
  key text not null check (char_length(key) between 1 and 255),
  request_hash text not null check (request_hash <> ''),
  state text not null default 'in_flight' check (state in ('in_flight', 'done')),
  response_status integer,
  response_body jsonb,
  created_at timestamptz not null default now(),
  primary key (user_id, route, key),
  check ((state = 'done') = (response_status is not null))
);

comment on table public.idempotency_keys is 'Idempotency-Key 저장(fn_idempotency_claim, fn_idempotency_complete, fn_idempotency_release 전용). 사용자, 라우트, 키로 하나다. 2xx, 5xx 응답을 done 으로 24시간 재생한다. RLS on, 정책 없음, 모든 role 권한 회수.';

create index idempotency_keys_created_at_idx on public.idempotency_keys (created_at);

alter table public.idempotency_keys enable row level security;

create or replace trigger trg_qa_admin_write_block before insert or delete or update on public.idempotency_keys for each statement execute function public.fn_block_qa_admin_write();

revoke all on table public.idempotency_keys from public;
revoke all on table public.idempotency_keys from anon;
revoke all on table public.idempotency_keys from authenticated;
revoke all on table public.idempotency_keys from service_role;

create or replace function public.fn_idempotency_claim(p_user uuid, p_route text, p_key text, p_hash text) returns jsonb
  language plpgsql security definer
  set search_path to ''
  as $$
declare
  v_expired timestamptz := now() - interval '24 hours';
  v_row public.idempotency_keys%rowtype;
begin
  if p_user is null or nullif(p_route, '') is null or nullif(p_key, '') is null or nullif(p_hash, '') is null then
    raise exception 'user, route, key and hash required' using errcode = '22023';
  end if;

  delete from public.idempotency_keys a
   where (a.user_id, a.route, a.key) in (
     select b.user_id, b.route, b.key from public.idempotency_keys b
      where b.created_at <= v_expired
      limit 100
      for update skip locked
   );

  -- 이 키의 행이 24시간 지났으면 지우고 새로 잡는다.
  delete from public.idempotency_keys a
   where a.user_id = p_user and a.route = p_route and a.key = p_key
     and a.created_at <= v_expired;

  insert into public.idempotency_keys (user_id, route, key, request_hash)
  values (p_user, p_route, p_key, p_hash)
  on conflict do nothing;
  if found then
    return jsonb_build_object('state', 'claimed');
  end if;

  select * into v_row from public.idempotency_keys a
   where a.user_id = p_user and a.route = p_route and a.key = p_key;
  if not found then
    -- 충돌 뒤 다른 요청이 처리 중 행을 풀었다. 처리 중으로 답해 재시도하게 한다.
    return jsonb_build_object('state', 'in_flight');
  end if;
  if v_row.request_hash <> p_hash then
    return jsonb_build_object('state', 'mismatch');
  end if;
  if v_row.state = 'in_flight' then
    return jsonb_build_object('state', 'in_flight');
  end if;
  return jsonb_build_object('state', 'done', 'status', v_row.response_status, 'body', v_row.response_body);
end;
$$;

comment on function public.fn_idempotency_claim(uuid, text, text, text) is 'Idempotency-Key 를 잡는다(service_role 전용). insert 충돌로 판정해 state claimed, done(status, body), in_flight, mismatch 를 돌려준다. 24시간 지난 행은 없는 것으로 보고 호출마다 100행까지 지운다. 처리 중 행은 24시간까지 in_flight 로 막는다. 빈 값은 22023.';

revoke all on function public.fn_idempotency_claim(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.fn_idempotency_claim(uuid, text, text, text) to service_role;

create or replace function public.fn_idempotency_complete(p_user uuid, p_route text, p_key text, p_status integer, p_body jsonb) returns void
  language plpgsql security definer
  set search_path to ''
  as $$
begin
  if p_status is null or not (p_status between 200 and 299 or p_status between 500 and 599) then
    raise exception 'only 2xx and 5xx responses are stored' using errcode = '22023';
  end if;
  update public.idempotency_keys a
     set state = 'done', response_status = p_status, response_body = p_body
   where a.user_id = p_user and a.route = p_route and a.key = p_key
     and a.state = 'in_flight';
end;
$$;

comment on function public.fn_idempotency_complete(uuid, text, text, integer, jsonb) is 'Idempotency-Key 처리 중 행에 2xx 또는 5xx 응답을 저장하고 done 으로 바꾼다(service_role 전용). 그 밖의 상태 코드는 22023.';

revoke all on function public.fn_idempotency_complete(uuid, text, text, integer, jsonb) from public, anon, authenticated;
grant execute on function public.fn_idempotency_complete(uuid, text, text, integer, jsonb) to service_role;

create or replace function public.fn_idempotency_release(p_user uuid, p_route text, p_key text) returns void
  language plpgsql security definer
  set search_path to ''
  as $$
begin
  delete from public.idempotency_keys a
   where a.user_id = p_user and a.route = p_route and a.key = p_key
     and a.state = 'in_flight';
end;
$$;

comment on function public.fn_idempotency_release(uuid, text, text) is 'Idempotency-Key 처리 중 행을 지운다(service_role 전용). 4xx 로 끝나면 같은 키로 다시 보낼 수 있게 한다.';

revoke all on function public.fn_idempotency_release(uuid, text, text) from public, anon, authenticated;
grant execute on function public.fn_idempotency_release(uuid, text, text) to service_role;
