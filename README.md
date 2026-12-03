# GG Engine: CRM de ventas por WhatsApp con IA

CRM para equipos que venden por WhatsApp: los leads llegan de Meta, Google y TikTok Ads con su atribución. Un agente de IA los responde, califica y traspasa a un asesor, y en un solo dashboard ves el pipeline, el ROI por anuncio y las tareas y metas del equipo.

> Estado: **Fase 2 (WhatsApp)**. Además de la base (auth, roles con RLS, modelo de datos, seeds) ya hay webhook de WhatsApp, inbox compartido en tiempo real, envío de mensajes y plantillas, contactos con importación/exportación CSV y un simulador para probar sin número real. El roadmap y las convenciones están en [CLAUDE.md](./CLAUDE.md).

## Requisitos

- Node.js 22+ y pnpm 10+
- Docker (para el stack local de Supabase)

## Arranque rápido

```bash
pnpm install
```

```bash
pnpm supabase start
```

```bash
cp .env.example .env.local
```

Copia en `.env.local` las llaves que imprime `pnpm supabase status -o env` (`ANON_KEY` → `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SERVICE_ROLE_KEY` → `SUPABASE_SERVICE_ROLE_KEY`). Después:

```bash
pnpm db:reset
```

```bash
pnpm dev
```

Abre http://localhost:3000 y entra con `admin@growglow.test` / `GrowGlow2026!`. Los demás usuarios de prueba (gerentes, asesores, marketing) están en [CLAUDE.md](./CLAUDE.md#comandos).

## Probar WhatsApp sin número real

Sin `WHATSAPP_ACCESS_TOKEN` la app trabaja en **modo simulado**: los envíos no salen a Meta y los estados (entregado, leído) se simulan. Para "recibir" mensajes:

```bash
pnpm wa:sim text "Hola, ¿precio del hydrafacial?" --from 5216641112233 --name "Karla"
```

```bash
pnpm wa:sim referral "Vi su anuncio" --ad 120210000000121
```

O desde **Configuración → WhatsApp → Simulador** (como admin). Abre el **Inbox** con otro usuario y verás llegar el mensaje en tiempo real.

Para conectar un número real: llena `WHATSAPP_*` en `.env.local`, registra la URL del webhook (`/api/webhooks/whatsapp`) y el verify token en Meta, y actualiza el phone number ID en Configuración → WhatsApp.

## Calidad

```bash
pnpm check
```

```bash
pnpm test:rls
```

```bash
pnpm test:integration
```

```bash
pnpm e2e
```

`pnpm check` corre lint, typecheck y tests unitarios. `test:rls` prueba las políticas de seguridad contra Postgres real, `test:integration` el webhook y el envío contra la BD local, y `e2e` los flujos en el navegador.

## Deploy (staging)

Guía paso a paso para publicar un ambiente de prueba en **Vercel + Supabase**, con migraciones desde GitHub Actions (`DB (staging)`): [DEPLOY.md](./DEPLOY.md).

## Seguridad

- Permisos aplicados con **Row Level Security** en Postgres (no solo en el frontend), probados por rol en `tests/rls/`.
- Secretos solo en variables de entorno (`.env.local`, ignorado por git). Ver `.env.example`.
- Webhooks validados con firma HMAC (`X-Hub-Signature-256`), deduplicados y con rate limit. Los medios viven en un bucket privado y se sirven con URLs firmadas tras validar permisos.
