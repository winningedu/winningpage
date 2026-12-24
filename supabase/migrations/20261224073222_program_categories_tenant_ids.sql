-- 핵심 서비스 카드의 노출 대상을 여러 기관으로 넓힌다. 옛 tenant_id 열은 다음 반영에서 지운다.
-- 배열에는 외래 키를 걸 수 없어 트리거가 없는 기관을 막는다.

alter table public.program_categories add column tenant_ids uuid[];

comment on column public.program_categories.tenant_ids is '노출 대상 기관(tenants.id) 목록. NULL 이면 공통(모두에게 노출). nil UUID 00000000-0000-0000-0000-000000000000 은 본사(일반 고객)다. 저장할 때 트리거가 겹침을 지우고 id 순으로 정렬하며 nil 이 아닌 첫 기관을 tenant_id 에 남긴다.';

create function public.fn_program_category_save_targets() returns trigger
language plpgsql security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  -- 본사. tenants 에 없는 값이라 존재를 검사하지 않고, 외래 키가 있는 tenant_id 에는 넣지 않는다.
  hq constant uuid := '00000000-0000-0000-0000-000000000000';
begin
  -- tenant_ids 없이 들어온 INSERT 는 그대로 둔다. 배포 중 옛 API 가 tenant_id 만 넣은 카드가 공통으로 바뀌지 않는다.
  if tg_op = 'INSERT' and new.tenant_ids is null then
    return new;
  end if;

  if exists (
    select 1 from unnest(new.tenant_ids) as picked (id)
     where picked.id is distinct from hq
       and not exists (select 1 from public.tenants t where t.id = picked.id)
  ) then
    raise exception 'tenant_not_found' using errcode = '23503';
  end if;

  -- 빈 배열은 array_agg 결과가 없어 NULL 이 된다.
  select array_agg(distinct picked.id order by picked.id) into new.tenant_ids
    from unnest(new.tenant_ids) as picked (id);
  new.tenant_id := (array_remove(new.tenant_ids, hq))[1];
  return new;
end;
$$;

revoke all on function public.fn_program_category_save_targets() from public;
revoke all on function public.fn_program_category_save_targets() from anon;
revoke all on function public.fn_program_category_save_targets() from authenticated;

create trigger program_categories_save_targets before insert or update of tenant_ids on public.program_categories for each row execute function public.fn_program_category_save_targets();
