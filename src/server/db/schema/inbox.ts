import { sql } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { pk, timestamps, tstz } from "./_helpers";
import { contacts, tags } from "./crm";
import {
  conversationHandler,
  conversationStatus,
  messageDirection,
  messageSender,
  messageStatus,
  messageType,
  templateCategory,
  templateStatus,
  waAccountStatus,
} from "./enums";
import { memberships, organizations } from "./tenancy";

const orgId = () =>
  uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" });

/** Número de WhatsApp Business conectado (Cloud API). El token vive en Supabase Vault. */
export const whatsappAccounts = pgTable("whatsapp_accounts", {
  id: pk(),
  organizationId: orgId(),
  name: text("name").notNull(),
  /** phone_number_id de Meta: así enrutamos cada webhook a su organización. */
  phoneNumberId: text("phone_number_id").notNull().unique(),
  wabaId: text("waba_id").notNull(),
  displayPhone: text("display_phone").notNull(),
  /** ID del secreto en vault.secrets con el access token (nunca el token en claro). */
  vaultSecretId: uuid("vault_secret_id"),
  status: waAccountStatus("status").notNull().default("pending"),
  isDefault: boolean("is_default").notNull().default(false),
  ...timestamps,
});

export const whatsappTemplates = pgTable(
  "whatsapp_templates",
  {
    id: pk(),
    organizationId: orgId(),
    whatsappAccountId: uuid("whatsapp_account_id")
      .notNull()
      .references(() => whatsappAccounts.id, { onDelete: "cascade" }),
    externalId: text("external_id"),
    name: text("name").notNull(),
    language: text("language").notNull().default("es_MX"),
    category: templateCategory("category").notNull(),
    status: templateStatus("status").notNull().default("pending"),
    /** Componentes tal cual la API de Meta (header/body/footer/buttons). */
    components: jsonb("components").notNull().default([]),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("wa_templates_account_name_lang_uq").on(t.whatsappAccountId, t.name, t.language),
  ],
);

export const conversations = pgTable(
  "conversations",
  {
    id: pk(),
    organizationId: orgId(),
    contactId: uuid("contact_id")
      .notNull()
      .references(() => contacts.id, { onDelete: "cascade" }),
    whatsappAccountId: uuid("whatsapp_account_id").references(() => whatsappAccounts.id, {
      onDelete: "set null",
    }),
    status: conversationStatus("status").notNull().default("open"),
    assignedMembershipId: uuid("assigned_membership_id").references(() => memberships.id, {
      onDelete: "set null",
    }),
    /** Quién responde ahora: IA, humano o nadie. */
    handler: conversationHandler("handler").notNull().default("ai"),
    /** "Tomar control": la IA no responde mientras sea true. */
    aiPaused: boolean("ai_paused").notNull().default(false),
    lastMessageAt: tstz("last_message_at"),
    lastMessagePreview: text("last_message_preview"),
    /** Último mensaje del contacto: define la ventana de 24 h de WhatsApp. */
    lastInboundAt: tstz("last_inbound_at"),
    firstResponseAt: tstz("first_response_at"),
    firstHumanResponseAt: tstz("first_human_response_at"),
    unreadCount: integer("unread_count").notNull().default(0),
    snoozedUntil: tstz("snoozed_until"),
    ...timestamps,
  },
  (t) => [
    index("conversations_org_last_msg_idx").on(t.organizationId, t.lastMessageAt.desc()),
    index("conversations_org_assigned_idx").on(t.organizationId, t.assignedMembershipId),
    index("conversations_contact_idx").on(t.contactId),
    // Una sola conversación abierta por contacto y número.
    uniqueIndex("conversations_one_open_per_contact_uq")
      .on(t.contactId, t.whatsappAccountId)
      .where(sql`status <> 'closed'`),
  ],
);

export const conversationTags = pgTable(
  "conversation_tags",
  {
    organizationId: orgId(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    tagId: uuid("tag_id")
      .notNull()
      .references(() => tags.id, { onDelete: "cascade" }),
    createdAt: tstz("created_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.conversationId, t.tagId] })],
);

export const messages = pgTable(
  "messages",
  {
    id: pk(),
    organizationId: orgId(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    /** wamid de WhatsApp. Único: deduplica reintentos del webhook. */
    waMessageId: text("wa_message_id").unique(),
    direction: messageDirection("direction").notNull(),
    senderType: messageSender("sender_type").notNull(),
    senderMembershipId: uuid("sender_membership_id").references(() => memberships.id, {
      onDelete: "set null",
    }),
    type: messageType("type").notNull().default("text"),
    body: text("body"),
    /** ID del medio en la Cloud API (para descargarlo) y su ruta final en Storage. */
    mediaId: text("media_id"),
    mediaPath: text("media_path"),
    mediaMime: text("media_mime"),
    mediaFilename: text("media_filename"),
    templateName: text("template_name"),
    templateParams: jsonb("template_params"),
    /** Mensaje en respuesta a (context.id de WhatsApp). */
    replyToWaMessageId: text("reply_to_wa_message_id"),
    /** Nota interna: solo la ve el equipo, nunca se envía a WhatsApp. */
    isInternalNote: boolean("is_internal_note").notNull().default(false),
    status: messageStatus("status").notNull().default("queued"),
    error: jsonb("error"),
    raw: jsonb("raw"),
    sentAt: tstz("sent_at"),
    deliveredAt: tstz("delivered_at"),
    readAt: tstz("read_at"),
    createdAt: tstz("created_at").notNull().defaultNow(),
  },
  (t) => [index("messages_conversation_created_idx").on(t.conversationId, t.createdAt)],
);

export const quickReplies = pgTable(
  "quick_replies",
  {
    id: pk(),
    organizationId: orgId(),
    shortcut: text("shortcut").notNull(),
    title: text("title").notNull(),
    body: text("body").notNull(),
    createdByMembershipId: uuid("created_by_membership_id").references(() => memberships.id, {
      onDelete: "set null",
    }),
    ...timestamps,
  },
  (t) => [uniqueIndex("quick_replies_org_shortcut_uq").on(t.organizationId, t.shortcut)],
);

/** Bitácora cruda de webhooks: idempotencia (external_id único) y reproceso. */
export const webhookEvents = pgTable(
  "webhook_events",
  {
    id: pk(),
    /** Puede ser null si aún no sabemos a qué organización pertenece. */
    organizationId: uuid("organization_id").references(() => organizations.id, {
      onDelete: "cascade",
    }),
    provider: text("provider").notNull(),
    externalId: text("external_id").notNull(),
    eventType: text("event_type"),
    payload: jsonb("payload").notNull(),
    signatureValid: boolean("signature_valid").notNull(),
    receivedAt: tstz("received_at").notNull().defaultNow(),
    processedAt: tstz("processed_at"),
    attempts: integer("attempts").notNull().default(0),
    error: text("error"),
  },
  (t) => [
    uniqueIndex("webhook_events_provider_ext_uq").on(t.provider, t.externalId),
    index("webhook_events_unprocessed_idx")
      .on(t.receivedAt)
      .where(sql`processed_at is null`),
  ],
);
