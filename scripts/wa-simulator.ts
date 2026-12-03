/**
 * Simulador de webhooks de WhatsApp Cloud API (sin número real).
 *
 *   pnpm wa:sim text "Hola, ¿precio del hydrafacial?"
 *   pnpm wa:sim text "Hola" --from 5216641112233 --name "Karla"
 *   pnpm wa:sim image --caption "Así tengo la piel"
 *   pnpm wa:sim audio | document | location
 *   pnpm wa:sim referral "Vi su anuncio" --ad 120210000000121
 *   pnpm wa:sim status <wamid> delivered|read|failed
 *   pnpm wa:sim burst 5          # 5 mensajes seguidos (orden y agrupación)
 *   pnpm wa:sim duplicate        # el mismo payload dos veces (dedupe)
 *   pnpm wa:sim bad-signature    # debe responder 401
 *
 * Opciones: --url (def. NEXT_PUBLIC_APP_URL), --phone-number-id (def. SEED_PHONE_NUMBER_ID).
 * Firma con WHATSAPP_APP_SECRET (o el secreto de desarrollo en modo mock).
 */
import "./_env";

import { parseArgs } from "node:util";

import {
  fakeWamid,
  inboundBatchPayload,
  inboundMessagePayload,
  statusPayload,
  type InboundFixture,
} from "../src/server/whatsapp/fixtures";
import { signPayload } from "../src/server/whatsapp/signature";

const DEV_SECRET = "dev-only-whatsapp-app-secret"; // = DEV_WHATSAPP_APP_SECRET en src/lib/env.ts

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    url: { type: "string" },
    "phone-number-id": { type: "string" },
    from: { type: "string", default: "5216641234567" },
    name: { type: "string", default: "Cliente de prueba" },
    caption: { type: "string" },
    ad: { type: "string", default: "120210000000121" },
    reply: { type: "string" },
  },
});

const [command = "text", ...rest] = positionals;
const baseUrl = values.url ?? process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
const endpoint = `${baseUrl.replace(/\/$/, "")}/api/webhooks/whatsapp`;
const secret = process.env.WHATSAPP_APP_SECRET || DEV_SECRET;
const base: InboundFixture = {
  phoneNumberId:
    values["phone-number-id"] ?? process.env.WHATSAPP_PHONE_NUMBER_ID ?? "SEED_PHONE_NUMBER_ID",
  from: values.from!,
  profileName: values.name,
  contextId: values.reply,
};

async function post(payload: unknown, opts: { badSignature?: boolean } = {}) {
  const body = JSON.stringify(payload);
  const signature = opts.badSignature
    ? signPayload(body, "firma-incorrecta")
    : signPayload(body, secret);
  const res = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Hub-Signature-256": signature },
    body,
  });
  const text = await res.text();
  console.log(`→ ${res.status} ${text}`);
  return { status: res.status, body };
}

function idOf(payload: ReturnType<typeof inboundMessagePayload>) {
  const value = payload.entry[0]!.changes[0]!.value as { messages?: Array<{ id: string }> };
  const msg = value.messages ?? [];
  return msg[0]!.id;
}

async function main() {
  console.log(
    `Webhook: ${endpoint}  |  phone_number_id=${base.phoneNumberId}  |  from=${base.from}`,
  );
  switch (command) {
    case "text": {
      const p = inboundMessagePayload(base, {
        type: "text",
        body: rest.join(" ") || "Hola, quiero información 👋",
      });
      await post(p);
      console.log(`wamid: ${idOf(p)}`);
      break;
    }
    case "image":
    case "audio":
    case "video":
      await post(inboundMessagePayload(base, { type: command, caption: values.caption }));
      break;
    case "document":
      await post(
        inboundMessagePayload(base, {
          type: "document",
          filename: "estudios.pdf",
          caption: values.caption,
        }),
      );
      break;
    case "location":
      await post(
        inboundMessagePayload(base, {
          type: "location",
          latitude: 32.5149,
          longitude: -117.0382,
          name: "Zona Río",
          address: "Blvd. Agua Caliente, Tijuana",
        }),
      );
      break;
    case "referral":
      await post(
        inboundMessagePayload(
          base,
          { type: "text", body: rest.join(" ") || "Hola, vi su anuncio y quiero más información" },
          { sourceId: values.ad! },
        ),
      );
      break;
    case "status": {
      const [wamid, status = "delivered"] = rest;
      if (!wamid) throw new Error("Uso: pnpm wa:sim status <wamid> <sent|delivered|read|failed>");
      await post(
        statusPayload(base, {
          waMessageId: wamid,
          status: status as "sent" | "delivered" | "read" | "failed",
          recipient: base.from,
          error: status === "failed" ? { code: 131026, title: "Message undeliverable" } : undefined,
        }),
      );
      break;
    }
    case "burst": {
      const n = Number(rest[0] ?? 5);
      const bodies = Array.from({ length: n }, (_, i) => `Mensaje ${i + 1} de ${n}`);
      // Mitad en un solo webhook, mitad en webhooks separados en paralelo.
      await post(inboundBatchPayload(base, bodies.slice(0, Math.ceil(n / 2))));
      await Promise.all(
        bodies
          .slice(Math.ceil(n / 2))
          .map((body) =>
            post(inboundMessagePayload({ ...base, id: fakeWamid() }, { type: "text", body })),
          ),
      );
      break;
    }
    case "duplicate": {
      const p = inboundMessagePayload(base, { type: "text", body: "Este mensaje llega dos veces" });
      await post(p);
      await post(p);
      break;
    }
    case "bad-signature":
      await post(inboundMessagePayload(base, { type: "text", body: "No debería guardarse" }), {
        badSignature: true,
      });
      break;
    default:
      throw new Error(`Comando desconocido: ${command}`);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
