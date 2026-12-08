-- 수동처리 환불(REV-01#17) 표. 관리자가 결제가 끝난 주문에서 직접 여는 환불이고 refund_requests 에 신청을 만들지 않는다.
-- 쓰기는 서버 함수(예약, 확정, 현금 완료)로만 하고, 브라우저 토큰은 관리자 조회만 한다.
-- processing 은 토스 호출 전에 한도와 열린 신청 검사를 통과해 잡아 둔 예약이다. 최대 환불 금액과 열린 신청 검사에 들어가 동시에 연 다른 창이 본다.
-- failed 는 결제사가 거절한 건이라 어디에도 세지 않고 환불 처리 대장에도 오르지 않는다.

create table public.manual_refunds (
  id bigint generated always as identity primary key,
  order_id text not null references public.orders (id),
  payer_user_id uuid not null references public.profiles (id),
  amount integer not null check (amount > 0),
  reason text not null check (char_length(reason) between 1 and 200),
  request_date date not null,
  refund_kind text not null check (refund_kind in ('general', 'legal_guardian_cancel')),
  refund_method text not null check (refund_method in ('카드취소', '계좌이체')),
  status text not null default 'processing' check (status in ('processing', 'completed', 'cash_pending', 'failed')),
  order_item_ids bigint[] check (order_item_ids is null or cardinality(order_item_ids) > 0),
  adjusted boolean not null default false,
  refund_bank text,
  refund_account text,
  refund_holder text,
  account_parent_named boolean not null default false,
  toss_cancel jsonb,
  transfer_proof text,
  window_key text not null,
  request_fingerprint text not null,
  processed_by uuid references public.profiles (id) on delete set null,
  created_at timestamp with time zone not null default now(),
  cash_pending_at timestamp with time zone,
  completed_at timestamp with time zone,
  constraint manual_refunds_window_key_key unique (window_key),
  constraint manual_refunds_completed_at_check check (status <> 'completed' or completed_at is not null),
  constraint manual_refunds_cash_pending_at_check check (status <> 'cash_pending' or cash_pending_at is not null)
);

comment on table public.manual_refunds is '수동처리 환불(REV-01#17). refund_requests 와 따로 두고 환불 처리 대장(admin_refund_ledger)에 합쳐 올린다. 서버 함수만 쓴다.';
comment on column public.manual_refunds.reason is '관리자가 적은 환불 사유(200자까지). 카드 환불이면 토스 취소 사유로 간다.';
comment on column public.manual_refunds.request_date is '고객이 환불을 요청한 날(REV-01-2#9). 결제한 사람의 시간대로 자른 달력 날짜다.';
comment on column public.manual_refunds.window_key is '환불 창 하나에 클라이언트가 만든 uuid. 토스 Idempotency-Key 와 취소 사유 꼬리표에 쓰고, 같은 창의 재시도는 같은 줄로 돌아온다.';
comment on column public.manual_refunds.request_fingerprint is '금액, 항목, 종류, 방법, 사유, 요청일, 계좌의 해시. 같은 창 키로 내용이 바뀐 재시도를 알아낸다.';
comment on column public.manual_refunds.order_item_ids is '환불로 고른 주문 항목. 이용권이 남지 않은 주문의 금액 환불은 비어 있다.';

create index manual_refunds_order_idx on public.manual_refunds (order_id);

alter table public.manual_refunds enable row level security;

create policy manual_refunds_admin_select on public.manual_refunds for select to authenticated using (public.is_admin());

revoke all on table public.manual_refunds from public, anon, authenticated;
grant select on table public.manual_refunds to authenticated;
grant all on table public.manual_refunds to service_role;

create or replace trigger trg_qa_admin_write_block before insert or delete or update on public.manual_refunds for each statement execute function public.fn_block_qa_admin_write();
