-- 위닝프리미엄 1차의 표와 칸 (U2). 새 표는 서버 전용이다: 정책을 두지 않고 service_role 만 접근한다.
-- 지금 코드는 새 칸과 표를 읽지 않으므로 두 사이트의 동작은 그대로다.
-- 한 문장을 한 줄에 쓴다 (supabase/grants/functionGrants.test.ts 가 줄 단위로 읽는다).

-- 기관 상품 종류. 값은 supabase/data SQL 로 넣고 서버(DB 함수, 트리거, 라우트)만 읽는다.
alter table public.tenants add column product_kind text not null default '일반' constraint tenants_product_kind_check check (product_kind in ('일반', '프리미엄'));

-- 종류를 바꾸면 소속 잠금이 꺼지므로 브라우저 롤에는 막는다. current_user 를 보려고 security invoker 로 다시 만든다.
create or replace function public.fn_tenants_lock_code()
returns trigger
language plpgsql
set search_path to 'public', 'pg_temp'
as $$
begin
  if new.code is distinct from old.code then
    raise exception using errcode = 'P0001',
      message = '소속 코드는 변경할 수 없습니다.';
  end if;

  if new.product_kind is distinct from old.product_kind and current_user in ('anon', 'authenticated') then
    raise exception 'product_kind_locked' using errcode = '42501';
  end if;

  return new;
end;
$$;

create table public.premium_designations (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles(id) on delete cascade,
  tenant_id uuid not null references public.tenants(id),
  start_date date not null,
  end_date date not null,
  time_zone text not null constraint premium_designations_time_zone_valid check (public.fn_is_valid_time_zone(time_zone)),
  -- 휴대폰과 생년월일은 탈퇴 때 비운다.
  phone text,
  birth_date date,
  contract_parent_id uuid references public.profiles(id) on delete set null,
  under14_consent boolean not null default false,
  parent_share_consent boolean not null default false,
  released_at timestamptz,
  version integer not null default 1,
  -- 지정 직전 값. 해제가 되돌릴 때 쓴다. 학교명은 해제 때 그 시점 값을 읽으므로 두지 않는다.
  prev_tenant_id uuid references public.tenants(id) on delete set null,
  prev_class_id uuid references public.classes(id) on delete set null,
  prev_number smallint,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint premium_designations_period_check check (end_date >= start_date)
);
create unique index premium_designations_open_student_idx on public.premium_designations (student_id) where released_at is null;
create index premium_designations_student_idx on public.premium_designations (student_id);
create index premium_designations_contract_parent_idx on public.premium_designations (contract_parent_id);
create or replace trigger trg_premium_designations_updated_at before update on public.premium_designations for each row execute function public.set_updated_at();
alter table public.premium_designations enable row level security;
revoke all on table public.premium_designations from public, anon, authenticated;
grant all on table public.premium_designations to service_role;
create or replace trigger trg_qa_admin_write_block before insert or delete or update on public.premium_designations for each statement execute function public.fn_block_qa_admin_write();

-- 컨설턴트의 학생 계정 진입. 컨설턴트마다 열린 세션 하나.
create table public.premium_entry_sessions (
  id uuid primary key default gen_random_uuid(),
  consultant_id uuid not null references public.profiles(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  tenant_id uuid not null references public.tenants(id),
  service text not null,
  started_at timestamptz not null default now(),
  expires_at timestamptz not null,
  ended_at timestamptz,
  end_reason text,
  constraint premium_entry_sessions_end_pair check ((ended_at is null) = (end_reason is null))
);
create unique index premium_entry_sessions_open_consultant_idx on public.premium_entry_sessions (consultant_id) where ended_at is null;
create index premium_entry_sessions_student_idx on public.premium_entry_sessions (student_id);
alter table public.premium_entry_sessions enable row level security;
revoke all on table public.premium_entry_sessions from public, anon, authenticated;
grant all on table public.premium_entry_sessions to service_role;
create or replace trigger trg_qa_admin_write_block before insert or delete or update on public.premium_entry_sessions for each statement execute function public.fn_block_qa_admin_write();

create table public.premium_materials (
  id uuid primary key default gen_random_uuid(),
  kind text not null constraint premium_materials_kind_check check (kind in ('안내문', '정기', '옵션')),
  student_id uuid not null references public.profiles(id) on delete cascade,
  item text,
  file_name text not null,
  storage_path text not null constraint premium_materials_storage_path_key unique,
  size_bytes bigint not null check (size_bytes > 0),
  format text not null,
  uploaded_by uuid references public.profiles(id) on delete set null,
  hidden_at timestamptz,
  created_at timestamptz not null default now()
);
create index premium_materials_student_idx on public.premium_materials (student_id, created_at desc);
alter table public.premium_materials enable row level security;
revoke all on table public.premium_materials from public, anon, authenticated;
grant all on table public.premium_materials to service_role;
create or replace trigger trg_qa_admin_write_block before insert or delete or update on public.premium_materials for each statement execute function public.fn_block_qa_admin_write();

-- 정기 회차와 옵션 신청. 옵션의 회차는 1이다.
create table public.premium_rounds (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles(id) on delete cascade,
  school_year smallint not null,
  item text not null,
  round smallint not null check (round >= 1),
  status text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint premium_rounds_student_item_round_key unique (student_id, school_year, item, round)
);
create or replace trigger trg_premium_rounds_updated_at before update on public.premium_rounds for each row execute function public.set_updated_at();
alter table public.premium_rounds enable row level security;
revoke all on table public.premium_rounds from public, anon, authenticated;
grant all on table public.premium_rounds to service_role;
create or replace trigger trg_qa_admin_write_block before insert or delete or update on public.premium_rounds for each statement execute function public.fn_block_qa_admin_write();

-- 알림함. 사건 키로 새로 들어간 행만 발송한다.
create table public.premium_notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  designation_id uuid not null references public.premium_designations(id) on delete cascade,
  notification_id text not null,
  content text not null,
  event_key text not null constraint premium_notifications_event_key_key unique,
  created_at timestamptz not null default now()
);
create index premium_notifications_recipient_idx on public.premium_notifications (recipient_id, created_at desc);
create index premium_notifications_student_idx on public.premium_notifications (student_id);
alter table public.premium_notifications enable row level security;
revoke all on table public.premium_notifications from public, anon, authenticated;
grant all on table public.premium_notifications to service_role;
create or replace trigger trg_qa_admin_write_block before insert or delete or update on public.premium_notifications for each statement execute function public.fn_block_qa_admin_write();

-- 상담을 낸 회원이나 처리자가 탈퇴해도 요청 행은 남는다.
alter table public.premium_consult_requests add column student_id uuid references public.profiles(id) on delete set null;
alter table public.premium_consult_requests add column handled_by uuid references public.profiles(id) on delete set null;

-- 스쿨멘토 DB 에도 적용되므로 사이트 이름 대신 '본 사이트'를 쓴다. 대상 역할이 비면 모두에게 보인다.
alter table public.popups add column target_site text not null default '본 사이트' constraint popups_target_site_check check (target_site in ('본 사이트', '프리미엄'));
alter table public.popups add column target_role text constraint popups_target_role_check check (target_role in ('student', 'parent', 'mentor', 'teacher'));
