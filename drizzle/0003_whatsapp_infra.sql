-- ════════════════════════════════════════════════════════════════════════════
-- 0003_whatsapp_infra — Fase 2: rate limiting, Storage de medios y búsqueda.
-- ════════════════════════════════════════════════════════════════════════════

-- ── rate_limits: sin acceso para usuarios (RLS sin políticas) ───────────────
alter table public.rate_limits enable row level security;
revoke all on table public.rate_limits from anon, authenticated;

-- Ventana fija. Devuelve true si la llamada está permitida.
-- Solo la usa el servidor (asSystem): no se concede a authenticated.
create or replace function app.rate_limit_hit(p_key text, p_window_seconds int, p_max int)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_window timestamptz := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  v_count int;
begin
  insert into public.rate_limits as rl (key, window_start, count)
  values (p_key, v_window, 1)
  on conflict (key) do update
    set count = case when rl.window_start = v_window then rl.count + 1 else 1 end,
        window_start = v_window
  returning count into v_count;
  return v_count <= p_max;
end;
$$;
revoke all on function app.rate_limit_hit(text, int, int) from public, authenticated;
--> statement-breakpoint

-- ── Bucket privado de medios de WhatsApp ────────────────────────────────────
-- Sin políticas en storage.objects para authenticated: los archivos solo se leen
-- con URLs firmadas que genera el servidor después de validar la visibilidad (RLS).
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'buckets') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('whatsapp-media', 'whatsapp-media', false, 104857600, null)
    on conflict (id) do update set public = false;
  end if;
end
$$;
--> statement-breakpoint

-- ── Búsqueda de contactos por nombre / teléfono (ILIKE '%…%') ───────────────
create extension if not exists pg_trgm with schema extensions;
create index if not exists contacts_name_trgm_idx
  on public.contacts using gin (name extensions.gin_trgm_ops);
create index if not exists contacts_phone_trgm_idx
  on public.contacts using gin (phone_e164 extensions.gin_trgm_ops);
create index if not exists messages_conversation_status_idx
  on public.messages (conversation_id) where status = 'queued';
