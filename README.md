# GG Engine: CRM de ventas por WhatsApp con IA

CRM para equipos que venden por WhatsApp: los leads llegan de Meta, Google y TikTok Ads con su atribución. Un agente de IA los responde, califica y traspasa a un asesor, y en un solo dashboard ves el pipeline, el ROI por anuncio y las tareas y metas del equipo.

> Estado: **Fase 1 (base)**. Incluye auth, roles con RLS, layout, modelo de datos completo y datos de prueba. El roadmap y las convenciones están en [CLAUDE.md](./CLAUDE.md).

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

## Calidad

```bash
pnpm check
```

```bash
pnpm test:rls
```

```bash
pnpm e2e
```

`pnpm check` corre lint, typecheck y tests unitarios. `test:rls` prueba las políticas de seguridad contra Postgres real, y `e2e` los flujos en el navegador.

## Seguridad

- Permisos aplicados con **Row Level Security** en Postgres (no solo en el frontend), probados por rol en `tests/rls/`.
- Secretos solo en variables de entorno (`.env.local`, ignorado por git). Ver `.env.example`.
