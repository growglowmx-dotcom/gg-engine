# CLAUDE.md: gg-engine

CRM de ventas por WhatsApp con agente de IA para **GrowGlow MX**: inbox compartido, calificación con IA, pipeline, ROI por anuncio y tareas/metas del equipo. Multi-empresa desde el diseño (`organization_id` en todo).

@AGENTS.md

## Estado del roadmap

| Fase | Contenido                                                                 | Estado |
| ---- | ------------------------------------------------------------------------- | ------ |
| 1    | Base: auth, roles + RLS, layout, modelo de datos completo, seeds          | ✅     |
| 2    | WhatsApp: webhook, inbox realtime, envío/plantillas, contactos, simulador | ✅     |
| 3    | Atribución: links rastreables (Google/TikTok), referral de Meta CTWA      | ⏳     |
| 4    | Agente de IA: calificación, scoring, resumen, handoff, asignación         | ⏳     |
| 5    | Pipeline Kanban y automatizaciones                                        | ⏳     |
| 6    | Analítica y ROI (gasto manual/CSV)                                        | ⏳     |
| 7    | Tareas, vista de equipo y metas                                           | ⏳     |
| 8    | APIs de anuncios (gasto + conversiones), pulido, e2e, guía de deploy      | ⏳     |

Al cerrar cada fase: `pnpm check && pnpm test:rls && pnpm test:integration && pnpm e2e`, commit y resumen.

## Stack

- **Next.js 16** (App Router, Turbopack). **Ojo:** el middleware ahora se llama **Proxy** (`src/proxy.ts`). Antes de usar una API de Next, revisa `node_modules/next/dist/docs/`.
- TypeScript strict, **Tailwind v4**, **shadcn/ui** (estilo new-york sobre `radix-ui`), `next-themes`, `lucide-react`, `sonner`.
- **Supabase**: Auth, Postgres, Realtime y Storage. **Drizzle ORM** + drizzle-kit para el esquema y las migraciones.
- **Inngest** para jobs y colas (desde la Fase 2). **@anthropic-ai/sdk** con el modelo en `ANTHROPIC_MODEL` (Fase 4).
- Zod, date-fns + `@date-fns/tz`, libphonenumber-js. Tests: **Vitest** y **Playwright**.

## Comandos

```bash
pnpm dev                 # app en http://localhost:3000
pnpm supabase start      # stack local (Docker). `pnpm supabase status -o env` imprime las llaves
pnpm db:reset            # BORRA todo en local → migra → seed
pnpm db:migrate          # aplica drizzle/*.sql
pnpm db:seed             # datos de prueba (idempotente)
pnpm db:generate         # genera migración desde src/server/db/schema (revisar el SQL)
pnpm db:generate --custom --name=<nombre>   # migración SQL vacía (políticas, funciones, triggers)
pnpm lint | pnpm typecheck | pnpm test      # `pnpm check` corre los tres
pnpm test:rls            # tests de RLS contra la BD local (requiere stack + seed)
pnpm test:integration    # webhook → BD, envío en orden, medios (BD local, mock + cola inline)
pnpm wa:sim text "Hola"  # simula un mensaje entrante firmado (ver scripts/wa-simulator.ts)
pnpm e2e                 # Playwright (levanta `pnpm dev` si no está corriendo)
pnpm format              # prettier (+ orden de clases de Tailwind)
```

**Deploy (staging):** Vercel (Git: `main` → staging, ramas → previews; región `sfo1` en `vercel.json`) + Supabase West US. Las migraciones las aplica `.github/workflows/db.yml` con los secretos del GitHub Environment `staging` (al hacer push a `main` con cambios en `drizzle/`, o a mano con la opción de seed). Guía: `DEPLOY.md`. En Vercel, `DATABASE_URL` usa el pooler de transacción (6543); en GitHub, el session pooler (5432).

Usuarios de prueba (contraseña `SEED_DEFAULT_PASSWORD`, por defecto `GrowGlow2026!`):
`admin@growglow.test` (admin), `carlos@` / `daniela@` (gerentes), `ana@`, `luis@`, `mariana@`, `jorge@`, `valeria@` (asesores) y `paola@` (marketing), todos `@growglow.test`. También `admin@otra-empresa.test` (otra org, para probar aislamiento). Mailpit (correos locales): http://127.0.0.1:54324

### Particularidades de este entorno (contenedor de Claude Code)

- Docker no arranca solo: `dockerd &` antes de `pnpm supabase start`.
- ghcr.io está bloqueado. Las imágenes salen de Docker Hub: `SUPABASE_INTERNAL_IMAGE_REGISTRY=docker.io pnpm supabase start`.
- El registro de shadcn (ui.shadcn.com) está bloqueado: los componentes de `src/components/ui` están escritos a mano siguiendo shadcn. Si hay red, `pnpm dlx shadcn@latest add <comp>` funciona con `components.json`.
- Playwright: `PW_CHROMIUM_PATH=/opt/pw-browsers/chromium pnpm e2e`.
- graph.facebook.com y el CLI de Inngest están bloqueados: se trabaja en `WHATSAPP_MODE=mock` y cola `inline`.

## Estructura

```
drizzle/                 migraciones: 0000_init (generada), 0001_security (RLS/funciones/triggers),
                         0002/0003 WhatsApp (rate_limits, bucket whatsapp-media, pg_trgm), 0004 visibilidad por fila
scripts/                 migrate.ts, reset.ts, wa-simulator.ts, seed/ (data.ts = catálogo editable del negocio)
supabase/                config.jsonc del stack local + templates/ de correo (es)
src/proxy.ts             refresco de sesión + redirección optimista a /login
src/app/(auth)/          login, invite/[token], sin-acceso, sin-organizacion
src/app/(app)/           dashboard protegido: inbox, contacts, pipeline, analytics, tasks, team, goals, settings
src/app/auth/            callback (PKCE) y confirm (token_hash) de Supabase
src/app/api/             webhooks/whatsapp, inngest, media/[messageId] (URL firmada tras RLS), contacts/export
src/components/ui/       shadcn
src/components/layout/   sidebar, nav (MAIN_NAV / SETTINGS_NAV), user-menu, empty-state…
src/features/<módulo>/   actions.ts (server actions), queries.ts, components/
src/domain/              lógica pura y testeada: whatsapp.ts (ventana 24 h, estados, bajas, plantillas),
                         contacts-import.ts (CSV); atribución, scoring y asignación desde Fase 3
src/server/db/           schema/*.ts por dominio, client.ts, rls.ts (asUser), admin.ts (asSystem)
src/server/auth/         session.ts (getSession/requirePermission/withSession), permissions.ts
src/server/services/     operaciones privilegiadas (service role) con validación propia (invitations, rate-limit)
src/server/whatsapp/     client (interfaz) + cloud/mock, signature, payload (Zod), fixtures, ingest,
                         process-webhook, send (outbox), media (Storage)
src/server/jobs/         events, handlers, enqueue (inngest | inline con after()), functions (Inngest)
src/lib/                 env.ts (Zod), phone.ts (E.164), money.ts, dates.ts (TZ), supabase/
tests/unit | rls | integration | e2e
```

## Convenciones

- **UI en español, código en inglés** (nombres de variables, tablas y columnas). Mensajes de error de la BD en español (`raise exception '…'`).
- **Multi-empresa:** toda tabla de negocio lleva `organization_id` con índice que empieza por esa columna. Siempre filtra también por `session.org.id` en las consultas, aunque RLS ya proteja.
- **Acceso a datos:**
  - UI, Server Components y Server Actions → `withSession((tx, session) => …)` o `asUser(session.claims, tx => …)`. Corre como el rol `authenticated` con el JWT del usuario, así que **RLS aplica**.
  - Webhooks, jobs y operaciones privilegiadas → `asSystem("system" | "ai", tx => …)` desde `src/server/db/admin.ts` o `src/server/services/*`. Salta RLS: valida permisos a mano. ESLint prohíbe importarlos en componentes y páginas.
  - El cliente Supabase del navegador solo se usa para Auth y Realtime.
- **Permisos:** RLS (`drizzle/0001_security.sql`) es la fuente de verdad. `src/server/auth/permissions.ts` refleja lo mismo para la UI (menú y `requirePermission`). Si cambias uno, cambia el otro y sus tests.
- **Server Actions** devuelven `{ ok: true } | { ok: false, error }`, validan con Zod y llaman `requirePermission` al inicio. Los errores de Postgres pasan por `dbErrorMessage()`.
- **Fechas:** `timestamptz` en UTC. Se muestran con `formatInTz(date, session.org.timezone)`. Para rangos de "día" usa `dayRangeUtc`.
- **Dinero:** `numeric(14,2)` + `currency`. Se formatea con `formatMoney(amount, org.currency, org.locale)`.
- **Teléfonos:** siempre `normalizePhone()` → E.164 antes de guardar o buscar (deduplicación de contactos). Convierte `521…` de WhatsApp MX a `+52…`.
- **Secretos:** solo en `.env.local` (ignorado). Toda variable nueva va documentada en `.env.example` y validada en `src/lib/env.ts`. Los tokens de WhatsApp por organización van en Supabase Vault (`whatsapp_accounts.vault_secret_id`).
- **Componentes:** server por defecto; `"use client"` solo cuando hace falta. Usa `data-testid` en lo que prueban los e2e.
- **Páginas a pantalla completa** (inbox): el contenedor raíz lleva `data-fullbleed` y el layout quita padding y scroll.
- **Políticas RLS que dependen de la fila:** no busques la fila por id dentro de la política (`can_view_x(id)`): en `INSERT … RETURNING` la fila nueva no es visible para la función. Pasa los valores de la fila (`can_view_contact_row(id, organization_id, owner_membership_id)`).

### WhatsApp (Fase 2)

- **Recepción:** `POST /api/webhooks/whatsapp` → firma `X-Hub-Signature-256` → `webhook_events` (dedupe por sha256 del cuerpo) → job `whatsapp/webhook.received` → `processWebhookEvent` (contacto por E.164, conversación abierta, oportunidad en la 1.ª etapa, mensaje con dedupe por `wa_message_id`, estados que solo avanzan, BAJA/ALTA). Responde 200 de inmediato.
- **Envío:** las acciones insertan el mensaje `queued` con RLS (`asUser`) y encolan `whatsapp/outbox.drain`, que envía en orden por conversación (advisory lock + concurrencia 1 en Inngest). Rate limit: 30 envíos/min por usuario (`app.rate_limit_hit`).
- **Ventana de 24 h y opt-out** en `src/domain/whatsapp.ts` (`canSend`): fuera de ventana solo plantillas aprobadas; marketing bloqueado si el contacto pidió la baja.
- **Modos:** `WHATSAPP_MODE` (`auto` = cloud si hay token) y `QUEUE_MODE` (`auto` = inngest si hay `INNGEST_EVENT_KEY`/`INNGEST_DEV`). El mock simula wamids, entregado (1.5 s) y leído (4 s); un texto que empieza con `#fail` falla a propósito.
- **Medios:** bucket privado `whatsapp-media` (`org/conversación/mensaje.ext`). Se sirven por `/api/media/[id]`, que valida con RLS y redirige a una URL firmada de 5 min.
- **Serverless:** en modo mock, `drainOutbox` espera los estados simulados antes de terminar (un `setTimeout` suelto no correría en Vercel). Los adjuntos que sube el equipo tienen un límite de `MAX_UPLOAD_BYTES` (4 MB) por el límite de 4.5 MB por petición de Vercel.
- **Simulador:** `pnpm wa:sim …` o Configuración → WhatsApp (solo admin, solo en desarrollo o modo mock). Payloads en `src/server/whatsapp/fixtures.ts`.
- **Realtime:** `InboxRealtime` escucha `postgres_changes` (RLS del usuario) y hace `router.refresh()` con debounce.

### Cómo agregar una tabla nueva

1. Defínela en `src/server/db/schema/<dominio>.ts` con `organization_id` e índices, y expórtala en `index.ts`.
2. `pnpm db:generate --name=<cambio>` y revisa el SQL.
3. Crea una migración custom con `alter table … enable row level security` y sus políticas (reusa `app._policies_member_read(tabla, roles)` o las funciones `app.can_view_*`). Si tiene `updated_at`, agrega el trigger `app.set_updated_at`; si es sensible, el trigger `app.audit`.
4. Agrega tests en `tests/rls/` para cada rol relevante, y el permiso de UI si aplica.
5. `pnpm db:reset && pnpm test:rls`.

## Decisiones de arquitectura

1. **Drizzle en vez de Prisma:** SQL-first. Políticas, funciones y triggers viven en migraciones versionadas. No hay binario de motor (mejor en serverless) y las consultas se pueden ejecutar dentro de una transacción con el JWT del usuario.
2. **RLS también para el servidor:** `asUser` hace `set_config('request.jwt.claims')` + `set local role authenticated` por transacción. Un bug en una consulta del servidor no expone datos de otro rol u organización.
3. **Funciones de visibilidad `SECURITY DEFINER`** (`app.can_view_assigned`, `can_view_contact`, `can_view_conversation`, `can_view_opportunity`, `can_view_task`, `can_view_goal`) con `search_path = ''`: evitan recursión entre políticas y centralizan las reglas por rol.
4. **Visibilidad por rol:** admin y gerente ven todo; el asesor ve lo asignado a su membership; marketing no ve conversaciones salvo `organizations.settings.marketing_can_view_conversations`. Lo no asignado solo lo ven los asesores si `settings.agents_can_see_unassigned`. La analítica para marketing llegará como RPCs agregadas (Fase 6).
5. **Inngest** para jobs: corre en Vercel sin worker, con reintentos, debounce por conversación (agrupar ráfagas antes de llamar a la IA) y crons.
6. **Cache Components desactivado** (`next.config.ts`): todo el dashboard depende de la sesión, así que se renderiza dinámico por request.
7. **Atribución por "toques"** (`attributions`, con `touch` first/last) y la jerarquía `campaigns → ad_sets → ads` compartida con `ad_spend`: ROI por anuncio con joins simples.
8. **Subtareas = `tasks.parent_task_id`:** mismas vistas, estados y asignación que una tarea.
9. **Auditoría por triggers** (`app.audit`): el actor es el usuario autenticado, o `app.actor_type` ('ai' / 'system') que fija `asSystem`.
10. **Reglas de negocio en la BD:** motivo de pérdida obligatorio, siempre un admin por org, historial de etapas automático y una conversación abierta por contacto y número.
11. **Auth:** email + contraseña y enlace mágico (`shouldCreateUser: false`: solo invitados). Las invitaciones usan una tabla propia con token + correo de Supabase; las plantillas de `supabase/templates` apuntan a `/auth/confirm` (en producción hay que copiarlas al dashboard).
12. **WhatsApp detrás de una interfaz** (`cloud` / `mock`) y **cola con dos modos** (`inngest` / `inline`): todo se prueba en local y en CI sin número real ni servicios externos; los dos modos ejecutan los mismos handlers.
13. **Inbox con Server Components + Realtime → `router.refresh()`:** una sola fuente de verdad (consultas con RLS en el servidor) y actualización optimista solo para lo que envía el usuario.

## Supuestos pendientes de confirmar

- **Industria:** los seeds usan una clínica de estética / skincare en Baja California (`scripts/seed/data.ts`). Cambiar ahí si el giro es otro.
- **Token de WhatsApp por organización:** hoy se usa `WHATSAPP_ACCESS_TOKEN` del entorno para todos los números; pasar a Supabase Vault en la Fase 8.
