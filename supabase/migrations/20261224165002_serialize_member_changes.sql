SET local check_function_bodies = off;

CREATE OR REPLACE FUNCTION public.remove_member (
  target_organization_id integer,
  member_user_id         uuid
)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
declare
  target public.organization_member;
  member_email text;
begin
  perform 1 from public.organization o
  where o.id = target_organization_id
  for no key update;

  if not private.can_manage_members(target_organization_id) then
    raise exception 'Only an Admin can manage Members' using errcode = '42501';
  end if;

  select * into target
  from public.organization_member m
  where m.organization_id = target_organization_id and m.user_id = member_user_id
  for update;
  if not found then
    raise exception 'No such Member' using errcode = 'P0002';
  end if;

  update public.league_team_member t
  set ended_at = now()
  from public.league l
  where l.id = t.league_id
    and l.organization_id = target_organization_id
    and t.user_id = member_user_id
    and t.ended_at is null;

  delete from public.organization_member
  where organization_id = target_organization_id and user_id = member_user_id;

  select u.email into member_email from auth.users u where u.id = member_user_id;
  insert into public.audit_log (association_id, organization_id, actor, entity, action, before)
  values (
    (select o.association_id from public.organization o where o.id = target_organization_id),
    target_organization_id,
    coalesce((select auth.jwt() ->> 'email'), 'unknown'),
    'member',
    'member.removed',
    jsonb_build_object('user_id', member_user_id, 'email', member_email, 'is_admin', target.is_admin)
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.set_member_admin (
  target_organization_id integer,
  member_user_id         uuid,
  make_admin             boolean
)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
declare
  target public.organization_member;
  member_email text;
begin
  perform 1 from public.organization o
  where o.id = target_organization_id
  for no key update;

  if not private.can_manage_members(target_organization_id) then
    raise exception 'Only an Admin can manage Members' using errcode = '42501';
  end if;

  select * into target
  from public.organization_member m
  where m.organization_id = target_organization_id and m.user_id = member_user_id
  for update;
  if not found then
    raise exception 'No such Member' using errcode = 'P0002';
  end if;
  if target.is_admin = make_admin then
    return;
  end if;

  update public.organization_member
  set is_admin = make_admin
  where organization_id = target_organization_id and user_id = member_user_id;

  select u.email into member_email from auth.users u where u.id = member_user_id;
  insert into public.audit_log (association_id, organization_id, actor, entity, action, before, after)
  values (
    (select o.association_id from public.organization o where o.id = target_organization_id),
    target_organization_id,
    coalesce((select auth.jwt() ->> 'email'), 'unknown'),
    'member',
    case when make_admin then 'member.made-admin' else 'member.demoted' end,
    jsonb_build_object('user_id', member_user_id, 'email', member_email, 'is_admin', target.is_admin),
    jsonb_build_object('user_id', member_user_id, 'email', member_email, 'is_admin', make_admin)
  );
end;
$function$;
