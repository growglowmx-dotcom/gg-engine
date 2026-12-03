import "server-only";

import { downloadInboundMedia } from "@/server/whatsapp/media";
import { processWebhookEvent } from "@/server/whatsapp/process-webhook";
import { drainOutbox } from "@/server/whatsapp/send";

import type { JobEvents, JobName } from "./events";

/** Implementación de cada job. La comparten Inngest y la cola inline. */
export const jobHandlers: { [K in JobName]: (data: JobEvents[K]) => Promise<unknown> } = {
  "whatsapp/webhook.received": ({ eventId }) => processWebhookEvent(eventId),
  "whatsapp/outbox.drain": ({ conversationId }) => drainOutbox(conversationId),
  "whatsapp/media.download": ({ messageId }) => downloadInboundMedia(messageId),
};
