import "server-only";

import { inngest } from "./client";
import { jobHandlers } from "./handlers";

/** Funciones de Inngest: envuelven los mismos handlers que usa la cola inline. */
export const processWebhook = inngest.createFunction(
  {
    id: "whatsapp-process-webhook",
    triggers: [{ event: "whatsapp/webhook.received" }],
    retries: 5,
  },
  async ({ event, step }) => {
    const data = event.data as { eventId: string };
    return step.run("process", () => jobHandlers["whatsapp/webhook.received"](data));
  },
);

export const drainOutbox = inngest.createFunction(
  {
    id: "whatsapp-drain-outbox",
    triggers: [{ event: "whatsapp/outbox.drain" }],
    // Un envío a la vez por conversación: respeta el orden de los mensajes.
    concurrency: { limit: 1, key: "event.data.conversationId" },
    retries: 4,
  },
  async ({ event, step }) => {
    const data = event.data as { conversationId: string };
    return step.run("drain", () => jobHandlers["whatsapp/outbox.drain"](data));
  },
);

export const downloadMedia = inngest.createFunction(
  {
    id: "whatsapp-download-media",
    triggers: [{ event: "whatsapp/media.download" }],
    concurrency: { limit: 5 },
    retries: 3,
  },
  async ({ event, step }) => {
    const data = event.data as { messageId: string };
    return step.run("download", () => jobHandlers["whatsapp/media.download"](data));
  },
);

export const functions = [processWebhook, drainOutbox, downloadMedia];
