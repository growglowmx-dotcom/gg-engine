/** Eventos de la cola (mismos nombres en modo inngest e inline). */
export type JobEvents = {
  /** Un webhook de WhatsApp quedó guardado en webhook_events y hay que procesarlo. */
  "whatsapp/webhook.received": { eventId: string };
  /** Hay mensajes `queued` en la conversación: enviarlos en orden. */
  "whatsapp/outbox.drain": { conversationId: string };
  /** Descargar el medio de un mensaje entrante a Storage. */
  "whatsapp/media.download": { messageId: string };
};

export type JobName = keyof JobEvents;
