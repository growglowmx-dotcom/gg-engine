import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Firma de webhooks de Meta: `X-Hub-Signature-256: sha256=<hex>` = HMAC-SHA256 del
 * cuerpo CRUDO con el app secret. Sin dependencias de servidor: lo usan el webhook,
 * el simulador (scripts/wa-simulator.ts) y los tests.
 */
export function signPayload(rawBody: string | Buffer, secret: string): string {
  return `sha256=${createHmac("sha256", secret).update(rawBody).digest("hex")}`;
}

/** Compara en tiempo constante. Cualquier formato inesperado → false. */
export function verifySignature(
  rawBody: string | Buffer,
  header: string | null | undefined,
  secret: string | null | undefined,
): boolean {
  if (!header || !secret) return false;
  const match = /^sha256=([0-9a-f]{64})$/i.exec(header.trim());
  if (!match) return false;
  const expected = Buffer.from(signPayload(rawBody, secret).slice(7), "hex");
  const received = Buffer.from(match[1]!, "hex");
  return expected.length === received.length && timingSafeEqual(expected, received);
}
