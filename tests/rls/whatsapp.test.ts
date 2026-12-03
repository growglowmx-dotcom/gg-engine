/**
 * RLS de la Fase 2: rate limits, medios en Storage, webhooks, mensajes salientes
 * y la regresión de INSERT … RETURNING en contactos (drizzle/0004).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { asUser, count, membershipId, orgId, sql, USERS } from "./helpers";

let ORG: string;
let ANA: string;
let JORGE: string;
let anaConversation: string;
let jorgeConversation: string;

beforeAll(async () => {
  ORG = await orgId();
  ANA = await membershipId(USERS.ana);
  JORGE = await membershipId(USERS.jorge);
  const [a] = await sql`select id from conversations where assigned_membership_id = ${ANA} limit 1`;
  const [j] =
    await sql`select id from conversations where assigned_membership_id = ${JORGE} limit 1`;
  anaConversation = a!.id;
  jorgeConversation = j!.id;
});

afterAll(async () => {
  await sql.end();
});

describe("infraestructura privada", () => {
  it("rate_limits y app.rate_limit_hit no son accesibles para usuarios", async () => {
    await expect(asUser(USERS.admin, (tx) => tx`select * from rate_limits`)).rejects.toThrow(
      /permission denied/,
    );
    await expect(
      asUser(USERS.admin, (tx) => tx`select app.rate_limit_hit('x', 60, 1)`),
    ).rejects.toThrow(/permission denied/);
  });

  it("el bucket whatsapp-media es privado y sin lectura directa", async () => {
    const [bucket] = await sql`select public from storage.buckets where id = 'whatsapp-media'`;
    expect(bucket?.public).toBe(false);
    await asUser(USERS.admin, async (tx) => {
      expect(await count(tx, "storage.objects", "bucket_id = 'whatsapp-media'")).toBe(0);
    });
  });

  it("webhook_events: solo admin, y solo los de su organización", async () => {
    await sql`insert into webhook_events (organization_id, provider, external_id, payload, signature_valid)
              values (${ORG}, 'whatsapp', 'rls-test-evt', '{}'::jsonb, true)
              on conflict do nothing`;
    try {
      await asUser(USERS.admin, async (tx) => {
        expect(await count(tx, "webhook_events", "external_id = 'rls-test-evt'")).toBe(1);
      });
      await asUser(USERS.manager, async (tx) => {
        expect(await count(tx, "webhook_events")).toBe(0);
      });
      await asUser(USERS.otherOrgAdmin, async (tx) => {
        expect(await count(tx, "webhook_events", "external_id = 'rls-test-evt'")).toBe(0);
      });
    } finally {
      await sql`delete from webhook_events where external_id = 'rls-test-evt'`;
    }
  });
});

describe("mensajes desde el inbox", () => {
  it("el asesor envía y anota en su conversación, no en la de otro", async () => {
    await asUser(USERS.ana, async (tx) => {
      await tx`insert into messages (organization_id, conversation_id, direction, sender_type, sender_membership_id, type, body, status)
               values (${ORG}, ${anaConversation}, 'outbound', 'user', ${ANA}, 'text', 'hola', 'queued')`;
      await tx`insert into messages (organization_id, conversation_id, direction, sender_type, sender_membership_id, type, body, status, is_internal_note)
               values (${ORG}, ${anaConversation}, 'outbound', 'user', ${ANA}, 'text', 'nota', 'sent', true)`;
    });
    await expect(
      asUser(
        USERS.ana,
        (
          tx,
        ) => tx`insert into messages (organization_id, conversation_id, direction, sender_type, sender_membership_id, type, body, status)
                   values (${ORG}, ${jorgeConversation}, 'outbound', 'user', ${ANA}, 'text', 'intruso', 'queued')`,
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it("nadie puede hacerse pasar por la IA o por el contacto, ni cambiar estados", async () => {
    for (const sender of ["ai", "contact", "system"]) {
      await expect(
        asUser(
          USERS.manager,
          (
            tx,
          ) => tx`insert into messages (organization_id, conversation_id, direction, sender_type, type, body, status)
                     values (${ORG}, ${anaConversation}, 'outbound', ${sender}::message_sender, 'text', 'x', 'queued')`,
        ),
      ).rejects.toThrow(/row-level security/);
    }
    // Sin política de UPDATE en messages: el estado solo lo cambia el sistema.
    await asUser(USERS.admin, async (tx) => {
      const rows =
        await tx`update messages set status = 'read' where conversation_id = ${anaConversation} returning id`;
      expect(rows).toHaveLength(0);
    });
  });

  it("marketing no puede enviar aunque vea conversaciones", async () => {
    await expect(
      asUser(
        USERS.marketing,
        async (tx) => {
          const m = await membershipId(USERS.marketing);
          await tx`insert into messages (organization_id, conversation_id, direction, sender_type, sender_membership_id, type, body, status)
                   values (${ORG}, ${anaConversation}, 'outbound', 'user', ${m}, 'text', 'x', 'queued')`;
        },
        (tx) =>
          tx`update organizations set settings = settings || '{"marketing_can_view_conversations": true}' where id = ${ORG}`,
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it("el asesor no puede reasignar la conversación a otra persona", async () => {
    await expect(
      asUser(
        USERS.ana,
        (tx) =>
          tx`update conversations set assigned_membership_id = ${JORGE} where id = ${anaConversation}`,
      ),
    ).rejects.toThrow(/row-level security/);
  });
});

describe("contactos: INSERT … RETURNING (regresión 0004)", () => {
  it("el gerente crea y actualiza (upsert) contactos con RETURNING", async () => {
    await asUser(USERS.manager, async (tx) => {
      const [created] = await tx`
        insert into contacts (organization_id, phone_e164, name) values (${ORG}, '+526640000001', 'Nuevo')
        on conflict (organization_id, phone_e164) do update set name = excluded.name
        returning id, (xmax = 0) as inserted`;
      expect(created?.inserted).toBe(true);
      const [again] = await tx`
        insert into contacts (organization_id, phone_e164, name) values (${ORG}, '+526640000001', 'Otra vez')
        on conflict (organization_id, phone_e164) do update set name = excluded.name
        returning id, (xmax = 0) as inserted, name`;
      expect(again).toMatchObject({ id: created!.id, inserted: false, name: "Otra vez" });
    });
  });

  it("el asesor crea contactos propios (y los ve), no ajenos", async () => {
    await asUser(USERS.ana, async (tx) => {
      const [c] = await tx`insert into contacts (organization_id, phone_e164, owner_membership_id)
                           values (${ORG}, '+526640000002', ${ANA}) returning id`;
      expect(c?.id).toBeTruthy();
    });
    await expect(
      asUser(
        USERS.ana,
        (tx) => tx`insert into contacts (organization_id, phone_e164, owner_membership_id)
                   values (${ORG}, '+526640000003', ${JORGE}) returning id`,
      ),
    ).rejects.toThrow(/row-level security/);
  });
});
