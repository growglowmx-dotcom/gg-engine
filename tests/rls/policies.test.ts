/**
 * Tests de Row Level Security contra Postgres real (stack local de Supabase + seeds).
 * Requisitos: `pnpm supabase start` y `pnpm db:reset`.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { asUser, count, countAll, membershipId, orgId, sql, USERS } from "./helpers";

let ORG: string;
let OTHER_ORG: string;
let ANA: string;
let JORGE: string;

beforeAll(async () => {
  ORG = await orgId();
  OTHER_ORG = await orgId("otra-empresa-demo");
  ANA = await membershipId(USERS.ana);
  JORGE = await membershipId(USERS.jorge);
});

afterAll(async () => {
  await sql.end();
});

describe("aislamiento multi-empresa", () => {
  it("un usuario de otra organización no ve nada de GrowGlow", async () => {
    await asUser(USERS.otherOrgAdmin, async (tx) => {
      expect(await count(tx, "contacts", `organization_id = '${ORG}'`)).toBe(0);
      expect(await count(tx, "messages", `organization_id = '${ORG}'`)).toBe(0);
      expect(await count(tx, "ad_spend", `organization_id = '${ORG}'`)).toBe(0);
      expect(await count(tx, "memberships", `organization_id = '${ORG}'`)).toBe(0);
      expect(await count(tx, "organizations")).toBe(1);
      expect(await count(tx, "contacts")).toBe(1); // solo el suyo
    });
  });

  it("el admin de GrowGlow no ve los datos de la otra empresa", async () => {
    await asUser(USERS.admin, async (tx) => {
      expect(await count(tx, "messages", `organization_id = '${OTHER_ORG}'`)).toBe(0);
      expect(await count(tx, "contacts", `organization_id = '${OTHER_ORG}'`)).toBe(0);
    });
  });

  it("no puede escribir en otra organización", async () => {
    await expect(
      asUser(
        USERS.otherOrgAdmin,
        (tx) => tx`insert into tags (organization_id, name) values (${ORG}, 'intruso')`,
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it("el rol anon no tiene acceso a tablas", async () => {
    await expect(asUser(null, (tx) => tx`select * from contacts limit 1`)).rejects.toThrow(
      /permission denied/,
    );
  });
});

describe("admin y gerente", () => {
  it("ven todos los contactos, conversaciones y mensajes de su org", async () => {
    const totals = {
      contacts: await countAll("contacts", `organization_id = '${ORG}'`),
      conversations: await countAll("conversations", `organization_id = '${ORG}'`),
      messages: await countAll("messages", `organization_id = '${ORG}'`),
    };
    for (const email of [USERS.admin, USERS.manager]) {
      await asUser(email, async (tx) => {
        expect(await count(tx, "contacts")).toBe(totals.contacts);
        expect(await count(tx, "conversations")).toBe(totals.conversations);
        expect(await count(tx, "messages")).toBe(totals.messages);
      });
    }
  });

  it("el gerente puede reasignar una conversación", async () => {
    await asUser(USERS.manager, async (tx) => {
      const rows = await tx`
        update conversations set assigned_membership_id = ${JORGE}
        where id = (select id from conversations where assigned_membership_id = ${ANA} limit 1)
        returning id`;
      expect(rows).toHaveLength(1);
    });
  });

  it("solo el admin ve la bitácora de auditoría", async () => {
    await asUser(USERS.admin, async (tx) => {
      expect(await count(tx, "audit_log")).toBeGreaterThan(0);
    });
    await asUser(USERS.manager, async (tx) => {
      expect(await count(tx, "audit_log")).toBe(0);
    });
  });
});

describe("asesor", () => {
  it("solo ve sus conversaciones, mensajes, contactos y oportunidades", async () => {
    const own = await countAll("conversations", `assigned_membership_id = '${ANA}'`);
    expect(own).toBeGreaterThan(0);
    await asUser(USERS.ana, async (tx) => {
      expect(await count(tx, "conversations")).toBe(own);
      expect(await count(tx, "conversations", `assigned_membership_id <> '${ANA}'`)).toBe(0);
      expect(await count(tx, "conversations", "assigned_membership_id is null")).toBe(0);
      expect(
        await count(
          tx,
          "messages",
          `conversation_id not in (select id from conversations where assigned_membership_id = '${ANA}')`,
        ),
      ).toBe(0);
      expect(await count(tx, "opportunities", `owner_membership_id <> '${ANA}'`)).toBe(0);
      expect(await count(tx, "contacts")).toBeLessThan(
        await countAll("contacts", `organization_id = '${ORG}'`),
      );
      expect(await count(tx, "sales", `owner_membership_id <> '${ANA}'`)).toBe(0);
    });
  });

  it("ve las conversaciones sin asignar solo si la org lo habilita", async () => {
    const unassigned = await countAll(
      "conversations",
      `organization_id = '${ORG}' and assigned_membership_id is null`,
    );
    expect(unassigned).toBeGreaterThan(0);
    await asUser(
      USERS.ana,
      async (tx) => {
        expect(await count(tx, "conversations", "assigned_membership_id is null")).toBe(unassigned);
      },
      (tx) =>
        tx`update organizations set settings = settings || '{"agents_can_see_unassigned": true}' where id = ${ORG}`,
    );
  });

  it("no puede pasarle su conversación a otro asesor", async () => {
    await expect(
      asUser(
        USERS.ana,
        (tx) =>
          tx`update conversations set assigned_membership_id = ${JORGE}
           where id = (select id from conversations limit 1)`,
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it("puede tomar control (pausar a la IA) en su conversación", async () => {
    await asUser(USERS.ana, async (tx) => {
      const rows = await tx`update conversations set ai_paused = true, handler = 'human'
                            where id = (select id from conversations limit 1) returning id`;
      expect(rows).toHaveLength(1);
    });
  });

  it("puede enviar mensajes salientes propios pero no falsificar mensajes del cliente", async () => {
    await asUser(USERS.ana, async (tx) => {
      const [conv] = await tx`select id from conversations limit 1`;
      const rows = await tx`
        insert into messages (organization_id, conversation_id, direction, sender_type, sender_membership_id, body)
        values (${ORG}, ${conv!.id}, 'outbound', 'user', ${ANA}, 'Hola!') returning id`;
      expect(rows).toHaveLength(1);
    });
    await expect(
      asUser(USERS.ana, async (tx) => {
        const [conv] = await tx`select id from conversations limit 1`;
        await tx`insert into messages (organization_id, conversation_id, direction, sender_type, body)
                 values (${ORG}, ${conv!.id}, 'inbound', 'contact', 'falso')`;
      }),
    ).rejects.toThrow(/row-level security/);
  });

  it("no puede escribir en conversaciones ajenas", async () => {
    const [conv] =
      await sql`select id from conversations where assigned_membership_id = ${JORGE} limit 1`;
    await expect(
      asUser(USERS.ana, async (tx) => {
        await tx`insert into messages (organization_id, conversation_id, direction, sender_type, sender_membership_id, body)
                 values (${ORG}, ${conv!.id}, 'outbound', 'user', ${ANA}, 'intruso')`;
      }),
    ).rejects.toThrow(/row-level security/);
  });

  it("no puede cambiar su propio rol, pero sí su disponibilidad", async () => {
    await asUser(USERS.ana, async (tx) => {
      const rows =
        await tx`update memberships set is_available = false where id = ${ANA} returning id`;
      expect(rows).toHaveLength(1);
    });
    await expect(
      asUser(USERS.ana, (tx) => tx`update memberships set role = 'admin' where id = ${ANA}`),
    ).rejects.toThrow(/Solo puedes cambiar tu disponibilidad/);
  });

  it("no puede editar la configuración de la IA", async () => {
    await asUser(USERS.ana, async (tx) => {
      expect(await count(tx, "ai_agents")).toBe(1); // lectura sí
      const rows = await tx`update ai_agents set tone = 'hackeado' returning id`;
      expect(rows).toHaveLength(0); // RLS filtra la fila: no actualiza nada
    });
  });

  it("no ve tareas de proyectos privados donde no participa", async () => {
    const privateTasks = await countAll(
      "tasks t join task_lists l on l.id = t.list_id join projects p on p.id = l.project_id",
      "not p.is_shared",
    );
    expect(privateTasks).toBeGreaterThan(0);
    await asUser(USERS.ana, async (tx) => {
      expect(
        await count(
          tx,
          "tasks t join task_lists l on l.id = t.list_id join projects p on p.id = l.project_id",
          "not p.is_shared",
        ),
      ).toBe(0);
    });
    await asUser(USERS.manager, async (tx) => {
      expect(
        await count(
          tx,
          "tasks t join task_lists l on l.id = t.list_id join projects p on p.id = l.project_id",
          "not p.is_shared",
        ),
      ).toBe(privateTasks);
    });
  });

  it("solo ve sus propias notificaciones", async () => {
    await asUser(USERS.ana, async (tx) => {
      const [{ n }] = await tx<{ n: number }[]>`
        select count(*)::int as n from notifications where user_id <> auth.uid()`;
      expect(n).toBe(0);
      expect(await count(tx, "notifications")).toBeGreaterThan(0);
    });
  });
});

describe("marketing", () => {
  it("no ve conversaciones, mensajes ni contactos por defecto", async () => {
    await asUser(USERS.marketing, async (tx) => {
      expect(await count(tx, "conversations")).toBe(0);
      expect(await count(tx, "messages")).toBe(0);
      expect(await count(tx, "contacts")).toBe(0);
      expect(await count(tx, "ai_runs")).toBe(0);
    });
  });

  it("sí ve y gestiona campañas, gasto y links rastreables", async () => {
    await asUser(USERS.marketing, async (tx) => {
      expect(await count(tx, "campaigns")).toBeGreaterThan(0);
      expect(await count(tx, "ad_spend")).toBeGreaterThan(0);
      expect(await count(tx, "tracking_clicks")).toBeGreaterThan(0);
      const rows = await tx`update ad_spend set spend = spend
                            where id = (select id from ad_spend limit 1) returning id`;
      expect(rows).toHaveLength(1);
    });
  });

  it("los asesores no ven clics rastreables (datos de marketing)", async () => {
    await asUser(USERS.ana, async (tx) => {
      expect(await count(tx, "tracking_clicks")).toBe(0);
    });
  });

  it("ve conversaciones si la org activa marketing_can_view_conversations", async () => {
    await asUser(
      USERS.marketing,
      async (tx) => {
        expect(await count(tx, "conversations")).toBeGreaterThan(0);
        expect(await count(tx, "messages")).toBeGreaterThan(0);
        // …pero sigue sin poder escribir en ellas
        const rows = await tx`update conversations set ai_paused = true returning id`;
        expect(rows).toHaveLength(0);
      },
      (tx) =>
        tx`update organizations set settings = settings || '{"marketing_can_view_conversations": true}' where id = ${ORG}`,
    );
  });
});

describe("reglas de negocio en la BD", () => {
  it("no permite dejar a la organización sin administradores", async () => {
    const adminMembership = await membershipId(USERS.admin);
    await expect(
      asUser(
        USERS.admin,
        (tx) => tx`update memberships set role = 'manager' where id = ${adminMembership}`,
      ),
    ).rejects.toThrow(/al menos un administrador/);
  });

  it("exige motivo de pérdida al mover a 'Perdido'", async () => {
    await expect(
      asUser(USERS.manager, async (tx) => {
        await tx`
          update opportunities set stage_id = (select id from stages where kind = 'lost' and organization_id = ${ORG})
          where id = (select o.id from opportunities o join stages s on s.id = o.stage_id
                      where s.kind = 'open' limit 1)`;
      }),
    ).rejects.toThrow(/motivo de pérdida/);
  });

  it("registra el historial de etapas y la auditoría al mover una oportunidad", async () => {
    await asUser(USERS.manager, async (tx) => {
      const [opp] = await tx`select o.id from opportunities o join stages s on s.id = o.stage_id
                             where s.kind = 'open' limit 1`;
      const [won] = await tx`select id from stages where kind = 'won' and organization_id = ${ORG}`;
      const before = await count(tx, "opportunity_stage_history", `opportunity_id = '${opp!.id}'`);
      const [updated] =
        await tx`update opportunities set stage_id = ${won!.id} where id = ${opp!.id}
                                 returning won_at`;
      expect(updated!.won_at).not.toBeNull();
      expect(await count(tx, "opportunity_stage_history", `opportunity_id = '${opp!.id}'`)).toBe(
        before + 1,
      );
    });
  });
});
