import { describe, expect, it } from "vitest";

import {
  inboundBatchPayload,
  inboundMessagePayload,
  statusPayload,
} from "@/server/whatsapp/fixtures";
import { parseWebhookPayload } from "@/server/whatsapp/payload";
import { signPayload, verifySignature } from "@/server/whatsapp/signature";

const base = { phoneNumberId: "PNID_1", from: "5216641234567", profileName: "Karla" };

describe("firma X-Hub-Signature-256", () => {
  const body = JSON.stringify(inboundMessagePayload(base, { type: "text", body: "hola" }));
  const secret = "s3cr3t";

  it("acepta una firma válida", () => {
    expect(verifySignature(body, signPayload(body, secret), secret)).toBe(true);
  });
  it("rechaza secreto incorrecto, cuerpo alterado o formato inválido", () => {
    expect(verifySignature(body, signPayload(body, "otro"), secret)).toBe(false);
    expect(verifySignature(`${body} `, signPayload(body, secret), secret)).toBe(false);
    expect(verifySignature(body, "sha1=abc", secret)).toBe(false);
    expect(verifySignature(body, null, secret)).toBe(false);
    expect(verifySignature(body, signPayload(body, secret), "")).toBe(false);
  });
});

describe("parseWebhookPayload", () => {
  it("texto con perfil, timestamp y contexto", () => {
    const ts = new Date("2026-05-01T10:00:00Z");
    const { events } = parseWebhookPayload(
      inboundMessagePayload(
        { ...base, id: "wamid.A", timestamp: ts, contextId: "wamid.PREV" },
        { type: "text", body: "Hola" },
      ),
    );
    expect(events).toHaveLength(1);
    const ev = events[0]!;
    expect(ev.kind).toBe("message");
    if (ev.kind !== "message") return;
    expect(ev.phoneNumberId).toBe("PNID_1");
    expect(ev.contact).toEqual({ waId: "5216641234567", profileName: "Karla" });
    expect(ev.message).toMatchObject({
      waMessageId: "wamid.A",
      type: "text",
      body: "Hola",
      replyToWaMessageId: "wamid.PREV",
      media: null,
      referral: null,
    });
    expect(ev.message.timestamp.toISOString()).toBe(ts.toISOString());
  });

  it.each([
    [{ type: "image", mediaId: "M1", caption: "foto" } as const, "image", "foto"],
    [{ type: "audio", mediaId: "M2" } as const, "audio", null],
    [{ type: "document", mediaId: "M3", filename: "a.pdf" } as const, "document", "a.pdf"],
    [
      { type: "location", latitude: 1, longitude: 2, name: "Zona Río" } as const,
      "location",
      "Zona Río",
    ],
    [
      { type: "button_reply", id: "b1", title: "Sí, agendar" } as const,
      "interactive",
      "Sí, agendar",
    ],
    [{ type: "reaction", messageId: "wamid.X", emoji: "❤️" } as const, "reaction", "❤️"],
  ])("tipo %#", (content, type, body) => {
    const { events } = parseWebhookPayload(inboundMessagePayload(base, content));
    const ev = events[0]!;
    if (ev.kind !== "message") throw new Error("esperaba mensaje");
    expect(ev.message.type).toBe(type);
    expect(ev.message.body).toBe(body);
    if (["image", "audio", "document"].includes(type)) expect(ev.message.media?.id).toMatch(/^M/);
    if (type === "reaction") expect(ev.message.replyToWaMessageId).toBe("wamid.X");
  });

  it("conserva el referral de un anuncio CTWA", () => {
    const { events } = parseWebhookPayload(
      inboundMessagePayload(
        base,
        { type: "text", body: "vi su anuncio" },
        { sourceId: "120210000000121", ctwaClid: "clid1" },
      ),
    );
    const ev = events[0]!;
    if (ev.kind !== "message") throw new Error();
    expect(ev.message.referral).toMatchObject({
      source_id: "120210000000121",
      source_type: "ad",
      ctwa_clid: "clid1",
    });
  });

  it("tipos desconocidos se guardan como unsupported", () => {
    const p = inboundMessagePayload(base, { type: "text", body: "x" });
    const msg = (
      p.entry[0]!.changes[0]!.value as unknown as { messages: Record<string, unknown>[] }
    ).messages[0]!;
    msg.type = "order";
    delete msg.text;
    const ev = parseWebhookPayload(p).events[0]!;
    expect(ev.kind === "message" && ev.message.type).toBe("unsupported");
  });

  it("estados, con error en failed", () => {
    const { events } = parseWebhookPayload(
      statusPayload(base, {
        waMessageId: "wamid.OUT",
        status: "failed",
        recipient: base.from,
        error: { code: 131026, title: "Message undeliverable" },
      }),
    );
    expect(events[0]).toMatchObject({
      kind: "status",
      waMessageId: "wamid.OUT",
      status: "failed",
      error: { code: 131026 },
    });
  });

  it("varios mensajes en un webhook", () => {
    expect(parseWebhookPayload(inboundBatchPayload(base, ["a", "b", "c"])).events).toHaveLength(3);
  });

  it("ignora otros objetos/campos sin fallar", () => {
    expect(parseWebhookPayload({ object: "page", entry: [] }).events).toEqual([]);
    expect(parseWebhookPayload({ foo: 1 }).skipped).toEqual(["payload inválido"]);
    const other = {
      object: "whatsapp_business_account",
      entry: [{ id: "1", changes: [{ field: "account_update", value: {} }] }],
    };
    expect(parseWebhookPayload(other)).toEqual({ events: [], skipped: ["field=account_update"] });
  });
});
