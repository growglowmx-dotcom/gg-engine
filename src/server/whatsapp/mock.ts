import "server-only";

import { randomBytes } from "node:crypto";

import type { OutboundMedia, RemoteTemplate, WhatsAppClient } from "./client";

/**
 * Cliente simulado: no sale a la red. Genera wamids, devuelve medios de ejemplo
 * y deja que `send.ts` simule los estados enviado → entregado → leído.
 * Se activa con WHATSAPP_MODE=mock o cuando no hay WHATSAPP_ACCESS_TOKEN.
 */
export class MockWhatsAppClient implements WhatsAppClient {
  readonly mode = "mock" as const;

  private wamid() {
    return `wamid.MOCK.${randomBytes(12).toString("hex").toUpperCase()}`;
  }

  async sendText(_to: string, body: string) {
    // Permite probar fallos de envío: un texto que empieza con "#fail" falla.
    if (body.trim().toLowerCase().startsWith("#fail")) {
      throw Object.assign(new Error("Fallo simulado por el mock (#fail)"), { retryable: false });
    }
    return { waMessageId: this.wamid() };
  }

  async sendMedia(_to: string, _media: OutboundMedia) {
    return { waMessageId: this.wamid() };
  }

  async sendTemplate() {
    return { waMessageId: this.wamid() };
  }

  async markAsRead() {}

  async downloadMedia(mediaId: string) {
    const kind = /AUDIO/i.test(mediaId) ? "audio" : /DOC/i.test(mediaId) ? "document" : "image";
    if (kind === "audio") return { data: silentWav(1), mime: "audio/wav" };
    if (kind === "document")
      return { data: tinyPdf("Documento de prueba (simulador)"), mime: "application/pdf" };
    return { data: placeholderSvg(mediaId), mime: "image/svg+xml" };
  }

  async uploadMedia() {
    return { mediaId: `MOCK_MEDIA_${randomBytes(6).toString("hex")}` };
  }

  async listTemplates(): Promise<RemoteTemplate[]> {
    return [];
  }
}

function placeholderSvg(label: string) {
  const hue = [...label].reduce((acc, c) => acc + c.charCodeAt(0), 0) % 360;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480" viewBox="0 0 640 480">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
<stop offset="0" stop-color="hsl(${hue} 70% 60%)"/><stop offset="1" stop-color="hsl(${(hue + 60) % 360} 70% 45%)"/>
</linearGradient></defs>
<rect width="640" height="480" fill="url(#g)"/>
<circle cx="320" cy="200" r="70" fill="rgba(255,255,255,.35)"/>
<text x="320" y="340" font-family="sans-serif" font-size="28" fill="#fff" text-anchor="middle">Imagen simulada</text>
</svg>`;
  return new TextEncoder().encode(svg);
}

function silentWav(seconds: number) {
  const rate = 8000;
  const samples = rate * seconds;
  const buf = Buffer.alloc(44 + samples);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + samples, 4);
  buf.write("WAVEfmt ", 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate, 28);
  buf.writeUInt16LE(1, 32);
  buf.writeUInt16LE(8, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(samples, 40);
  buf.fill(128, 44);
  return new Uint8Array(buf);
}

function tinyPdf(text: string) {
  const content = `BT /F1 18 Tf 50 750 Td (${text.replace(/[()\\]/g, "")}) Tj ET`;
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) pdf += `${String(off).padStart(10, "0")} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new TextEncoder().encode(pdf);
}
