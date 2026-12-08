-- 상품 관리 화면의 카테고리 추가. 지금 카테고리는 products 의 service_key 묶음(이름 service_name, 설명 service_desc)이라 상품이 없는 카테고리는 둘 곳이 없다.
-- 상품이 아직 없는 새 카테고리를 이 표에 둔다. 상품이 생기면 products 쪽 값이 정본이고, 이 표의 행은 products 에 같은 키가 없을 때만 목록에 보인다.
-- 서버 전용 표다: RLS 를 켜고 정책을 두지 않으며 service_role 만 접근한다. 관리자 API(api/_routes/admin/products.ts)만 읽고 쓴다.
-- 한 문장을 한 줄에 쓴다 (supabase/grants/functionGrants.test.ts 가 줄 단위로 읽는다).

create table public.product_categories (
  key text primary key,
  name text not null unique check (name = btrim(name) and name <> ''),
  description text,
  created_at timestamptz not null default now()
);

comment on table public.product_categories is '상품 관리의 새 카테고리(상품이 아직 없는 것). key 는 서버가 만든 uuid 문자열이고 products.service_key 와 같은 자리다. 이름은 관리자 화면에서 바꾸지 않는다. RLS on, 정책 없음, service_role 전용.';
comment on column public.product_categories.key is '카테고리 키. 서버가 만든 uuid 문자열이며 products.service_key 가 이 값을 가리키면 그 카테고리의 정본은 products 쪽이다.';
comment on column public.product_categories.name is '카테고리 이름. 앞뒤 공백 없이 비어 있지 않고, 서버가 products.service_name 과도 겹치지 않게 막는다.';
comment on column public.product_categories.description is '신청 화면에서 카테고리 제목 아래에 보이는 설명. 없으면 null.';
comment on column public.product_categories.created_at is '만든 시각(UTC).';

alter table public.product_categories enable row level security;
revoke all on table public.product_categories from public, anon, authenticated;
grant all on table public.product_categories to service_role;

create or replace trigger trg_qa_admin_write_block before insert or delete or update on public.product_categories for each statement execute function public.fn_block_qa_admin_write();
