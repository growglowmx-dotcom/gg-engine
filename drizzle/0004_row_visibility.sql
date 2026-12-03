-- ════════════════════════════════════════════════════════════════════════════
-- 0004_row_visibility — visibilidad calculada con los valores de la fila.
--
-- Problema: contacts_select / opportunities_select llamaban a
-- app.can_view_contact(id) / app.can_view_opportunity(id), que vuelven a buscar la
-- fila por id. Esa búsqueda usa el snapshot del inicio del statement, así que en un
-- `INSERT … RETURNING` (o `ON CONFLICT DO UPDATE … RETURNING`) la fila nueva no
-- existe todavía para la función → la política falla con 42501.
-- Solución: variantes que reciben organización y responsable de la propia fila.
-- ════════════════════════════════════════════════════════════════════════════

create or replace function app.can_view_contact_row(contact uuid, org uuid, owner uuid)
returns boolean
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_role public.member_role;
  v_me uuid;
begin
  v_role := app.my_role(org);
  if v_role is null then
    return false;
  elsif v_role in ('admin', 'manager') then
    return true;
  elsif v_role = 'marketing' then
    return app.org_setting_bool(org, 'marketing_can_view_conversations');
  end if;

  -- agent
  v_me := app.current_membership_id(org);
  if owner = v_me then
    return true;
  end if;
  if exists (select 1 from public.conversations cv
             where cv.contact_id = contact and cv.assigned_membership_id = v_me) then
    return true;
  end if;
  if exists (select 1 from public.opportunities o
             where o.contact_id = contact and o.owner_membership_id = v_me) then
    return true;
  end if;
  if app.org_setting_bool(org, 'agents_can_see_unassigned')
     and owner is null
     and not exists (select 1 from public.conversations cv
                     where cv.contact_id = contact and cv.assigned_membership_id is not null) then
    return true;
  end if;
  return false;
end;
$$;

-- La versión por id delega en la de fila (misma regla en un solo lugar).
create or replace function app.can_view_contact(contact uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((
    select app.can_view_contact_row(c.id, c.organization_id, c.owner_membership_id)
    from public.contacts c where c.id = contact
  ), false)
$$;

create or replace function app.can_view_opportunity_row(org uuid, owner uuid, conv uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select app.can_view_assigned(org, owner)
      or (conv is not null and app.can_view_conversation(conv))
$$;

create or replace function app.can_view_opportunity(opp uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((
    select app.can_view_opportunity_row(o.organization_id, o.owner_membership_id, o.conversation_id)
    from public.opportunities o where o.id = opp
  ), false)
$$;

grant execute on function app.can_view_contact_row(uuid, uuid, uuid) to authenticated;
grant execute on function app.can_view_opportunity_row(uuid, uuid, uuid) to authenticated;
--> statement-breakpoint

drop policy contacts_select on public.contacts;
create policy contacts_select on public.contacts for select to authenticated
  using (organization_id in (select app.user_org_ids())
         and app.can_view_contact_row(id, organization_id, owner_membership_id));

drop policy contacts_update on public.contacts;
create policy contacts_update on public.contacts for update to authenticated
  using (organization_id in (select app.user_org_ids())
         and app.can_view_contact_row(id, organization_id, owner_membership_id)
         and not app.has_role(organization_id, '{marketing}'))
  with check (organization_id in (select app.user_org_ids()));

drop policy opportunities_select on public.opportunities;
create policy opportunities_select on public.opportunities for select to authenticated
  using (organization_id in (select app.user_org_ids())
         and app.can_view_opportunity_row(organization_id, owner_membership_id, conversation_id));

drop policy opportunities_update on public.opportunities;
create policy opportunities_update on public.opportunities for update to authenticated
  using (organization_id in (select app.user_org_ids())
         and app.can_view_opportunity_row(organization_id, owner_membership_id, conversation_id)
         and not app.has_role(organization_id, '{marketing}'))
  with check (
    app.is_manager(organization_id)
    or owner_membership_id = app.current_membership_id(organization_id)
  );
