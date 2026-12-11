-- 초대 수락(fn_activate_admin_member)이 상태를 실제로 바꾼 때만 접근 기록 한 줄을 남긴다(AUD-B).
-- 이미 활성이거나 정지면 update 가 행을 바꾸지 않으므로 기록도 없다. 같은 함수, 같은 트랜잭션이다.
CREATE OR REPLACE FUNCTION public.fn_activate_admin_member() RETURNS public.admin_members
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
declare
  v_row public.admin_members;
  v_email text;
  v_name text;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;

  update public.admin_members
     set status       = 'active',
         activated_at = coalesce(activated_at, now()),
         updated_at   = now()
   where profile_id = auth.uid()
     and status = 'invited'
  returning * into v_row;

  -- 이미 활성이거나 정지 상태면 그대로 돌려준다(재호출이 상태를 되돌리지 않는다). 기록도 남기지 않는다.
  if not found then
    select * into v_row from public.admin_members where profile_id = auth.uid();
    return v_row;
  end if;

  select u.email into v_email from auth.users u where u.id = auth.uid();
  select p.name into v_name from public.profiles p where p.id = auth.uid();

  -- actor_email 이 비면 admin_access_logs_actor_present CHECK 로 실패해 활성화도 함께 되돌아간다(의도).
  insert into public.admin_access_logs
    (profile_id, actor_email, actor_kind, action, resource_key, target_id, reason, meta)
  values (
    auth.uid(), v_email, 'hq', 'update', 'adminMembers', auth.uid(), '초대 수락',
    jsonb_build_object(
      'before', jsonb_build_object('status', 'invited'),
      'after', jsonb_build_object('status', 'active'),
      'target', jsonb_build_object('email', v_email, 'name', v_name),
      'route', 'fn_activate_admin_member'
    )
  );

  return v_row;
end;
$$;
