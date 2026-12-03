import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { getDb } from "@/server/db/client";
import {
  fakeWamid,
  inboundBatchPayload,
  inboundMessagePayload,
  statusPayload,
} from "@/server/whatsapp/fixtures";
import { ingestWhatsAppWebhook } from "@/server/whatsapp/ingest";
import { drainOutbox } from "@/server/whatsapp/send";
import { signPayload } from "@/server/whatsapp/signature";

/**
 * Integración contra la BD local con seeds: webhook firmado → webhook_events →
 * procesamiento (cola inline) → contacto, conversación, oportunidad y mensajes.
 * Cada prueba usa un teléfono aleatorio y todo se borra al final.
 */
const sql = postgres(process.env.DATABASE_URL!, { max: 2, onnotice: () => {} });
const SECRET = process.env.WHATSAPP_APP_SECRET!;
const PHONE_NUMBER_ID = "SEED_PHONE_NUMBER_ID";
const createdPhones: string[] = [];
const createdEvents: string[] = [];

function newWaId() {
  const wa = `5216649${String(Math.floor(Math.random() * 1e6)).padStart(6, "0")}`;
  createdPhones.push(`+52${wa.slice(3)}`);
  return wa;
}

async function send(payload: unknown, opts: { secret?: string } = {}) {
  const raw = JSON.stringify(payload);
  const result = await ingestWhatsAppWebhook(raw, signPayload(raw, opts.secret ?? SECRET));
  if (result.status === 200 && result.eventId) createdEvents.push(result.eventId);
  return result;
}

async function stateFor(phone: string) {
  const [contact] = await sql`select * from contacts where phone_e164 = ${phone}`;
  if (!contact) return { contact: null, conversation: null, messages: [], opportunities: [] };
  const [conversation] = await sql`select * from conversations where contact_id = ${contact.id}`;
  const messages =
    await sql`select * from messages where conversation_id = ${conversation!.id} order by created_at, id`;
  const opportunities = await sql`
    select o.*, s.name as stage_name from opportunities o join stages s on s.id = o.stage_id
    where o.contact_id = ${contact.id}`;
  return { contact, conversation, messages, opportunities };
}

beforeAll(async () => {
  const [acc] =
    await sql`select 1 from whatsapp_accounts where phone_number_id = ${PHONE_NUMBER_ID}`;
  if (!acc) throw new Error("Falta la cuenta de WhatsApp de los seeds: corre pnpm db:reset");
});

afterAll(async () => {
  if (createdPhones.length)
    await sql`delete from contacts where phone_e164 in ${sql(createdPhones)}`;
  if (createdEvents.length) await sql`delete from webhook_events where id in ${sql(createdEvents)}`;
  await sql.end();
  await (getDb() as unknown as { $client: postgres.Sql }).$client.end();
});

describe("webhook de WhatsApp", () => {
  it("crea contacto (E.164), conversación con IA, oportunidad en Nuevo y el mensaje", async () => {
    const from = newWaId();
    const res = await send(
      inboundMessagePayload(
        { phoneNumberId: PHONE_NUMBER_ID, from, profileName: "Karla Prueba" },
        { type: "text", body: "Hola, ¿precio?" },
      ),
    );
    expect(res).toMatchObject({ status: 200, duplicate: false });

    const st = await stateFor(createdPhones.at(-1)!);
    expect(st.contact).toMatchObject({
      wa_id: from,
      profile_name: "Karla Prueba",
      opt_in_status: "opted_in",
    });
    expect(st.conversation).toMatchObject({
      status: "open",
      handler: "ai",
      unread_count: 1,
      last_message_preview: "Hola, ¿precio?",
    });
    expect(st.conversation!.last_inbound_at).not.toBeNull();
    expect(st.messages).toHaveLength(1);
    expect(st.messages[0]).toMatchObject({
      direction: "inbound",
      sender_type: "contact",
      status: "received",
      body: "Hola, ¿precio?",
    });
    expect(st.opportunities).toHaveLength(1);
    expect(st.opportunities[0]).toMatchObject({
      stage_name: "Nuevo",
      conversation_id: st.conversation!.id,
    });

    const [event] =
      await sql`select processed_at, event_type, organization_id from webhook_events where id = ${res.status === 200 ? res.eventId : ""}`;
    expect(event!.processed_at).not.toBeNull();
    expect(event!.organization_id).toBe(st.conversation!.organization_id);
  });

  it("un reintento idéntico de Meta no duplica nada", async () => {
    const from = newWaId();
    const payload = inboundMessagePayload(
      { phoneNumberId: PHONE_NUMBER_ID, from },
      { type: "text", body: "uno" },
    );
    expect(await send(payload)).toMatchObject({ status: 200, duplicate: false });
    expect(await send(payload)).toMatchObject({ status: 200, duplicate: true });

    // Mismo wamid en otro cuerpo (p. ej. con otro timestamp de entrega): tampoco se duplica.
    const id = (payload.entry[0]!.changes[0]!.value as unknown as { messages: { id: string }[] })
      .messages[0]!.id;
    await send(
      inboundMessagePayload(
        { phoneNumberId: PHONE_NUMBER_ID, from, id, timestamp: new Date(Date.now() + 5000) },
        { type: "text", body: "uno" },
      ),
    );

    const st = await stateFor(createdPhones.at(-1)!);
    expect(st.messages).toHaveLength(1);
    expect(st.conversation!.unread_count).toBe(1);
  });

  it("ráfagas: varios mensajes y webhooks en paralelo → una sola conversación, todo guardado", async () => {
    const from = newWaId();
    await send(inboundBatchPayload({ phoneNumberId: PHONE_NUMBER_ID, from }, ["a", "b", "c"]));
    await Promise.all(
      ["d", "e"].map((body) =>
        send(
          inboundMessagePayload(
            { phoneNumberId: PHONE_NUMBER_ID, from, id: fakeWamid() },
            { type: "text", body },
          ),
        ),
      ),
    );
    const st = await stateFor(createdPhones.at(-1)!);
    expect(st.messages.map((m) => m.body).sort()).toEqual(["a", "b", "c", "d", "e"]);
    expect(st.conversation!.unread_count).toBe(5);
    const [{ n }] =
      await sql`select count(*)::int as n from conversations where contact_id = ${st.contact!.id}`;
    expect(n).toBe(1);
    expect(st.opportunities).toHaveLength(1);
  });

  it("firma inválida → 401 y no se guarda el evento", async () => {
    const from = newWaId();
    const payload = inboundMessagePayload(
      { phoneNumberId: PHONE_NUMBER_ID, from },
      { type: "text", body: "falsa" },
    );
    const res = await send(payload, { secret: "otro-secreto" });
    expect(res.status).toBe(401);
    const st = await stateFor(createdPhones.at(-1)!);
    expect(st.contact).toBeNull();
  });

  it("phone_number_id desconocido: se registra el motivo y no crea nada", async () => {
    const from = newWaId();
    const res = await send(
      inboundMessagePayload({ phoneNumberId: "NO_EXISTE", from }, { type: "text", body: "?" }),
    );
    expect(res.status).toBe(200);
    const [event] =
      await sql`select processed_at, error from webhook_events where id = ${res.status === 200 ? res.eventId : ""}`;
    expect(event!.processed_at).not.toBeNull();
    expect(event!.error).toMatch(/desconocido/);
    expect((await stateFor(createdPhones.at(-1)!)).contact).toBeNull();
  });

  it("BAJA marca opt-out y deja una nota de sistema", async () => {
    const from = newWaId();
    await send(
      inboundMessagePayload(
        { phoneNumberId: PHONE_NUMBER_ID, from },
        { type: "text", body: "BAJA" },
      ),
    );
    const st = await stateFor(createdPhones.at(-1)!);
    expect(st.contact!.opt_in_status).toBe("opted_out");
    expect(st.messages.some((m) => m.is_internal_note && m.sender_type === "system")).toBe(true);
  });

  it("los estados solo avanzan aunque lleguen desordenados", async () => {
    const from = newWaId();
    await send(
      inboundMessagePayload(
        { phoneNumberId: PHONE_NUMBER_ID, from },
        { type: "text", body: "hola" },
      ),
    );
    const st = await stateFor(createdPhones.at(-1)!);
    const wamid = fakeWamid("OUT");
    await sql`
      insert into messages (organization_id, conversation_id, wa_message_id, direction, sender_type, type, body, status)
      values (${st.conversation!.organization_id}, ${st.conversation!.id}, ${wamid}, 'outbound', 'ai', 'text', 'respuesta', 'sent')`;

    const base = { phoneNumberId: PHONE_NUMBER_ID };
    await send(statusPayload(base, { waMessageId: wamid, status: "read", recipient: from }));
    await send(
      statusPayload(base, {
        waMessageId: wamid,
        status: "delivered",
        recipient: from,
        timestamp: new Date(Date.now() - 1000),
      }),
    );
    await send(
      statusPayload(base, {
        waMessageId: wamid,
        status: "failed",
        recipient: from,
        error: { code: 1, title: "x" },
      }),
    );

    const [msg] =
      await sql`select status, delivered_at, read_at, error from messages where wa_message_id = ${wamid}`;
    expect(msg).toMatchObject({ status: "read", error: null });
    expect(msg!.read_at).not.toBeNull();
    expect(msg!.delivered_at).not.toBeNull();
  });

  it("guarda el medio entrante en Storage", async () => {
    const from = newWaId();
    await send(
      inboundMessagePayload(
        { phoneNumberId: PHONE_NUMBER_ID, from },
        { type: "image", mediaId: "SIM_MEDIA_IMAGE_test", caption: "mi piel" },
      ),
    );
    const st = await stateFor(createdPhones.at(-1)!);
    expect(st.messages[0]).toMatchObject({
      type: "image",
      body: "mi piel",
      media_id: "SIM_MEDIA_IMAGE_test",
    });
    expect(st.messages[0]!.media_path).toMatch(
      new RegExp(`^${st.conversation!.organization_id}/${st.conversation!.id}/.+\\.svg$`),
    );
    expect(st.conversation!.last_message_preview).toBe("📷 Foto: mi piel");
  });
});

describe("envío (outbox)", () => {
  it(
    "envía en orden los mensajes en cola y marca la primera respuesta",
    { timeout: 20_000 },
    async () => {
      const from = newWaId();
      await send(
        inboundMessagePayload(
          { phoneNumberId: PHONE_NUMBER_ID, from },
          { type: "text", body: "hola" },
        ),
      );
      const st = await stateFor(createdPhones.at(-1)!);
      const [member] =
        await sql`select m.id from memberships m join auth.users u on u.id = m.user_id where u.email = 'ana@growglow.test'`;
      for (const [i, body] of ["primero", "segundo", "#fail tercero", "cuarto"].entries()) {
        await sql`
        insert into messages (organization_id, conversation_id, direction, sender_type, sender_membership_id, type, body, status, created_at)
        values (${st.conversation!.organization_id}, ${st.conversation!.id}, 'outbound', 'user', ${member!.id}, 'text', ${body}, 'queued', now() + ${`${i} seconds`}::interval)`;
      }
      const result = await drainOutbox(st.conversation!.id);
      expect(result).toEqual({ sent: 3, failed: 1 });

      // En modo mock, drainOutbox espera los estados simulados (entregado → leído)
      // antes de terminar: en serverless un setTimeout suelto nunca correría.
      const out =
        await sql`select body, status, wa_message_id, sent_at, delivered_at, read_at from messages where conversation_id = ${st.conversation!.id} and direction = 'outbound' order by created_at`;
      expect(out.map((m) => [m.body, m.status])).toEqual([
        ["primero", "read"],
        ["segundo", "read"],
        ["#fail tercero", "failed"],
        ["cuarto", "read"],
      ]);
      expect(out[0]!.delivered_at).not.toBeNull();
      expect(out[0]!.read_at).not.toBeNull();
      expect(out[0]!.wa_message_id).toMatch(/^wamid\.MOCK\./);
      expect(out[0]!.sent_at.getTime()).toBeLessThanOrEqual(out[1]!.sent_at.getTime());

      const [conv] =
        await sql`select first_response_at, first_human_response_at from conversations where id = ${st.conversation!.id}`;
      expect(conv!.first_response_at).not.toBeNull();
      expect(conv!.first_human_response_at).not.toBeNull();

      // Idempotente: drenar otra vez no reenvía nada.
      expect(await drainOutbox(st.conversation!.id)).toEqual({ sent: 0, failed: 0 });
    },
  );
});
