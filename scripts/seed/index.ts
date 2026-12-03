/**
 * Seeds de desarrollo: `pnpm db:seed`
 *
 * Idempotente: borra y recrea las organizaciones de prueba (en cascada) y reutiliza
 * los usuarios de Supabase Auth si ya existen. Los datos son deterministas
 * (faker con semilla fija) y relativos a la fecha actual.
 *
 * Nunca correr contra producción: se niega si DATABASE_URL no es local
 * (salvo ALLOW_PROD_SEED=1, para un entorno de staging desechable).
 */
import { createClient } from "@supabase/supabase-js";
import { fakerES_MX as faker } from "@faker-js/faker";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

import * as s from "../../src/server/db/schema";
import { requireEnv } from "../_env";
import {
  AI_AGENT,
  AI_QUALIFY_TURNS,
  BUDGET_ANSWERS,
  CAMPAIGNS,
  HANDOFF_TURN,
  HUMAN_TURNS,
  KNOWLEDGE_BASE,
  LOST_REASONS,
  OPENERS,
  ORG,
  OTHER_ORG,
  PIPELINE,
  PRODUCTS,
  QUICK_REPLIES,
  TAGS,
  TEAMS,
  TEMPLATES,
  URGENCY_ANSWERS,
  USERS,
  ZONES,
  type ScriptTurn,
  type StageKey,
} from "./data";

const CONTACT_COUNT = 120;
const SPEND_DAYS = 60;
const DAY = 24 * 60 * 60 * 1000;
const MIN = 60 * 1000;

faker.seed(20261203);
const NOW = new Date();

// ── utilidades ──────────────────────────────────────────────────────────────

function weighted<T>(items: readonly T[], weight: (t: T) => number): T {
  const total = items.reduce((acc, i) => acc + weight(i), 0);
  let r = faker.number.float({ min: 0, max: total });
  for (const item of items) {
    r -= weight(item);
    if (r <= 0) return item;
  }
  return items[items.length - 1]!;
}

function pick<T>(items: readonly T[]): T {
  return faker.helpers.arrayElement(items as T[]);
}

function fill(text: string, vars: Record<string, string | number>): string {
  return text.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? `{${k}}`));
}

const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
function refCode(): string {
  return Array.from({ length: 4 }, () => pick(CODE_ALPHABET.split(""))).join("");
}

function dateKey(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function assertLocal(url: string) {
  const host = new URL(url).hostname;
  if (!["127.0.0.1", "localhost", "::1"].includes(host) && process.env.ALLOW_PROD_SEED !== "1") {
    throw new Error(
      `Seed bloqueado: DATABASE_URL apunta a ${host}. Usa ALLOW_PROD_SEED=1 solo en staging.`,
    );
  }
}

// ── usuarios de Supabase Auth ───────────────────────────────────────────────

async function ensureAuthUsers(): Promise<Map<string, string>> {
  const supabase = createClient(
    requireEnv("NEXT_PUBLIC_SUPABASE_URL"),
    requireEnv("SUPABASE_SERVICE_ROLE_KEY"),
    {
      auth: { autoRefreshToken: false, persistSession: false },
    },
  );
  const password = requireEnv("SEED_DEFAULT_PASSWORD");

  const existing = new Map<string, string>();
  for (let page = 1; ; page++) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw error;
    data.users.forEach((u) => u.email && existing.set(u.email.toLowerCase(), u.id));
    if (data.users.length < 1000) break;
  }

  const wanted = [
    ...USERS.map((u) => ({ email: u.email, fullName: u.fullName })),
    { email: OTHER_ORG.admin.email, fullName: OTHER_ORG.admin.fullName },
  ];
  const ids = new Map<string, string>();
  for (const u of wanted) {
    let id = existing.get(u.email);
    if (!id) {
      const { data, error } = await supabase.auth.admin.createUser({
        email: u.email,
        password,
        email_confirm: true,
        user_metadata: { full_name: u.fullName },
      });
      if (error) throw error;
      id = data.user.id;
    } else {
      // Asegura la contraseña documentada aunque alguien la haya cambiado.
      await supabase.auth.admin.updateUserById(id, {
        password,
        user_metadata: { full_name: u.fullName },
      });
    }
    ids.set(u.email, id);
  }
  return ids;
}

// ── seed principal ──────────────────────────────────────────────────────────

async function main() {
  const url = requireEnv("DATABASE_URL");
  assertLocal(url);

  const userIds = await ensureAuthUsers();
  const client = postgres(url, { max: 1, onnotice: () => {} });
  const db = drizzle(client, { schema: s });

  const stats = await db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.actor_type', 'system', true)`);
    await tx.execute(sql`delete from organizations where slug in (${ORG.slug}, ${OTHER_ORG.slug})`);

    // ── Organización ──────────────────────────────────────────────────────
    const [org] = await tx
      .insert(s.organizations)
      .values({
        ...ORG,
        settings: {
          marketing_can_view_conversations: false,
          agents_can_see_unassigned: false,
          business_hours: [1, 2, 3, 4, 5]
            .map((weekday) => ({ weekday, start: "09:00", end: "19:00" }))
            .concat([{ weekday: 6, start: "10:00", end: "14:00" }]),
        },
      })
      .returning();
    const orgId = org!.id;

    // Perfiles (el trigger los crea; aquí garantizamos nombre y correo)
    for (const u of USERS) {
      await tx
        .insert(s.profiles)
        .values({ id: userIds.get(u.email)!, email: u.email, fullName: u.fullName })
        .onConflictDoUpdate({
          target: s.profiles.id,
          set: { fullName: u.fullName, email: u.email },
        });
    }

    // Memberships
    const member = new Map<string, string>(); // user key → membership id
    for (const u of USERS) {
      const [m] = await tx
        .insert(s.memberships)
        .values({
          organizationId: orgId,
          userId: userIds.get(u.email)!,
          role: u.role,
          skills: u.zones ? { zones: u.zones } : {},
          maxOpenConversations: u.role === "agent" ? 30 : 50,
        })
        .returning({ id: s.memberships.id });
      member.set(u.key, m!.id);
    }
    const agents = USERS.filter((u) => u.role === "agent");

    // Equipos
    const teamIds = new Map<string, string>();
    for (const t of TEAMS) {
      const [team] = await tx
        .insert(s.teams)
        .values({ organizationId: orgId, name: t.name, managerMembershipId: member.get(t.manager) })
        .returning({ id: s.teams.id });
      teamIds.set(t.key, team!.id);
      const people = USERS.filter((u) => u.team === t.key);
      await tx.insert(s.teamMembers).values(
        people.map((p) => ({
          organizationId: orgId,
          teamId: team!.id,
          membershipId: member.get(p.key)!,
        })),
      );
    }

    // Horarios de asesores
    await tx.insert(s.workingHours).values(
      agents.flatMap((a) => [
        ...[1, 2, 3, 4, 5].map((weekday) => ({
          organizationId: orgId,
          membershipId: member.get(a.key)!,
          weekday,
          startTime: "09:00",
          endTime: "19:00",
        })),
        {
          organizationId: orgId,
          membershipId: member.get(a.key)!,
          weekday: 6,
          startTime: "10:00",
          endTime: "14:00",
        },
      ]),
    );

    // ── WhatsApp ──────────────────────────────────────────────────────────
    const [wa] = await tx
      .insert(s.whatsappAccounts)
      .values({
        organizationId: orgId,
        name: "Línea principal",
        phoneNumberId: "SEED_PHONE_NUMBER_ID",
        wabaId: "SEED_WABA_ID",
        displayPhone: "+52 664 555 0100",
        status: "pending",
        isDefault: true,
      })
      .returning({ id: s.whatsappAccounts.id });
    await tx.insert(s.whatsappTemplates).values(
      TEMPLATES.map((t) => ({
        organizationId: orgId,
        whatsappAccountId: wa!.id,
        name: t.name,
        language: "es_MX",
        category: t.category,
        status: "approved" as const,
        components: [{ type: "BODY", text: t.body }],
      })),
    );
    await tx.insert(s.quickReplies).values(
      QUICK_REPLIES.map((q) => ({
        organizationId: orgId,
        ...q,
        createdByMembershipId: member.get("admin"),
      })),
    );

    // ── Catálogos ─────────────────────────────────────────────────────────
    const tagRows = await tx
      .insert(s.tags)
      .values(TAGS.map((t) => ({ organizationId: orgId, ...t })))
      .returning({ id: s.tags.id, name: s.tags.name });
    const tagId = (name: string) => tagRows.find((t) => t.name === name)!.id;

    await tx.insert(s.customFieldDefinitions).values([
      {
        organizationId: orgId,
        entity: "contact",
        key: "tipo_piel",
        label: "Tipo de piel",
        type: "select",
        options: ["Normal", "Seca", "Grasa", "Mixta", "Sensible"],
        position: 1,
      },
      {
        organizationId: orgId,
        entity: "contact",
        key: "fecha_nacimiento",
        label: "Fecha de nacimiento",
        type: "date",
        position: 2,
      },
      {
        organizationId: orgId,
        entity: "opportunity",
        key: "sucursal",
        label: "Sucursal",
        type: "select",
        options: ["Tijuana", "Mexicali", "Ensenada"],
        position: 1,
      },
    ]);

    const [pipeline] = await tx
      .insert(s.pipelines)
      .values({ organizationId: orgId, name: PIPELINE.name, isDefault: true })
      .returning({ id: s.pipelines.id });
    const stageRows = await tx
      .insert(s.stages)
      .values(
        PIPELINE.stages.map((st, i) => ({
          organizationId: orgId,
          pipelineId: pipeline!.id,
          name: st.name,
          position: i,
          probability: st.probability,
          kind: st.kind,
          color: st.color,
        })),
      )
      .returning({ id: s.stages.id, name: s.stages.name });
    const stageId = (key: StageKey) =>
      stageRows.find((r) => r.name === PIPELINE.stages.find((st) => st.key === key)!.name)!.id;
    const stageOrder: StageKey[] = PIPELINE.stages.map((st) => st.key);

    const lostRows = await tx
      .insert(s.lostReasons)
      .values(LOST_REASONS.map((name, i) => ({ organizationId: orgId, name, position: i })))
      .returning({ id: s.lostReasons.id, name: s.lostReasons.name });

    await tx.insert(s.stageAutomations).values([
      {
        organizationId: orgId,
        stageId: stageId("cotizacion"),
        action: "create_task",
        config: { title: "Dar seguimiento a la cotización", due_in_hours: 48, assignee: "owner" },
      },
      {
        organizationId: orgId,
        stageId: stageId("ganado"),
        action: "notify",
        config: { to: "managers", message: "¡Venta cerrada!" },
      },
    ]);

    // ── IA y asignación ───────────────────────────────────────────────────
    const [agent] = await tx
      .insert(s.aiAgents)
      .values({ organizationId: orgId, ...AI_AGENT })
      .returning({ id: s.aiAgents.id });
    await tx.insert(s.knowledgeBaseEntries).values(
      KNOWLEDGE_BASE.map((k, i) => ({
        organizationId: orgId,
        agentId: agent!.id,
        ...k,
        position: i,
      })),
    );
    const [ruleTj, ruleValle] = await tx
      .insert(s.assignmentRules)
      .values([
        {
          organizationId: orgId,
          name: "Tijuana y alrededores",
          priority: 10,
          strategy: "round_robin" as const,
          conditions: { zones: ["Tijuana", "Rosarito", "Tecate"] },
          poolTeamId: teamIds.get("tijuana"),
        },
        {
          organizationId: orgId,
          name: "Mexicali y Ensenada",
          priority: 20,
          strategy: "least_loaded" as const,
          conditions: { zones: ["Mexicali", "Ensenada"] },
          poolTeamId: teamIds.get("valle"),
        },
        {
          organizationId: orgId,
          name: "Respaldo (todos los asesores)",
          priority: 100,
          strategy: "round_robin" as const,
          conditions: {},
          poolMembershipIds: agents.map((a) => member.get(a.key)!),
        },
      ])
      .returning({ id: s.assignmentRules.id });

    // ── Campañas ──────────────────────────────────────────────────────────
    type AdRef = {
      campaignId: string;
      adSetId: string;
      adId: string;
      externalId: string;
      name: string;
      headline: string;
    };
    const adsByCampaign = new Map<string, AdRef[]>();
    const campaignIds = new Map<string, string>();
    for (const c of CAMPAIGNS) {
      const [camp] = await tx
        .insert(s.campaigns)
        .values({
          organizationId: orgId,
          platform: c.platform,
          externalId: c.externalId,
          name: c.name,
        })
        .returning({ id: s.campaigns.id });
      campaignIds.set(c.key, camp!.id);
      const refs: AdRef[] = [];
      for (const as of c.adSets) {
        const [adSet] = await tx
          .insert(s.adSets)
          .values({
            organizationId: orgId,
            campaignId: camp!.id,
            externalId: as.externalId,
            name: as.name,
          })
          .returning({ id: s.adSets.id });
        for (const ad of as.ads) {
          const [adRow] = await tx
            .insert(s.ads)
            .values({
              organizationId: orgId,
              campaignId: camp!.id,
              adSetId: adSet!.id,
              externalId: ad.externalId,
              name: ad.name,
            })
            .returning({ id: s.ads.id });
          refs.push({
            campaignId: camp!.id,
            adSetId: adSet!.id,
            adId: adRow!.id,
            externalId: ad.externalId,
            name: ad.name,
            headline: `${PRODUCTS.find((p) => p.key === c.product)!.name} en GrowGlow MX`,
          });
        }
      }
      adsByCampaign.set(c.key, refs);
    }

    // Links rastreables (Google y TikTok no mandan referral a WhatsApp)
    const linkByAd = new Map<string, string>();
    for (const c of CAMPAIGNS.filter((c) => c.platform !== "meta")) {
      for (const ad of adsByCampaign.get(c.key)!) {
        const [link] = await tx
          .insert(s.trackingLinks)
          .values({
            organizationId: orgId,
            slug: `${c.platform === "google" ? "g" : "tt"}-${ad.externalId.slice(-4)}`,
            name: `${c.name} · ${ad.name}`,
            platform: c.platform,
            campaignId: ad.campaignId,
            adSetId: ad.adSetId,
            adId: ad.adId,
            whatsappAccountId: wa!.id,
            prefillTemplate: "Hola, quiero información #{code}",
            defaultUtm: { utm_source: c.platform, utm_medium: "cpc", utm_campaign: c.key },
          })
          .returning({ id: s.trackingLinks.id });
        linkByAd.set(ad.adId, link!.id);
      }
    }

    // Gasto diario por anuncio (últimos 60 días)
    const spendRows: (typeof s.adSpend.$inferInsert)[] = [];
    for (const c of CAMPAIGNS) {
      const ads = adsByCampaign.get(c.key)!;
      for (let d = SPEND_DAYS; d >= 1; d--) {
        const day = dateKey(new Date(NOW.getTime() - d * DAY));
        for (const ad of ads) {
          const spend =
            Math.round(
              (c.dailyBudget / ads.length) * faker.number.float({ min: 0.7, max: 1.3 }) * 100,
            ) / 100;
          const impressions = Math.round(spend * faker.number.float({ min: 45, max: 80 }));
          spendRows.push({
            organizationId: orgId,
            date: day,
            platform: c.platform,
            campaignId: ad.campaignId,
            adSetId: ad.adSetId,
            adId: ad.adId,
            spend,
            currency: "MXN",
            impressions,
            clicks: Math.round(impressions * faker.number.float({ min: 0.008, max: 0.022 })),
            source: "manual",
          });
        }
      }
    }
    for (let i = 0; i < spendRows.length; i += 500) {
      await tx.insert(s.adSpend).values(spendRows.slice(i, i + 500));
    }

    // ── Contactos, conversaciones, oportunidades y ventas ─────────────────
    const rr = { tijuana: 0, valle: 0 };
    const usedPhones = new Set<string>();
    const openOppsForTasks: {
      oppId: string;
      contactId: string;
      owner: string;
      name: string;
      stage: StageKey;
    }[] = [];
    let messagesCount = 0;
    let salesCount = 0;

    for (let i = 0; i < CONTACT_COUNT; i++) {
      const daysAgo = Math.floor(
        SPEND_DAYS * Math.pow(faker.number.float({ min: 0, max: 1 }), 1.4),
      );
      const createdAt = new Date(
        NOW.getTime() - daysAgo * DAY - faker.number.int({ min: 0, max: 12 * 60 }) * MIN,
      );
      const source = weighted(
        ["meta", "google", "tiktok", "organic"] as const,
        (x) => ({ meta: 45, google: 25, tiktok: 15, organic: 15 })[x],
      );
      const campaign =
        source === "organic"
          ? null
          : weighted(
              CAMPAIGNS.filter((c) => c.platform === source),
              (c) => c.dailyBudget,
            );
      const ad = campaign ? pick(adsByCampaign.get(campaign.key)!) : null;
      const product =
        campaign && faker.datatype.boolean(0.75)
          ? PRODUCTS.find((p) => p.key === campaign.product)!
          : pick(PRODUCTS);
      const zone = weighted(ZONES, (z) => z.weight);

      const sex = faker.helpers.arrayElement(["female", "female", "female", "male"] as const);
      const firstName = faker.person.firstName(sex);
      const fullName = `${firstName} ${faker.person.lastName()}`;
      let local = "";
      do {
        local = `${zone.areaCode}${faker.string.numeric(7)}`;
      } while (usedPhones.has(local));
      usedPhones.add(local);
      const phoneE164 = `+52${local}`;

      // Resultado del lead según su antigüedad
      const recent = daysAgo < 2;
      const stage: StageKey = recent
        ? weighted(
            ["nuevo", "calificado", "contactado"] as const,
            (x) => ({ nuevo: 35, calificado: 45, contactado: 20 })[x],
          )
        : weighted(
            ["calificado", "contactado", "cotizacion", "negociacion", "ganado", "perdido"] as const,
            (x) =>
              ({
                calificado: 8,
                contactado: 14,
                cotizacion: 16,
                negociacion: 10,
                ganado: 26,
                perdido: 26,
              })[x],
          );

      // Calificación
      const goodLead = stage === "ganado" || stage === "negociacion" || faker.datatype.boolean(0.3);
      const urgency = goodLead ? pick(URGENCY_ANSWERS.slice(0, 2)) : pick(URGENCY_ANSWERS);
      const budget = goodLead ? pick(BUDGET_ANSWERS.slice(0, 3)) : pick(BUDGET_ANSWERS);
      const decides = faker.datatype.boolean(0.7);
      const qualified = stage !== "nuevo";
      const score = qualified
        ? Math.min(
            100,
            20 +
              urgency.score +
              budget.score +
              15 +
              (decides ? 15 : 0) -
              faker.number.int({ min: 0, max: 8 }),
          )
        : null;
      const temperature =
        score == null ? null : score >= 70 ? "hot" : score >= 40 ? "warm" : "cold";

      // Asignación (los nuevos sin calificar siguen con la IA)
      const teamKey = ["Mexicali", "Ensenada"].includes(zone.name) ? "valle" : "tijuana";
      const teamAgents = agents.filter((a) => a.team === teamKey);
      const assignedAgent =
        stage === "nuevo" || (stage === "calificado" && recent && faker.datatype.boolean(0.4))
          ? null
          : teamAgents[rr[teamKey]++ % teamAgents.length]!;
      const ownerMembershipId = assignedAgent ? member.get(assignedAgent.key)! : null;

      const [contact] = await tx
        .insert(s.contacts)
        .values({
          organizationId: orgId,
          phoneE164,
          waId: `521${local}`,
          name: fullName,
          profileName: faker.datatype.boolean(0.6) ? firstName : `${firstName} ✨`,
          email: faker.datatype.boolean(0.35)
            ? faker.internet.email({ firstName, provider: "gmail.com" }).toLowerCase()
            : null,
          city: zone.name,
          state: "Baja California",
          ownerMembershipId,
          optInStatus: "opted_in",
          optInAt: createdAt,
          customFields: faker.datatype.boolean(0.5)
            ? { tipo_piel: pick(["Normal", "Seca", "Grasa", "Mixta", "Sensible"]) }
            : {},
          createdAt,
          updatedAt: createdAt,
        })
        .returning({ id: s.contacts.id });
      const contactId = contact!.id;

      // Conversación (las cerradas ya terminaron su ciclo)
      const closed = (stage === "ganado" || stage === "perdido") && daysAgo > 7;
      const [conv] = await tx
        .insert(s.conversations)
        .values({
          organizationId: orgId,
          contactId,
          whatsappAccountId: wa!.id,
          status: closed ? "closed" : "open",
          assignedMembershipId: ownerMembershipId,
          handler: ownerMembershipId ? "human" : "ai",
          createdAt,
        })
        .returning({ id: s.conversations.id });
      const conversationId = conv!.id;

      // Atribución + clic rastreable
      let trackingClickId: string | null = null;
      let code = "";
      if (ad && (source === "google" || source === "tiktok")) {
        code = refCode();
        const [click] = await tx
          .insert(s.trackingClicks)
          .values({
            organizationId: orgId,
            linkId: linkByAd.get(ad.adId)!,
            refCode: `${code}${i.toString(36).toUpperCase()}`.slice(0, 6),
            utmSource: source,
            utmMedium: "cpc",
            utmCampaign: campaign!.key,
            gclid: source === "google" ? `Cj0KCQiA${faker.string.alphanumeric(40)}` : null,
            ttclid: source === "tiktok" ? `E.C.P.${faker.string.alphanumeric(36)}` : null,
            ipHash: faker.string.hexadecimal({ length: 64, prefix: "" }).toLowerCase(),
            userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X)",
            clickedAt: new Date(createdAt.getTime() - faker.number.int({ min: 1, max: 5 }) * MIN),
            matchedContactId: contactId,
            matchedAt: createdAt,
          })
          .returning({ id: s.trackingClicks.id, refCode: s.trackingClicks.refCode });
        trackingClickId = click!.id;
        code = click!.refCode;
      }
      const ctwaClid = source === "meta" ? `ARA${faker.string.alphanumeric(60)}` : null;
      const referral =
        source === "meta" && ad
          ? {
              source_url: `https://fb.me/${faker.string.alphanumeric(9)}`,
              source_id: ad.externalId,
              source_type: "ad",
              headline: ad.headline,
              body: "Agenda tu valoración gratis ✨",
              media_type: "video",
              ctwa_clid: ctwaClid,
            }
          : null;
      const [attribution] = await tx
        .insert(s.attributions)
        .values({
          organizationId: orgId,
          contactId,
          conversationId,
          touch: "first",
          method:
            source === "meta" ? "ctwa_referral" : source === "organic" ? "none" : "tracking_code",
          platform: source,
          campaignId: ad?.campaignId,
          adSetId: ad?.adSetId,
          adId: ad?.adId,
          trackingClickId,
          sourceId: referral?.source_id,
          sourceType: referral?.source_type,
          sourceUrl: referral?.source_url,
          headline: referral?.headline,
          ctwaClid,
          utmSource: source === "google" || source === "tiktok" ? source : null,
          utmMedium: source === "google" || source === "tiktok" ? "cpc" : null,
          utmCampaign: campaign?.key ?? null,
          raw: referral,
          occurredAt: createdAt,
        })
        .returning({ id: s.attributions.id });
      await tx
        .update(s.contacts)
        .set({ firstAttributionId: attribution!.id, lastAttributionId: attribution!.id })
        .where(sql`${s.contacts.id} = ${contactId}`);

      // Mensajes
      const asesor = assignedAgent?.fullName.split(" ")[0] ?? "";
      const vars = {
        nombre: firstName,
        producto: product.name,
        precio: product.price.toLocaleString("es-MX"),
        zona: zone.name,
        code,
        asesor,
        urgencia_texto: urgency.text,
        presupuesto_texto: budget.text,
      };
      const turns: ScriptTurn[] = [{ from: "contact", text: pick(OPENERS[source]) }];
      if (stage !== "nuevo") {
        turns.push(...AI_QUALIFY_TURNS);
        if (assignedAgent) turns.push(HANDOFF_TURN);
      } else {
        turns.push(AI_QUALIFY_TURNS[0]!);
        if (faker.datatype.boolean(0.5)) turns.push(AI_QUALIFY_TURNS[1]!);
      }
      if (assignedAgent && stage !== "calificado") {
        const flow =
          stage === "contactado"
            ? HUMAN_TURNS.contactado
            : stage === "cotizacion"
              ? HUMAN_TURNS.cotizacion
              : stage === "negociacion"
                ? [...HUMAN_TURNS.cotizacion, ...HUMAN_TURNS.negociacion]
                : stage === "ganado"
                  ? [...HUMAN_TURNS.cotizacion, ...HUMAN_TURNS.ganado]
                  : HUMAN_TURNS.perdido;
        turns.push(...flow);
      }

      let t = createdAt.getTime();
      let firstResponseAt: Date | null = null;
      let firstHumanAt: Date | null = null;
      let lastInboundAt: Date | null = null;
      const msgRows: (typeof s.messages.$inferInsert)[] = [];
      turns.forEach((turn, idx) => {
        if (idx > 0) {
          t +=
            turn.from === "ai"
              ? faker.number.int({ min: 4, max: 25 }) * 1000
              : turn.from === "user"
                ? faker.number.int({ min: 2, max: 90 }) * MIN
                : faker.number.int({ min: 1, max: 40 }) * MIN;
        }
        const at = new Date(Math.min(t, NOW.getTime() - MIN));
        const inbound = turn.from === "contact";
        if (!inbound && !firstResponseAt) firstResponseAt = at;
        if (turn.from === "user" && !firstHumanAt) firstHumanAt = at;
        if (inbound) lastInboundAt = at;
        msgRows.push({
          organizationId: orgId,
          conversationId,
          waMessageId: `wamid.SEED${faker.string.alphanumeric(32)}`,
          direction: inbound ? "inbound" : "outbound",
          senderType: turn.from === "user" ? "user" : turn.from,
          senderMembershipId: turn.from === "user" ? ownerMembershipId : null,
          type: "text",
          body: fill(turn.text, vars),
          status: inbound ? "received" : faker.datatype.boolean(0.8) ? "read" : "delivered",
          raw: idx === 0 && referral ? { referral } : null,
          sentAt: inbound ? null : at,
          createdAt: at,
        });
      });
      // Nota interna ocasional
      if (assignedAgent && faker.datatype.boolean(0.15)) {
        msgRows.push({
          organizationId: orgId,
          conversationId,
          direction: "outbound",
          senderType: "user",
          senderMembershipId: ownerMembershipId,
          type: "text",
          body: "Nota: prefiere que la contacten por la tarde.",
          isInternalNote: true,
          status: "sent",
          createdAt: new Date(Math.min(t + MIN, NOW.getTime() - MIN)),
        });
      }
      const inserted = await tx.insert(s.messages).values(msgRows).returning({
        id: s.messages.id,
        senderType: s.messages.senderType,
        createdAt: s.messages.createdAt,
        isInternalNote: s.messages.isInternalNote,
        body: s.messages.body,
      });
      messagesCount += inserted.length;
      const visible = inserted.filter((m) => !m.isInternalNote);
      const last = visible[visible.length - 1]!;
      const unread =
        last.senderType === "contact" && !closed ? faker.number.int({ min: 1, max: 3 }) : 0;
      await tx
        .update(s.conversations)
        .set({
          lastMessageAt: last.createdAt,
          lastMessagePreview: last.body?.slice(0, 140) ?? null,
          lastInboundAt,
          firstResponseAt,
          firstHumanResponseAt: firstHumanAt,
          unreadCount: unread,
        })
        .where(sql`${s.conversations.id} = ${conversationId}`);

      // Registro de la IA (una ejecución por respuesta de la IA)
      const aiMsgs = inserted.filter((m) => m.senderType === "ai");
      for (const [k, m] of aiMsgs.entries()) {
        const isLast = k === aiMsgs.length - 1;
        const handoff = isLast && Boolean(assignedAgent) && stage !== "nuevo";
        await tx.insert(s.aiRuns).values({
          organizationId: orgId,
          conversationId,
          agentId: agent!.id,
          replyMessageId: m.id,
          model: "claude-sonnet-5-5",
          decision: handoff ? "handoff" : "reply",
          reasoning: handoff
            ? `Calificación completa (score ${score}). Traspaso a ${assignedAgent!.fullName} por regla de zona ${zone.name}.`
            : "Responder con información de la base de conocimiento y continuar la calificación.",
          extracted:
            isLast && qualified
              ? {
                  tratamiento: product.name,
                  urgencia: urgency.value,
                  zona: zone.name,
                  presupuesto: budget.value,
                  decide: decides,
                }
              : null,
          score: isLast ? score : null,
          temperature: isLast ? temperature : null,
          inputTokens: faker.number.int({ min: 1800, max: 4200 }),
          outputTokens: faker.number.int({ min: 60, max: 220 }),
          cacheReadTokens: k > 0 ? faker.number.int({ min: 1500, max: 3000 }) : 0,
          latencyMs: faker.number.int({ min: 1100, max: 4800 }),
          createdAt: m.createdAt,
        });
      }

      // Oportunidad
      const lost = stage === "perdido";
      const won = stage === "ganado";
      const amount =
        product.key === "laser" || product.key === "glow6"
          ? product.price
          : product.price * faker.helpers.arrayElement([1, 1, 1, 2, 3]);
      const closeAt = new Date(
        Math.min(
          createdAt.getTime() + faker.number.int({ min: 1, max: 12 }) * DAY,
          NOW.getTime() - MIN,
        ),
      );
      const [opp] = await tx
        .insert(s.opportunities)
        .values({
          organizationId: orgId,
          contactId,
          conversationId,
          pipelineId: pipeline!.id,
          stageId: stageId(stage),
          ownerMembershipId,
          title: `${product.name} · ${fullName}`,
          amount,
          currency: "MXN",
          probability: PIPELINE.stages.find((st) => st.key === stage)!.probability,
          expectedCloseDate:
            won || lost
              ? null
              : dateKey(new Date(NOW.getTime() + faker.number.int({ min: 2, max: 25 }) * DAY)),
          lostReasonId: lost ? pick(lostRows).id : null,
          lostNote:
            lost && faker.datatype.boolean(0.4) ? "Dijo que lo retomaría el próximo mes." : null,
          wonAt: won ? closeAt : null,
          lostAt: lost ? closeAt : null,
          stageChangedAt: won || lost ? closeAt : new Date(Math.min(t, NOW.getTime() - MIN)),
          score,
          temperature,
          qualification: qualified
            ? {
                tratamiento: product.name,
                presupuesto: budget.value,
                urgencia: urgency.value,
                zona: zone.name,
                decide: decides,
              }
            : {},
          qualifiedAt: qualified ? firstResponseAt : null,
          aiSummary: qualified
            ? `${firstName} busca ${product.name.toLowerCase()} en ${zone.name}. Presupuesto: ${budget.value}. Urgencia: ${urgency.value.toLowerCase()}. ${decides ? "Decide la compra." : "Consulta la decisión con alguien más."}`
            : null,
          attributionId: attribution!.id,
          customFields: {
            sucursal:
              teamKey === "valle"
                ? zone.name === "Ensenada"
                  ? "Ensenada"
                  : "Mexicali"
                : "Tijuana",
          },
          createdAt,
          updatedAt: createdAt,
        })
        .returning({ id: s.opportunities.id });

      // Historial de etapas sintético (embudo realista): reemplaza el del trigger.
      await tx.execute(
        sql`delete from opportunity_stage_history where opportunity_id = ${opp!.id}`,
      );
      const pathEnd = lost
        ? stageOrder.indexOf(
            pick(["calificado", "contactado", "cotizacion", "negociacion"] as const),
          )
        : stageOrder.indexOf(stage);
      const path = stageOrder.slice(0, (won ? stageOrder.indexOf("negociacion") : pathEnd) + 1);
      if (won) path.push("ganado");
      if (lost) path.push("perdido");
      const span = Math.max(closeAt.getTime() - createdAt.getTime(), path.length * MIN);
      await tx.insert(s.opportunityStageHistory).values(
        path.map((key, idx) => ({
          organizationId: orgId,
          opportunityId: opp!.id,
          fromStageId: idx === 0 ? null : stageId(path[idx - 1]!),
          toStageId: stageId(key),
          changedAt: new Date(createdAt.getTime() + (span * idx) / Math.max(path.length - 1, 1)),
        })),
      );

      if (won) {
        salesCount++;
        await tx.insert(s.sales).values({
          organizationId: orgId,
          opportunityId: opp!.id,
          contactId,
          ownerMembershipId,
          amount: faker.datatype.boolean(0.25) ? Math.round(amount * 0.9) : amount,
          currency: "MXN",
          soldAt: closeAt,
          attributionId: attribution!.id,
        });
      }
      if (assignedAgent) {
        await tx.insert(s.assignments).values({
          organizationId: orgId,
          conversationId,
          opportunityId: opp!.id,
          assignedMembershipId: ownerMembershipId!,
          assignedBy: "ai",
          ruleId: teamKey === "valle" ? ruleValle!.id : ruleTj!.id,
          reason: `Zona ${zone.name} · score ${score ?? "-"}`,
          startedAt: firstResponseAt ?? createdAt,
        });
        if (!won && !lost) {
          openOppsForTasks.push({
            oppId: opp!.id,
            contactId,
            owner: assignedAgent.key,
            name: fullName,
            stage,
          });
        }
      }

      // Etiquetas
      if (won && faker.datatype.boolean(0.3)) {
        await tx
          .insert(s.contactTags)
          .values({ organizationId: orgId, contactId, tagId: tagId("VIP") });
      }
      if (temperature === "hot" && !won && !lost) {
        await tx
          .insert(s.conversationTags)
          .values({ organizationId: orgId, conversationId, tagId: tagId("Urgente") });
      }
    }

    // ── Tareas ────────────────────────────────────────────────────────────
    const adminUser = userIds.get(USERS[0]!.email)!;
    const userOf = (key: string) => userIds.get(USERS.find((u) => u.key === key)!.email)!;
    const [pVentas, pMkt, pGer] = await tx
      .insert(s.projects)
      .values([
        { organizationId: orgId, name: "Ventas", color: "emerald", isShared: true, position: 0 },
        { organizationId: orgId, name: "Marketing", color: "violet", isShared: true, position: 1 },
        {
          organizationId: orgId,
          name: "Gerencia",
          color: "amber",
          isShared: false,
          position: 2,
          description: "Privado: solo gerentes y responsables.",
        },
      ])
      .returning({ id: s.projects.id });
    const [lSeg, lCot, lCamp, lCont, lGer] = await tx
      .insert(s.taskLists)
      .values([
        { organizationId: orgId, projectId: pVentas!.id, name: "Seguimientos", position: 0 },
        {
          organizationId: orgId,
          projectId: pVentas!.id,
          name: "Cotizaciones por enviar",
          position: 1,
        },
        { organizationId: orgId, projectId: pMkt!.id, name: "Campañas del mes", position: 0 },
        { organizationId: orgId, projectId: pMkt!.id, name: "Contenido", position: 1 },
        { organizationId: orgId, projectId: pGer!.id, name: "Pendientes de gerencia", position: 0 },
      ])
      .returning({ id: s.taskLists.id });

    let taskCount = 0;
    async function addTask(
      t: Omit<typeof s.tasks.$inferInsert, "organizationId">,
      assignees: string[],
      extra?: {
        checklist?: string[];
        comments?: { author: string; body: string }[];
        subtasks?: string[];
      },
    ) {
      const [row] = await tx
        .insert(s.tasks)
        .values({ organizationId: orgId, ...t })
        .returning({ id: s.tasks.id });
      taskCount++;
      if (assignees.length) {
        await tx.insert(s.taskAssignees).values(
          assignees.map((k) => ({
            organizationId: orgId,
            taskId: row!.id,
            membershipId: member.get(k)!,
          })),
        );
      }
      if (extra?.checklist) {
        await tx.insert(s.taskChecklistItems).values(
          extra.checklist.map((label, i) => ({
            organizationId: orgId,
            taskId: row!.id,
            label,
            position: i,
            isDone: i === 0,
          })),
        );
      }
      if (extra?.comments) {
        await tx.insert(s.taskComments).values(
          extra.comments.map((c) => ({
            organizationId: orgId,
            taskId: row!.id,
            authorUserId: userOf(c.author),
            body: c.body,
          })),
        );
      }
      for (const [i, title] of (extra?.subtasks ?? []).entries()) {
        await addTask(
          {
            listId: t.listId,
            parentTaskId: row!.id,
            title,
            position: i,
            createdByUserId: t.createdByUserId,
            dueAt: t.dueAt,
          },
          assignees,
        );
      }
      return row!.id;
    }

    for (const [i, o] of openOppsForTasks.entries()) {
      const due = new Date(NOW.getTime() + faker.number.int({ min: -3, max: 6 }) * DAY);
      const isQuote = o.stage === "cotizacion";
      await addTask(
        {
          listId: isQuote ? lCot!.id : lSeg!.id,
          title: isQuote ? `Enviar cotización a ${o.name}` : `Dar seguimiento a ${o.name}`,
          priority: o.stage === "negociacion" ? "high" : "normal",
          status: faker.helpers.arrayElement(["todo", "todo", "in_progress"] as const),
          dueAt: due,
          position: i,
          contactId: o.contactId,
          opportunityId: o.oppId,
          source: isQuote ? "automation" : "manual",
          createdByUserId: userOf(o.owner),
        },
        [o.owner],
        isQuote
          ? {
              checklist: [
                "Confirmar tratamiento",
                "Aplicar promoción vigente",
                "Enviar PDF por WhatsApp",
              ],
            }
          : undefined,
      );
    }
    // Algunas tareas completadas (historial)
    for (const a of agents) {
      await addTask(
        {
          listId: lSeg!.id,
          title: "Llamar a leads fríos de la semana pasada",
          status: "done",
          completedAt: new Date(NOW.getTime() - 3 * DAY),
          dueAt: new Date(NOW.getTime() - 3 * DAY),
          createdByUserId: userOf(a.key),
        },
        [a.key],
      );
    }
    await addTask(
      {
        listId: lCamp!.id,
        title: "Subir creativos de diciembre a TikTok",
        priority: "high",
        dueAt: new Date(NOW.getTime() + 2 * DAY),
        createdByUserId: userOf("mkt"),
      },
      ["mkt"],
      {
        subtasks: ["Editar 3 videos UGC", "Escribir copys", "Configurar conjunto de anuncios"],
        comments: [
          { author: "mgr_tj", body: "Prioricen el video de la rutina glow, fue el de mejor CPL." },
        ],
      },
    );
    await addTask(
      {
        listId: lCamp!.id,
        title: "Reporte semanal de CPL y ROAS",
        recurrenceRule: "FREQ=WEEKLY;BYDAY=MO",
        dueAt: new Date(NOW.getTime() + 1 * DAY),
        createdByUserId: userOf("mkt"),
      },
      ["mkt"],
    );
    await addTask(
      {
        listId: lCont!.id,
        title: "Grabar testimonio de clienta VIP",
        dueAt: new Date(NOW.getTime() - 2 * DAY),
        status: "blocked",
        createdByUserId: userOf("mkt"),
      },
      ["mkt", "ana"],
      { comments: [{ author: "ana", body: "La clienta puede el sábado en la mañana." }] },
    );
    await addTask(
      {
        listId: lGer!.id,
        title: "Revisión semanal del pipeline",
        recurrenceRule: "FREQ=WEEKLY;BYDAY=FR",
        priority: "high",
        dueAt: new Date(NOW.getTime() + 3 * DAY),
        createdByUserId: userOf("mgr_tj"),
      },
      ["mgr_tj", "mgr_valle"],
    );
    await addTask(
      {
        listId: lGer!.id,
        title: "Capacitación: manejo de objeción de precio",
        dueAt: new Date(NOW.getTime() + 8 * DAY),
        createdByUserId: adminUser,
      },
      ["mgr_valle"],
      {
        checklist: [
          "Preparar casos reales del inbox",
          "Agendar sesión con asesores",
          "Medir tasa de cierre antes/después",
        ],
      },
    );

    // ── Metas del mes ─────────────────────────────────────────────────────
    const monthStart = dateKey(new Date(Date.UTC(NOW.getUTCFullYear(), NOW.getUTCMonth(), 1)));
    const monthEnd = dateKey(new Date(Date.UTC(NOW.getUTCFullYear(), NOW.getUTCMonth() + 1, 0)));
    const period = { periodStart: monthStart, periodEnd: monthEnd };
    await tx.insert(s.goals).values([
      {
        organizationId: orgId,
        name: "Ventas del mes (empresa)",
        scope: "org",
        metric: "sales_amount",
        target: 350000,
        unit: "MXN",
        ...period,
      },
      ...TEAMS.map((t) => ({
        organizationId: orgId,
        name: `Ventas ${t.name}`,
        scope: "team" as const,
        teamId: teamIds.get(t.key)!,
        metric: "sales_amount" as const,
        target: t.key === "tijuana" ? 210000 : 140000,
        unit: "MXN",
        ...period,
      })),
      ...agents.map((a) => ({
        organizationId: orgId,
        name: "Ventas del mes",
        scope: "person" as const,
        membershipId: member.get(a.key)!,
        metric: "sales_amount" as const,
        target: 60000,
        unit: "MXN",
        ...period,
      })),
      ...agents.map((a) => ({
        organizationId: orgId,
        name: "Leads atendidos",
        scope: "person" as const,
        membershipId: member.get(a.key)!,
        metric: "leads_handled" as const,
        target: 40,
        ...period,
      })),
    ]);
    const callGoals = await tx
      .insert(s.goals)
      .values(
        agents.map((a) => ({
          organizationId: orgId,
          name: "Llamadas de seguimiento",
          scope: "person" as const,
          membershipId: member.get(a.key)!,
          metric: "calls" as const,
          target: 80,
          tracking: "manual" as const,
          ...period,
        })),
      )
      .returning({ id: s.goals.id, membershipId: s.goals.membershipId });
    for (const g of callGoals) {
      const a = agents.find((x) => member.get(x.key) === g.membershipId)!;
      await tx.insert(s.goalProgress).values(
        Array.from({ length: 3 }, (_, w) => ({
          organizationId: orgId,
          goalId: g.id,
          value: faker.number.int({ min: 8, max: 20 }),
          source: "manual" as const,
          note: `Semana ${w + 1}`,
          recordedByUserId: userOf(a.key),
          recordedAt: new Date(NOW.getTime() - (21 - w * 7) * DAY),
        })),
      );
    }

    // ── Notificaciones ────────────────────────────────────────────────────
    await tx.insert(s.notifications).values([
      ...agents.map((a) => ({
        organizationId: orgId,
        userId: userOf(a.key),
        type: "lead_assigned",
        title: "Nuevo lead asignado",
        body: "La IA calificó un lead caliente y te lo asignó.",
        link: "/inbox",
        createdAt: new Date(NOW.getTime() - faker.number.int({ min: 5, max: 300 }) * MIN),
      })),
      ...["mgr_tj", "mgr_valle"].map((k) => ({
        organizationId: orgId,
        userId: userOf(k),
        type: "sla_breach",
        title: "Lead caliente sin respuesta",
        body: "Un lead con score alto lleva más de 15 minutos sin respuesta humana.",
        link: "/inbox",
      })),
    ]);

    // ── Otra organización (aislamiento multi-empresa) ─────────────────────
    const [other] = await tx
      .insert(s.organizations)
      .values({ name: OTHER_ORG.name, slug: OTHER_ORG.slug, timezone: "America/Mexico_City" })
      .returning({ id: s.organizations.id });
    const otherAdminId = userIds.get(OTHER_ORG.admin.email)!;
    await tx
      .insert(s.profiles)
      .values({
        id: otherAdminId,
        email: OTHER_ORG.admin.email,
        fullName: OTHER_ORG.admin.fullName,
      })
      .onConflictDoNothing();
    const [otherMember] = await tx
      .insert(s.memberships)
      .values({ organizationId: other!.id, userId: otherAdminId, role: "admin" })
      .returning({ id: s.memberships.id });
    const [otherContact] = await tx
      .insert(s.contacts)
      .values({
        organizationId: other!.id,
        phoneE164: "+525512345678",
        name: "Cliente de otra empresa",
        ownerMembershipId: otherMember!.id,
      })
      .returning({ id: s.contacts.id });
    const [otherConv] = await tx
      .insert(s.conversations)
      .values({
        organizationId: other!.id,
        contactId: otherContact!.id,
        assignedMembershipId: otherMember!.id,
        handler: "human",
      })
      .returning({ id: s.conversations.id });
    await tx.insert(s.messages).values({
      organizationId: other!.id,
      conversationId: otherConv!.id,
      direction: "inbound",
      senderType: "contact",
      body: "Mensaje privado de otra empresa",
      status: "received",
    });

    return {
      orgId,
      contacts: CONTACT_COUNT,
      messages: messagesCount,
      sales: salesCount,
      tasks: taskCount,
      spendRows: spendRows.length,
    };
  });

  await client.end();

  console.log("✓ Seed completo");
  console.table(stats);
  console.log("\nUsuarios de prueba (contraseña: SEED_DEFAULT_PASSWORD de .env.local):");
  console.table(USERS.map((u) => ({ rol: u.role, nombre: u.fullName, correo: u.email })));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
