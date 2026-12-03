# Deploy: staging en Vercel + Supabase

Ambiente de **prueba** con datos ficticios y WhatsApp simulado. Toma unos 15 minutos. Las llaves solo se pegan en Supabase, GitHub y Vercel: **nunca** en el repo ni en el chat.

**Resultado:**

- `main` se publica en una URL fija de staging.
- Cada rama o PR tiene su propia URL de preview.

## 1. Supabase: crear el proyecto

1. Entra a <https://supabase.com/dashboard> y crea un proyecto (**New project**):
   - **Name:** `gg-engine-staging`.
   - **Database password:** genera una y guárdala en tu gestor de contraseñas.
   - **Region:** _West US (North California)_, la más cercana a Tijuana.
2. Cuando termine de crearse (unos 2 min), copia lo siguiente (no lo pegues en ningún chat):

| Dónde                                                 | Qué copiar                 | Variable                        |
| ----------------------------------------------------- | -------------------------- | ------------------------------- |
| Project Settings → API → Project URL                  | `https://xxxx.supabase.co` | `NEXT_PUBLIC_SUPABASE_URL`      |
| Project Settings → API Keys → `anon` / publishable    | llave pública              | `NEXT_PUBLIC_SUPABASE_ANON_KEY` |
| Project Settings → API Keys → `service_role` / secret | llave secreta              | `SUPABASE_SERVICE_ROLE_KEY`     |
| **Connect** → **Session pooler** (puerto 5432)        | cadena `postgresql://…`    | `DATABASE_URL` en **GitHub**    |
| **Connect** → **Transaction pooler** (puerto 6543)    | cadena `postgresql://…`    | `DATABASE_URL` en **Vercel**    |

En las dos cadenas, reemplaza `[YOUR-PASSWORD]` por la contraseña de la BD.

## 2. GitHub: secretos y migraciones

1. En el repo, ve a **Settings → Environments → New environment** y llámalo `staging`.
2. En **Environment secrets** agrega:
   - `DATABASE_URL`: la del **Session pooler** (5432).
   - `NEXT_PUBLIC_SUPABASE_URL`.
   - `SUPABASE_SERVICE_ROLE_KEY`.
   - `SEED_DEFAULT_PASSWORD`: la contraseña que tendrán **todos** los usuarios de prueba en staging. Usa una larga y propia, **no** `GrowGlow2026!`, que es pública en el repo.
3. Ve a **Actions → DB (staging) → Run workflow**, marca **Cargar datos de prueba** y elige la rama:
   - `main` si la Fase 2 ya está mezclada.
   - Si no, `fase-2-whatsapp` o `deploy-staging`.

   Esto aplica las migraciones y crea la organización GrowGlow MX con sus usuarios, contactos y conversaciones.

Después, cada push a `main` que cambie `drizzle/` aplica las migraciones solo.

## 3. Vercel: publicar la app

1. Entra a <https://vercel.com/new> e importa el repo `growglowmx-dotcom/gg-engine`. Si no aparece, autoriza a Vercel en tu cuenta u organización de GitHub. Vercel detecta Next.js y pnpm solo.
2. En **Environment Variables** agrega lo siguiente para _Production_ y _Preview_:

| Variable                        | Valor                                                                                                    |
| ------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`      | Project URL de Supabase                                                                                  |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | llave anon / publishable                                                                                 |
| `SUPABASE_SERVICE_ROLE_KEY`     | llave service_role                                                                                       |
| `DATABASE_URL`                  | **Transaction pooler** (6543)                                                                            |
| `NEXT_PUBLIC_APP_URL`           | `https://<proyecto>.vercel.app`. Si aún no la sabes, ponla después del primer deploy y haz **Redeploy**. |
| `WHATSAPP_MODE`                 | `mock`: sin número real, con simulador                                                                   |
| `WHATSAPP_APP_SECRET`           | texto aleatorio largo (ver abajo)                                                                        |
| `WHATSAPP_VERIFY_TOKEN`         | otro texto aleatorio                                                                                     |
| `QUEUE_MODE`                    | `inline`: sin Inngest por ahora                                                                          |

Para generar los textos aleatorios puedes usar `openssl rand -hex 32` en tu terminal o cualquier generador de contraseñas.

3. Da clic en **Deploy**. Las funciones corren en `sfo1` (San Francisco), según `vercel.json`, cerca de la BD.

## 4. Supabase: URLs de Auth y correos

1. Ve a **Authentication → URL Configuration**:
   - **Site URL:** `https://<proyecto>.vercel.app`.
   - **Redirect URLs:** agrega `https://<proyecto>.vercel.app/**` y, para los previews, `https://*-<tu-equipo-en-vercel>.vercel.app/**`.
2. En **Authentication → Emails → Templates**, copia el contenido de `supabase/templates/magic_link.html` (en _Magic Link_) y de `supabase/templates/invite.html` (en _Invite user_). Asuntos: "Tu enlace para entrar a GG Engine" y "Te invitaron a GG Engine".

## 5. Probar

1. Abre la URL de Vercel y entra con `admin@growglow.test` y tu `SEED_DEFAULT_PASSWORD`. Los demás usuarios están en el README.
2. Ve a **Configuración → WhatsApp → Simulador** y manda un mensaje.
3. En otra pestaña, como `carlos@growglow.test`, el mensaje aparece en el **Inbox** en tiempo real.
4. Responde: la palomita pasa a entregado y luego a leído (simulado).

## Limitaciones de staging

- **Correos:** el SMTP incluido en Supabase manda pocos correos por hora (enlace mágico, invitaciones). Para más volumen, configura un SMTP propio (por ejemplo Resend) en Authentication → SMTP. Queda pendiente para la Fase 8.
- **Adjuntos:** máximo 4 MB, por el límite de 4.5 MB por petición de Vercel. La Fase 8 sube directo a Storage.
- **Cola inline:** sin reintentos automáticos. Para producción conviene Inngest: `INNGEST_EVENT_KEY` e `INNGEST_SIGNING_KEY`, con `QUEUE_MODE=auto`.
- **WhatsApp real:** cambia `WHATSAPP_MODE` a `auto` y llena `WHATSAPP_ACCESS_TOKEN` y `WHATSAPP_PHONE_NUMBER_ID`. Registra el webhook `https://<proyecto>.vercel.app/api/webhooks/whatsapp` con tu `WHATSAPP_VERIFY_TOKEN` en Meta. El simulador se desactiva solo.

## Problemas comunes

| Síntoma                                       | Causa probable                                                         |
| --------------------------------------------- | ---------------------------------------------------------------------- |
| La app truena al cargar                       | Falta alguna variable de la tabla en Vercel, o se agregó sin redeploy. |
| El login regresa a `/login` o el enlace falla | Site URL o Redirect URLs de Supabase sin la URL de Vercel.             |
| "prepared statement … does not exist"         | `DATABASE_URL` de Vercel no es el pooler de transacción (6543).        |
| El workflow dice "Falta el secreto"           | El secreto no está en el ambiente `staging` de GitHub.                 |
| El inbox no se actualiza solo                 | Las migraciones no corrieron (publicación de Realtime en `0001`).      |
