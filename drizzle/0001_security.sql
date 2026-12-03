-- ════════════════════════════════════════════════════════════════════════════
-- 0001_security — funciones app.*, Row Level Security, triggers y Realtime.
--
-- Principios:
--   * RLS es la fuente de verdad de permisos. La UI solo refleja (src/server/auth/permissions.ts).
--   * Toda tabla de negocio filtra por organization_id ∈ organizaciones del usuario.
--   * Las funciones de visibilidad son SECURITY DEFINER con search_path vacío para
--     evitar recursión de políticas y secuestro de search_path.
--   * service_role (webhooks, jobs, seeds) salta RLS; nunca se usa desde la UI.
-- ════════════════════════════════════════════════════════════════════════════

create schema if not exists app;
grant usage on schema app to authenticated, service_role;
revoke all on schema app from anon, public;
--> statement-breakpoint

-- ── Identidad y roles ───────────────────────────────────────────────────────

create or replace function app.user_org_ids()
returns setof uuid
language sql stable security definer set search_path = ''
as $$
  select m.organization_id
  from public.memberships m
  where m.user_id = auth.uid() and m.is_active
$$;

create or replace function app.current_membership_id(org uuid)
returns uuid
language sql stable security definer set search_path = ''
as $$
  select m.id
  from public.memberships m
  where m.organization_id = org and m.user_id = auth.uid() and m.is_active
$$;

create or replace function app.my_role(org uuid)
returns public.member_role
language sql stable security definer set search_path = ''
as $$
  select m.role
  from public.memberships m
  where m.organization_id = org and m.user_id = auth.uid() and m.is_active
$$;

create or replace function app.has_role(org uuid, roles public.member_role[])
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(app.my_role(org) = any(roles), false)
$$;

create or replace function app.is_manager(org uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select app.has_role(org, array['admin', 'manager']::public.member_role[])
$$;

create or replace function app.org_setting_bool(org uuid, setting text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((o.settings ->> setting)::boolean, false)
  from public.organizations o
  where o.id = org
$$;
--> statement-breakpoint

-- ── Visibilidad de datos privados (conversaciones, contactos, oportunidades) ─
--
--   admin / manager → todo
--   agent           → lo asignado a su membership; lo no asignado solo si la org
--                     activa settings.agents_can_see_unassigned
--   marketing       → solo si la org activa settings.marketing_can_view_conversations

create or replace function app.can_view_assigned(org uuid, assigned uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.memberships m
    where m.organization_id = org
      and m.user_id = auth.uid()
      and m.is_active
      and (
        m.role in ('admin', 'manager')
        or (m.role = 'agent' and (
              assigned = m.id
              or (assigned is null and app.org_setting_bool(org, 'agents_can_see_unassigned'))
            ))
        or (m.role = 'marketing' and app.org_setting_bool(org, 'marketing_can_view_conversations'))
      )
  )
$$;

create or replace function app.can_view_conversation(conv uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((
    select app.can_view_assigned(c.organization_id, c.assigned_membership_id)
    from public.conversations c
    where c.id = conv
  ), false)
$$;

create or replace function app.can_view_contact(contact uuid)
returns boolean
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_org uuid;
  v_owner uuid;
  v_role public.member_role;
  v_me uuid;
begin
  select c.organization_id, c.owner_membership_id into v_org, v_owner
  from public.contacts c where c.id = contact;
  if v_org is null then
    return false;
  end if;

  v_role := app.my_role(v_org);
  if v_role is null then
    return false;
  elsif v_role in ('admin', 'manager') then
    return true;
  elsif v_role = 'marketing' then
    return app.org_setting_bool(v_org, 'marketing_can_view_conversations');
  end if;

  -- agent
  v_me := app.current_membership_id(v_org);
  if v_owner = v_me then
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
  if app.org_setting_bool(v_org, 'agents_can_see_unassigned')
     and v_owner is null
     and not exists (select 1 from public.conversations cv
                     where cv.contact_id = contact and cv.assigned_membership_id is not null) then
    return true;
  end if;
  return false;
end;
$$;

create or replace function app.can_view_opportunity(opp uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((
    select app.can_view_assigned(o.organization_id, o.owner_membership_id)
        or (o.conversation_id is not null and app.can_view_conversation(o.conversation_id))
    from public.opportunities o
    where o.id = opp
  ), false)
$$;

-- Tareas: gerentes ven todo; los demás, lo que crearon, lo que tienen asignado
-- y lo que vive en proyectos compartidos.
create or replace function app.can_view_task(task uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((
    select app.is_manager(t.organization_id)
        or (t.organization_id in (select app.user_org_ids()) and (
              t.created_by_user_id = auth.uid()
              or exists (select 1 from public.task_assignees ta
                         where ta.task_id = t.id
                           and ta.membership_id = app.current_membership_id(t.organization_id))
              or exists (select 1 from public.task_lists tl
                         join public.projects p on p.id = tl.project_id
                         where tl.id = t.list_id and p.is_shared)
           ))
    from public.tasks t
    where t.id = task
  ), false)
$$;

create or replace function app.can_view_goal(goal uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((
    select app.is_manager(g.organization_id)
        or (g.organization_id in (select app.user_org_ids()) and (
              g.scope in ('team', 'org')
              or g.membership_id = app.current_membership_id(g.organization_id)
           ))
    from public.goals g
    where g.id = goal
  ), false)
$$;

grant execute on all functions in schema app to authenticated, service_role;
--> statement-breakpoint

-- ── Activar RLS en todas las tablas de public y quitar acceso a anon ────────

do $$
declare
  r record;
begin
  for r in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', r.tablename);
    execute format('revoke all on table public.%I from anon', r.tablename);
  end loop;
end
$$;
alter default privileges in schema public revoke all on tables from anon;
--> statement-breakpoint

-- ── Generadores de políticas estándar (solo para esta migración y futuras) ──

-- Lectura: cualquier miembro de la org. Escritura: los roles indicados.
create or replace function app._policies_member_read(tbl text, write_roles text[])
returns void
language plpgsql
as $$
declare
  roles_sql text := format('%L::public.member_role[]', write_roles);
begin
  execute format('drop policy if exists %I on public.%I', tbl || '_select', tbl);
  execute format('drop policy if exists %I on public.%I', tbl || '_insert', tbl);
  execute format('drop policy if exists %I on public.%I', tbl || '_update', tbl);
  execute format('drop policy if exists %I on public.%I', tbl || '_delete', tbl);

  execute format($p$create policy %I on public.%I for select to authenticated
    using (organization_id in (select app.user_org_ids()))$p$, tbl || '_select', tbl);
  execute format($p$create policy %I on public.%I for insert to authenticated
    with check (app.has_role(organization_id, %s))$p$, tbl || '_insert', tbl, roles_sql);
  execute format($p$create policy %I on public.%I for update to authenticated
    using (app.has_role(organization_id, %s)) with check (app.has_role(organization_id, %s))$p$,
    tbl || '_update', tbl, roles_sql, roles_sql);
  execute format($p$create policy %I on public.%I for delete to authenticated
    using (app.has_role(organization_id, %s))$p$, tbl || '_delete', tbl, roles_sql);
end;
$$;

-- Lectura y escritura restringidas a los roles indicados.
create or replace function app._policies_role_only(tbl text, read_roles text[], write_roles text[])
returns void
language plpgsql
as $$
declare
  r_sql text := format('%L::public.member_role[]', read_roles);
  w_sql text := format('%L::public.member_role[]', write_roles);
begin
  execute format('drop policy if exists %I on public.%I', tbl || '_select', tbl);
  execute format('drop policy if exists %I on public.%I', tbl || '_insert', tbl);
  execute format('drop policy if exists %I on public.%I', tbl || '_update', tbl);
  execute format('drop policy if exists %I on public.%I', tbl || '_delete', tbl);

  execute format($p$create policy %I on public.%I for select to authenticated
    using (app.has_role(organization_id, %s))$p$, tbl || '_select', tbl, r_sql);
  if array_length(write_roles, 1) > 0 then
    execute format($p$create policy %I on public.%I for insert to authenticated
      with check (app.has_role(organization_id, %s))$p$, tbl || '_insert', tbl, w_sql);
    execute format($p$create policy %I on public.%I for update to authenticated
      using (app.has_role(organization_id, %s)) with check (app.has_role(organization_id, %s))$p$,
      tbl || '_update', tbl, w_sql, w_sql);
    execute format($p$create policy %I on public.%I for delete to authenticated
      using (app.has_role(organization_id, %s))$p$, tbl || '_delete', tbl, w_sql);
  end if;
end;
$$;
revoke all on function app._policies_member_read(text, text[]) from public, authenticated;
revoke all on function app._policies_role_only(text, text[], text[]) from public, authenticated;
--> statement-breakpoint

-- ════════════════════════════════════════════════════════════════════════════
-- Políticas
-- ════════════════════════════════════════════════════════════════════════════

-- ── Tenencia ────────────────────────────────────────────────────────────────

create policy organizations_select on public.organizations for select to authenticated
  using (id in (select app.user_org_ids()));
create policy organizations_update on public.organizations for update to authenticated
  using (app.has_role(id, '{admin}')) with check (app.has_role(id, '{admin}'));

-- Perfiles: el propio y los de compañeros de alguna organización.
create policy profiles_select on public.profiles for select to authenticated
  using (
    id = auth.uid()
    or exists (select 1 from public.memberships m
               where m.user_id = profiles.id
                 and m.organization_id in (select app.user_org_ids()))
  );
create policy profiles_update on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

select app._policies_member_read('memberships', '{admin}');
-- El propio usuario puede cambiar su disponibilidad (is_available) — ver trigger de guardia.
create policy memberships_update_self on public.memberships for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

select app._policies_member_read('teams', '{admin,manager}');
select app._policies_member_read('team_members', '{admin,manager}');
select app._policies_member_read('working_hours', '{admin,manager}');
create policy working_hours_own on public.working_hours for all to authenticated
  using (membership_id = app.current_membership_id(organization_id))
  with check (membership_id = app.current_membership_id(organization_id));

select app._policies_role_only('invitations', '{admin}', '{admin}');
--> statement-breakpoint

-- ── Configuración (lectura miembros, escritura admin / admin+manager) ───────

select app._policies_member_read('whatsapp_accounts', '{admin}');
select app._policies_member_read('whatsapp_templates', '{admin}');
select app._policies_member_read('ai_agents', '{admin}');
select app._policies_member_read('knowledge_base_entries', '{admin}');
select app._policies_member_read('assignment_rules', '{admin}');
select app._policies_member_read('custom_field_definitions', '{admin}');
select app._policies_member_read('pipelines', '{admin,manager}');
select app._policies_member_read('stages', '{admin,manager}');
select app._policies_member_read('lost_reasons', '{admin,manager}');
select app._policies_member_read('stage_automations', '{admin,manager}');
select app._policies_member_read('quick_replies', '{admin,manager}');

-- Etiquetas: cualquiera crea/usa; solo gerentes editan o borran.
select app._policies_member_read('tags', '{admin,manager}');
create policy tags_insert_any on public.tags for insert to authenticated
  with check (organization_id in (select app.user_org_ids()));
--> statement-breakpoint

-- ── Campañas, gasto y links (marketing gestiona) ────────────────────────────

select app._policies_member_read('campaigns', '{admin,manager,marketing}');
select app._policies_member_read('ad_sets', '{admin,manager,marketing}');
select app._policies_member_read('ads', '{admin,manager,marketing}');
select app._policies_member_read('ad_spend', '{admin,manager,marketing}');
select app._policies_member_read('tracking_links', '{admin,manager,marketing}');
select app._policies_role_only('tracking_clicks', '{admin,manager,marketing}', '{}');
select app._policies_role_only('conversion_events', '{admin,marketing}', '{}');
-- webhook_events: solo lectura para admin (diagnóstico); escribe service_role.
create policy webhook_events_select on public.webhook_events for select to authenticated
  using (organization_id is not null and app.has_role(organization_id, '{admin}'));
--> statement-breakpoint

-- ── Contactos y atribución ──────────────────────────────────────────────────

create policy contacts_select on public.contacts for select to authenticated
  using (organization_id in (select app.user_org_ids()) and app.can_view_contact(id));
create policy contacts_insert on public.contacts for insert to authenticated
  with check (
    app.is_manager(organization_id)
    or (app.has_role(organization_id, '{agent}')
        and owner_membership_id = app.current_membership_id(organization_id))
  );
create policy contacts_update on public.contacts for update to authenticated
  using (organization_id in (select app.user_org_ids()) and app.can_view_contact(id)
         and not app.has_role(organization_id, '{marketing}'))
  with check (organization_id in (select app.user_org_ids()));
create policy contacts_delete on public.contacts for delete to authenticated
  using (app.is_manager(organization_id));

select app._policies_member_read('contact_tags', '{admin,manager}');
drop policy contact_tags_select on public.contact_tags;
drop policy contact_tags_insert on public.contact_tags;
drop policy contact_tags_delete on public.contact_tags;
create policy contact_tags_select on public.contact_tags for select to authenticated
  using (organization_id in (select app.user_org_ids()) and app.can_view_contact(contact_id));
create policy contact_tags_insert on public.contact_tags for insert to authenticated
  with check (organization_id in (select app.user_org_ids()) and app.can_view_contact(contact_id));
create policy contact_tags_delete on public.contact_tags for delete to authenticated
  using (organization_id in (select app.user_org_ids()) and app.can_view_contact(contact_id));

create policy attributions_select on public.attributions for select to authenticated
  using (organization_id in (select app.user_org_ids()) and app.can_view_contact(contact_id));
create policy attributions_write on public.attributions for all to authenticated
  using (app.is_manager(organization_id) or app.has_role(organization_id, '{marketing}'))
  with check (app.is_manager(organization_id) or app.has_role(organization_id, '{marketing}'));
--> statement-breakpoint

-- ── Inbox ───────────────────────────────────────────────────────────────────

create policy conversations_select on public.conversations for select to authenticated
  using (organization_id in (select app.user_org_ids())
         and app.can_view_assigned(organization_id, assigned_membership_id));
create policy conversations_insert on public.conversations for insert to authenticated
  with check (app.is_manager(organization_id));
-- Quien ve la conversación puede actualizarla (leer, tomar control), pero un asesor
-- no puede dejarla asignada a otra persona: el resultado debe seguir siendo visible.
create policy conversations_update on public.conversations for update to authenticated
  using (organization_id in (select app.user_org_ids())
         and app.can_view_assigned(organization_id, assigned_membership_id)
         and not app.has_role(organization_id, '{marketing}'))
  with check (app.can_view_assigned(organization_id, assigned_membership_id));
create policy conversations_delete on public.conversations for delete to authenticated
  using (app.has_role(organization_id, '{admin}'));

create policy conversation_tags_select on public.conversation_tags for select to authenticated
  using (app.can_view_conversation(conversation_id));
create policy conversation_tags_write on public.conversation_tags for all to authenticated
  using (app.can_view_conversation(conversation_id) and not app.has_role(organization_id, '{marketing}'))
  with check (app.can_view_conversation(conversation_id) and not app.has_role(organization_id, '{marketing}'));

create policy messages_select on public.messages for select to authenticated
  using (organization_id in (select app.user_org_ids()) and app.can_view_conversation(conversation_id));
-- Los usuarios solo insertan mensajes salientes propios o notas internas.
-- El envío real a WhatsApp y los cambios de estado los hace service_role.
create policy messages_insert on public.messages for insert to authenticated
  with check (
    app.can_view_conversation(conversation_id)
    and not app.has_role(organization_id, '{marketing}')
    and direction = 'outbound'
    and sender_type = 'user'
    and sender_membership_id = app.current_membership_id(organization_id)
  );
--> statement-breakpoint

-- ── Ventas ──────────────────────────────────────────────────────────────────

create policy opportunities_select on public.opportunities for select to authenticated
  using (organization_id in (select app.user_org_ids()) and app.can_view_opportunity(id));
create policy opportunities_insert on public.opportunities for insert to authenticated
  with check (
    app.is_manager(organization_id)
    or (app.has_role(organization_id, '{agent}')
        and owner_membership_id = app.current_membership_id(organization_id))
  );
create policy opportunities_update on public.opportunities for update to authenticated
  using (organization_id in (select app.user_org_ids()) and app.can_view_opportunity(id)
         and not app.has_role(organization_id, '{marketing}'))
  with check (
    app.is_manager(organization_id)
    or owner_membership_id = app.current_membership_id(organization_id)
  );
create policy opportunities_delete on public.opportunities for delete to authenticated
  using (app.is_manager(organization_id));

create policy stage_history_select on public.opportunity_stage_history for select to authenticated
  using (organization_id in (select app.user_org_ids()) and app.can_view_opportunity(opportunity_id));

create policy sales_select on public.sales for select to authenticated
  using (organization_id in (select app.user_org_ids()) and (
    app.is_manager(organization_id)
    or owner_membership_id = app.current_membership_id(organization_id)
  ));
create policy sales_insert on public.sales for insert to authenticated
  with check (
    app.is_manager(organization_id)
    or (app.has_role(organization_id, '{agent}')
        and owner_membership_id = app.current_membership_id(organization_id))
  );
create policy sales_update on public.sales for update to authenticated
  using (app.is_manager(organization_id)) with check (app.is_manager(organization_id));
create policy sales_delete on public.sales for delete to authenticated
  using (app.is_manager(organization_id));
--> statement-breakpoint

-- ── IA y asignación ─────────────────────────────────────────────────────────

create policy ai_runs_select on public.ai_runs for select to authenticated
  using (organization_id in (select app.user_org_ids()) and app.can_view_conversation(conversation_id));

create policy ai_suggestions_select on public.ai_suggestions for select to authenticated
  using (organization_id in (select app.user_org_ids()) and app.can_view_conversation(conversation_id));
create policy ai_suggestions_update on public.ai_suggestions for update to authenticated
  using (app.can_view_conversation(conversation_id) and not app.has_role(organization_id, '{marketing}'))
  with check (app.can_view_conversation(conversation_id));

create policy assignments_select on public.assignments for select to authenticated
  using (organization_id in (select app.user_org_ids()) and (
    app.is_manager(organization_id)
    or assigned_membership_id = app.current_membership_id(organization_id)
  ));
create policy assignments_insert on public.assignments for insert to authenticated
  with check (app.is_manager(organization_id));
--> statement-breakpoint

-- ── Tareas y metas ──────────────────────────────────────────────────────────

select app._policies_member_read('projects', '{admin,manager}');
select app._policies_member_read('task_lists', '{admin,manager}');

create policy tasks_select on public.tasks for select to authenticated
  using (organization_id in (select app.user_org_ids()) and app.can_view_task(id));
create policy tasks_insert on public.tasks for insert to authenticated
  with check (organization_id in (select app.user_org_ids())
              and (created_by_user_id = auth.uid() or app.is_manager(organization_id)));
create policy tasks_update on public.tasks for update to authenticated
  using (organization_id in (select app.user_org_ids()) and app.can_view_task(id))
  with check (organization_id in (select app.user_org_ids()));
create policy tasks_delete on public.tasks for delete to authenticated
  using (app.is_manager(organization_id) or created_by_user_id = auth.uid());

-- Tablas hijas de tareas: heredan la visibilidad de la tarea.
do $$
declare
  t text;
begin
  foreach t in array array['task_assignees', 'task_comments', 'task_attachments',
                           'task_checklist_items', 'task_tags'] loop
    execute format($p$create policy %I on public.%I for select to authenticated
      using (organization_id in (select app.user_org_ids()) and app.can_view_task(task_id))$p$,
      t || '_select', t);
    execute format($p$create policy %I on public.%I for insert to authenticated
      with check (organization_id in (select app.user_org_ids()) and app.can_view_task(task_id))$p$,
      t || '_insert', t);
    execute format($p$create policy %I on public.%I for delete to authenticated
      using (organization_id in (select app.user_org_ids()) and app.can_view_task(task_id))$p$,
      t || '_delete', t);
  end loop;
end
$$;
create policy task_comments_update on public.task_comments for update to authenticated
  using (author_user_id = auth.uid()) with check (author_user_id = auth.uid());
create policy task_checklist_items_update on public.task_checklist_items for update to authenticated
  using (app.can_view_task(task_id)) with check (app.can_view_task(task_id));

create policy goals_select on public.goals for select to authenticated
  using (organization_id in (select app.user_org_ids()) and app.can_view_goal(id));
create policy goals_write on public.goals for all to authenticated
  using (app.is_manager(organization_id)) with check (app.is_manager(organization_id));

create policy goal_progress_select on public.goal_progress for select to authenticated
  using (organization_id in (select app.user_org_ids()) and app.can_view_goal(goal_id));
-- Progreso manual: gerentes, o el dueño de una meta personal manual.
create policy goal_progress_insert on public.goal_progress for insert to authenticated
  with check (
    app.is_manager(organization_id)
    or exists (select 1 from public.goals g
               where g.id = goal_id and g.tracking = 'manual' and g.scope = 'person'
                 and g.membership_id = app.current_membership_id(g.organization_id))
  );
--> statement-breakpoint

-- ── Transversal ─────────────────────────────────────────────────────────────

create policy notifications_select on public.notifications for select to authenticated
  using (user_id = auth.uid());
create policy notifications_update on public.notifications for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy audit_log_select on public.audit_log for select to authenticated
  using (organization_id is not null and app.has_role(organization_id, '{admin}'));
--> statement-breakpoint

-- ════════════════════════════════════════════════════════════════════════════
-- Triggers
-- ════════════════════════════════════════════════════════════════════════════

-- updated_at automático en toda tabla que tenga la columna.
create or replace function app.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

do $$
declare
  r record;
begin
  for r in
    select c.table_name from information_schema.columns c
    join information_schema.tables t
      on t.table_schema = c.table_schema and t.table_name = c.table_name and t.table_type = 'BASE TABLE'
    where c.table_schema = 'public' and c.column_name = 'updated_at'
  loop
    execute format('drop trigger if exists set_updated_at on public.%I', r.table_name);
    execute format('create trigger set_updated_at before update on public.%I
                    for each row execute function app.set_updated_at()', r.table_name);
  end loop;
end
$$;
--> statement-breakpoint

-- Perfil automático al crear un usuario en Supabase Auth.
create or replace function app.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, email, full_name, avatar_url)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name'),
    new.raw_user_meta_data ->> 'avatar_url'
  )
  on conflict (id) do update set email = excluded.email;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function app.handle_new_user();
--> statement-breakpoint

-- Guardias de memberships:
--  * siempre debe quedar al menos un admin activo por organización;
--  * un usuario que se edita a sí mismo solo puede cambiar is_available.
create or replace function app.guard_memberships()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid := coalesce(old.organization_id, new.organization_id);
begin
  if tg_op = 'UPDATE' and auth.uid() is not null and old.user_id = auth.uid()
     and not app.has_role(old.organization_id, '{admin}') then
    if (new.role, new.is_active, new.organization_id, new.user_id, new.max_open_conversations,
        new.skills, new.languages)
       is distinct from
       (old.role, old.is_active, old.organization_id, old.user_id, old.max_open_conversations,
        old.skills, old.languages) then
      raise exception 'Solo puedes cambiar tu disponibilidad' using errcode = '42501';
    end if;
  end if;

  -- Borrado en cascada de la organización completa: no aplica la guardia.
  if tg_op = 'DELETE' and not exists (select 1 from public.organizations o where o.id = old.organization_id) then
    return old;
  end if;

  if (tg_op = 'DELETE' and old.role = 'admin' and old.is_active)
     or (tg_op = 'UPDATE' and old.role = 'admin' and old.is_active
         and (new.role <> 'admin' or not new.is_active)) then
    if not exists (select 1 from public.memberships m
                   where m.organization_id = v_org and m.role = 'admin' and m.is_active
                     and m.id <> old.id) then
      raise exception 'La organización debe conservar al menos un administrador'
        using errcode = '23514';
    end if;
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

create trigger guard_memberships
  before update or delete on public.memberships
  for each row execute function app.guard_memberships();
--> statement-breakpoint

-- Oportunidades: motivo de pérdida obligatorio, fechas de ganado/perdido e historial de etapas.
create or replace function app.opportunity_stage_rules()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_kind public.stage_kind;
  v_pipeline uuid;
begin
  if tg_op = 'INSERT' or new.stage_id is distinct from old.stage_id then
    select s.kind, s.pipeline_id into v_kind, v_pipeline
    from public.stages s where s.id = new.stage_id;

    if v_pipeline is distinct from new.pipeline_id then
      raise exception 'La etapa no pertenece al pipeline de la oportunidad' using errcode = '23514';
    end if;

    if v_kind = 'lost' and new.lost_reason_id is null then
      raise exception 'Debes indicar un motivo de pérdida' using errcode = '23514';
    end if;

    -- En UPDATE la fecha de cambio es ahora; en INSERT se respeta la recibida (importaciones).
    if tg_op = 'UPDATE' then
      new.stage_changed_at := now();
    end if;
    new.won_at := case when v_kind = 'won' then coalesce(new.won_at, now()) else null end;
    new.lost_at := case when v_kind = 'lost' then coalesce(new.lost_at, now()) else null end;
    if v_kind <> 'lost' then
      new.lost_reason_id := null;
    end if;
  end if;
  return new;
end;
$$;

create trigger opportunity_stage_rules
  before insert or update of stage_id, lost_reason_id on public.opportunities
  for each row execute function app.opportunity_stage_rules();

create or replace function app.opportunity_stage_history()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' or new.stage_id is distinct from old.stage_id then
    insert into public.opportunity_stage_history
      (organization_id, opportunity_id, from_stage_id, to_stage_id, changed_by_user_id, changed_at)
    values
      (new.organization_id, new.id,
       case when tg_op = 'UPDATE' then old.stage_id end,
       new.stage_id, auth.uid(), new.stage_changed_at);
  end if;
  return null;
end;
$$;

create trigger opportunity_stage_history
  after insert or update of stage_id on public.opportunities
  for each row execute function app.opportunity_stage_history();
--> statement-breakpoint

-- Auditoría genérica. Actor: usuario autenticado, o el valor de `app.actor_type`
-- ('ai' / 'system') que fijan los jobs con set_config antes de escribir.
create or replace function app.audit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.actor_type;
  v_row jsonb := to_jsonb(coalesce(new, old));
  v_org uuid;
begin
  v_org := case when tg_table_name = 'organizations' then (v_row ->> 'id')::uuid
                else (v_row ->> 'organization_id')::uuid end;

  -- Borrado en cascada de una organización: sus filas hijas no se auditan (la
  -- bitácora de esa org también se borra) y el borrado de la org queda sin org_id.
  if tg_op = 'DELETE' and v_org is not null
     and not exists (select 1 from public.organizations o where o.id = v_org) then
    if tg_table_name <> 'organizations' then
      return null;
    end if;
    v_org := null;
  end if;

  v_actor := case
    when auth.uid() is not null then 'user'
    else coalesce(nullif(current_setting('app.actor_type', true), ''), 'system')
  end::public.actor_type;

  insert into public.audit_log
    (organization_id, actor_type, actor_user_id, action, entity_type, entity_id, before, after)
  values (
    v_org,
    v_actor,
    auth.uid(),
    lower(tg_op),
    tg_table_name,
    v_row ->> 'id',
    case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end,
    case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end
  );
  return null;
end;
$$;

do $$
declare
  t text;
begin
  foreach t in array array['organizations', 'memberships', 'invitations', 'whatsapp_accounts',
                           'ai_agents', 'knowledge_base_entries', 'assignment_rules',
                           'pipelines', 'stages', 'opportunities', 'sales', 'contacts',
                           'ad_spend', 'goals'] loop
    execute format('drop trigger if exists audit on public.%I', t);
    execute format('create trigger audit after insert or update or delete on public.%I
                    for each row execute function app.audit()', t);
  end loop;
end
$$;
--> statement-breakpoint

-- ── Realtime (inbox y notificaciones). RLS también filtra los eventos. ──────

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table
      public.conversations, public.messages, public.notifications, public.ai_suggestions;
  end if;
end
$$;
