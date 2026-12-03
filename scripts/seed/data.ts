/**
 * Catálogo de datos de prueba de GrowGlow MX.
 *
 * SUPUESTO: no tenemos definida la industria, así que el ejemplo es una clínica de
 * estética / skincare en Baja California. Para cambiar de giro basta con editar este
 * archivo (productos, zonas, campañas, base de conocimiento y guiones de chat) y
 * correr `pnpm db:seed` de nuevo.
 */

import type { HandoffRules, QualificationField } from "../../src/server/db/schema/ai";

export const ORG = {
  name: "GrowGlow MX",
  slug: "growglow-mx",
  timezone: "America/Tijuana",
  currency: "MXN",
  locale: "es-MX",
  defaultCountry: "MX",
} as const;

/** Segunda organización: solo existe para probar aislamiento multi-empresa (RLS). */
export const OTHER_ORG = {
  name: "Otra Empresa Demo",
  slug: "otra-empresa-demo",
  admin: { email: "admin@otra-empresa.test", fullName: "Admin Otra Empresa" },
} as const;

export type SeedRole = "admin" | "manager" | "agent" | "marketing";

export type SeedUser = {
  key: string;
  email: string;
  fullName: string;
  role: SeedRole;
  team?: "tijuana" | "valle";
  zones?: string[];
};

export const USERS: SeedUser[] = [
  { key: "admin", email: "admin@growglow.test", fullName: "Sofía Ramírez", role: "admin" },
  {
    key: "mgr_tj",
    email: "carlos@growglow.test",
    fullName: "Carlos Mendoza",
    role: "manager",
    team: "tijuana",
  },
  {
    key: "mgr_valle",
    email: "daniela@growglow.test",
    fullName: "Daniela Ortiz",
    role: "manager",
    team: "valle",
  },
  {
    key: "ana",
    email: "ana@growglow.test",
    fullName: "Ana López",
    role: "agent",
    team: "tijuana",
    zones: ["Tijuana", "Rosarito"],
  },
  {
    key: "luis",
    email: "luis@growglow.test",
    fullName: "Luis Hernández",
    role: "agent",
    team: "tijuana",
    zones: ["Tijuana", "Tecate"],
  },
  {
    key: "mariana",
    email: "mariana@growglow.test",
    fullName: "Mariana Castro",
    role: "agent",
    team: "tijuana",
    zones: ["Tijuana"],
  },
  {
    key: "jorge",
    email: "jorge@growglow.test",
    fullName: "Jorge Salinas",
    role: "agent",
    team: "valle",
    zones: ["Mexicali"],
  },
  {
    key: "valeria",
    email: "valeria@growglow.test",
    fullName: "Valeria Torres",
    role: "agent",
    team: "valle",
    zones: ["Ensenada", "Mexicali"],
  },
  { key: "mkt", email: "paola@growglow.test", fullName: "Paola Navarro", role: "marketing" },
];

export const TEAMS = [
  { key: "tijuana", name: "Ventas Tijuana", manager: "mgr_tj" },
  { key: "valle", name: "Ventas Mexicali / Ensenada", manager: "mgr_valle" },
] as const;

export const ZONES = [
  { name: "Tijuana", areaCode: "664", weight: 45 },
  { name: "Mexicali", areaCode: "686", weight: 20 },
  { name: "Ensenada", areaCode: "646", weight: 15 },
  { name: "Rosarito", areaCode: "661", weight: 10 },
  { name: "Tecate", areaCode: "665", weight: 10 },
] as const;

export const PRODUCTS = [
  { key: "limpieza", name: "Limpieza facial profunda", price: 890 },
  { key: "hydrafacial", name: "Hydrafacial", price: 1800 },
  { key: "peeling", name: "Peeling químico", price: 1500 },
  { key: "micro", name: "Microdermoabrasión", price: 1200 },
  { key: "glow6", name: "Paquete Glow (6 sesiones)", price: 8900 },
  { key: "laser", name: "Depilación láser (8 sesiones, zona mediana)", price: 6500 },
  { key: "botox", name: "Toxina botulínica (por zona)", price: 3500 },
  { key: "relleno", name: "Relleno de ácido hialurónico (1 ml)", price: 5500 },
] as const;

export type ProductKey = (typeof PRODUCTS)[number]["key"];

// ── Pipeline ────────────────────────────────────────────────────────────────

export const PIPELINE = {
  name: "Ventas",
  stages: [
    { key: "nuevo", name: "Nuevo", probability: 10, kind: "open", color: "slate" },
    {
      key: "calificado",
      name: "Calificado por IA",
      probability: 25,
      kind: "open",
      color: "violet",
    },
    { key: "contactado", name: "Contactado", probability: 40, kind: "open", color: "blue" },
    { key: "cotizacion", name: "Cotización", probability: 60, kind: "open", color: "amber" },
    { key: "negociacion", name: "Negociación", probability: 80, kind: "open", color: "orange" },
    { key: "ganado", name: "Ganado", probability: 100, kind: "won", color: "emerald" },
    { key: "perdido", name: "Perdido", probability: 0, kind: "lost", color: "rose" },
  ],
} as const;

export type StageKey = (typeof PIPELINE.stages)[number]["key"];

export const LOST_REASONS = [
  "Precio alto",
  "Eligió a la competencia",
  "No respondió",
  "Fuera de zona de servicio",
  "Solo estaba cotizando",
  "Ya no le interesa",
];

// ── Campañas ────────────────────────────────────────────────────────────────

export type SeedCampaign = {
  key: string;
  platform: "meta" | "google" | "tiktok";
  externalId: string;
  name: string;
  product: ProductKey;
  /** Gasto diario aproximado (MXN) para todo la campaña. */
  dailyBudget: number;
  adSets: { externalId: string; name: string; ads: { externalId: string; name: string }[] }[];
};

export const CAMPAIGNS: SeedCampaign[] = [
  {
    key: "meta_hydra",
    platform: "meta",
    externalId: "120210000000101",
    name: "Meta | CTWA Hydrafacial",
    product: "hydrafacial",
    dailyBudget: 900,
    adSets: [
      {
        externalId: "120210000000111",
        name: "Mujeres 25-45 Tijuana",
        ads: [
          { externalId: "120210000000121", name: "Video antes/después" },
          { externalId: "120210000000122", name: "Carrusel promo 2x1" },
        ],
      },
      {
        externalId: "120210000000112",
        name: "Lookalike clientes 1%",
        ads: [{ externalId: "120210000000123", name: "Testimonio Karla" }],
      },
    ],
  },
  {
    key: "meta_laser",
    platform: "meta",
    externalId: "120210000000201",
    name: "Meta | CTWA Depilación láser",
    product: "laser",
    dailyBudget: 650,
    adSets: [
      {
        externalId: "120210000000211",
        name: "Intereses belleza BC",
        ads: [
          { externalId: "120210000000221", name: "Reel 'adiós rastrillo'" },
          { externalId: "120210000000222", name: "Imagen precio paquete" },
        ],
      },
    ],
  },
  {
    key: "google_search",
    platform: "google",
    externalId: "21000000301",
    name: "Google | Search Faciales Tijuana",
    product: "limpieza",
    dailyBudget: 700,
    adSets: [
      {
        externalId: "21000000311",
        name: "Hydrafacial Tijuana",
        ads: [{ externalId: "21000000321", name: "RSA Hydrafacial" }],
      },
      {
        externalId: "21000000312",
        name: "Limpieza facial",
        ads: [{ externalId: "21000000322", name: "RSA Limpieza profunda" }],
      },
    ],
  },
  {
    key: "tiktok_glow",
    platform: "tiktok",
    externalId: "1780000000401",
    name: "TikTok | Glow Challenge",
    product: "glow6",
    dailyBudget: 450,
    adSets: [
      {
        externalId: "1780000000411",
        name: "18-34 Baja California",
        ads: [
          { externalId: "1780000000421", name: "UGC rutina glow" },
          { externalId: "1780000000422", name: "Trend 'glow up'" },
        ],
      },
    ],
  },
];

// ── IA ──────────────────────────────────────────────────────────────────────

export const AI_AGENT = {
  name: "Glow Assistant",
  tone: "Cálida, cercana y profesional. Tutea, usa frases cortas y como máximo un emoji por mensaje.",
  systemPrompt:
    "Eres la asistente virtual de GrowGlow MX, una clínica de estética en Baja California. " +
    "Tu objetivo es responder dudas con la base de conocimiento, calificar al lead y agendar una valoración con un asesor. " +
    "Nunca inventes precios, promociones ni resultados médicos que no estén en la base de conocimiento. " +
    "Si te preguntan si eres una persona, di con naturalidad que eres una asistente virtual.",
  qualificationFields: [
    {
      key: "tratamiento",
      label: "Tratamiento de interés",
      question: "¿Qué tratamiento te interesa o qué te gustaría mejorar de tu piel?",
      type: "select",
      options: [
        "Hydrafacial",
        "Limpieza facial",
        "Peeling",
        "Depilación láser",
        "Botox",
        "Rellenos",
        "Paquete Glow",
        "No sabe",
      ],
      weight: 20,
      required: true,
    },
    {
      key: "presupuesto",
      label: "Presupuesto",
      question: "¿Tienes un presupuesto aproximado en mente?",
      type: "select",
      options: ["Menos de $1,000", "$1,000 – $3,000", "$3,000 – $8,000", "Más de $8,000"],
      weight: 25,
      required: true,
    },
    {
      key: "urgencia",
      label: "¿Para cuándo?",
      question: "¿Para cuándo te gustaría hacerte el tratamiento?",
      type: "select",
      options: ["Esta semana", "Este mes", "En 1-3 meses", "Solo estoy viendo"],
      weight: 25,
      required: true,
    },
    {
      key: "zona",
      label: "Ciudad",
      question: "¿En qué ciudad estás?",
      type: "select",
      options: ["Tijuana", "Mexicali", "Ensenada", "Rosarito", "Tecate", "Otra"],
      weight: 15,
      required: true,
    },
    {
      key: "decide",
      label: "¿Decide la compra?",
      question: "¿La decisión es tuya o la consultas con alguien más?",
      type: "boolean",
      weight: 15,
      required: false,
    },
  ] satisfies QualificationField[],
  handoffRules: {
    onQualified: true,
    onHumanRequest: true,
    onNegativeSentiment: true,
    onOutOfScope: true,
    maxAiMessages: 12,
  } satisfies HandoffRules,
};

export const KNOWLEDGE_BASE: {
  category: "product" | "price" | "faq" | "hours" | "zone" | "policy";
  title: string;
  content: string;
}[] = [
  ...PRODUCTS.map((p) => ({
    category: "price" as const,
    title: p.name,
    content: `${p.name}: $${p.price.toLocaleString("es-MX")} MXN. Incluye valoración de piel sin costo.`,
  })),
  {
    category: "hours",
    title: "Horario",
    content:
      "Lunes a viernes de 9:00 a 19:00 y sábados de 10:00 a 14:00 (hora de Tijuana). Domingos cerrado.",
  },
  {
    category: "zone",
    title: "Sucursales",
    content:
      "Tijuana (Zona Río, Blvd. Sánchez Taboada), Mexicali (Centro Cívico) y Ensenada (Av. Reforma). " +
      "Atendemos a clientes de Rosarito y Tecate en la sucursal de Tijuana.",
  },
  {
    category: "faq",
    title: "¿Duele el Hydrafacial?",
    content:
      "No. Es un tratamiento no invasivo, se siente como un masaje con succión suave y no requiere tiempo de recuperación.",
  },
  {
    category: "faq",
    title: "Formas de pago",
    content:
      "Efectivo, tarjeta de débito/crédito y transferencia. Meses sin intereses (3 y 6 MSI) en paquetes desde $5,000.",
  },
  {
    category: "policy",
    title: "Apartado de citas",
    content:
      "Las citas se apartan con un anticipo de $300 MXN que se descuenta del tratamiento. Cancelaciones con 24 h de anticipación.",
  },
  {
    category: "policy",
    title: "Tratamientos médicos",
    content:
      "Toxina botulínica y rellenos los aplica una médica certificada, previa valoración presencial. " +
      "La asistente no da diagnósticos ni recomendaciones médicas.",
  },
];

export const QUICK_REPLIES = [
  {
    shortcut: "/hola",
    title: "Saludo",
    body: "¡Hola! Soy {asesor} de GrowGlow MX 😊 ¿En qué te puedo ayudar?",
  },
  {
    shortcut: "/ubicacion",
    title: "Ubicación",
    body: "Estamos en Zona Río, Blvd. Sánchez Taboada, Tijuana. ¿Te comparto la ubicación en el mapa?",
  },
  {
    shortcut: "/agenda",
    title: "Agendar",
    body: "¿Qué día y horario te queda mejor para tu valoración? Tenemos espacios esta semana.",
  },
  {
    shortcut: "/pago",
    title: "Formas de pago",
    body: "Aceptamos efectivo, tarjeta y transferencia. En paquetes desde $5,000 hay 3 y 6 MSI.",
  },
];

export const TAGS = [
  { name: "VIP", color: "amber" },
  { name: "Recompra", color: "emerald" },
  { name: "Promoción", color: "violet" },
  { name: "Urgente", color: "rose" },
  { name: "Requiere factura", color: "blue" },
];

export const TEMPLATES = [
  {
    name: "bienvenida",
    category: "utility",
    body: "¡Hola {{1}}! Gracias por escribir a GrowGlow MX. ¿Te gustaría agendar tu valoración gratuita?",
  },
  {
    name: "seguimiento_cotizacion",
    category: "utility",
    body: "Hola {{1}}, te escribe {{2}} de GrowGlow MX. ¿Pudiste revisar la cotización de {{3}}?",
  },
  {
    name: "promo_mes",
    category: "marketing",
    body: "✨ {{1}}, este mes tu Hydrafacial a $1,500. Responde SÍ para apartar tu lugar.",
  },
] as const;

// ── Guiones de conversación ─────────────────────────────────────────────────

export type ScriptTurn = { from: "contact" | "ai" | "user"; text: string };

/** Primeros mensajes del lead según el origen (Meta CTWA manda el anuncio en `referral`). */
export const OPENERS: Record<"meta" | "google" | "tiktok" | "organic", string[]> = {
  meta: [
    "Hola, vi su anuncio del {producto}, ¿qué precio tiene?",
    "Hola! Me interesa la promo del anuncio",
    "Buenas tardes, quiero información del {producto}",
  ],
  google: ["Hola, quiero info #{code}", "Hola, quiero información #{code}"],
  tiktok: ["Hola, quiero info #{code} 😍", "Holaa vi su video en TikTok #{code}"],
  organic: [
    "Hola, me pasaron su número, ¿hacen {producto}?",
    "Buen día, ¿tienen citas para esta semana?",
    "Hola, ¿dónde están ubicados?",
  ],
};

export const AI_QUALIFY_TURNS: ScriptTurn[] = [
  {
    from: "ai",
    text: "¡Hola {nombre}! Soy Glow, la asistente virtual de GrowGlow MX ✨ Con gusto te ayudo. El {producto} tiene un precio de ${precio} MXN e incluye valoración sin costo. ¿Para cuándo te gustaría hacértelo?",
  },
  { from: "contact", text: "{urgencia_texto}" },
  {
    from: "ai",
    text: "¡Perfecto! ¿En qué ciudad estás? Tenemos sucursales en Tijuana, Mexicali y Ensenada.",
  },
  { from: "contact", text: "En {zona}" },
  {
    from: "ai",
    text: "Genial. Para recomendarte la mejor opción, ¿tienes un presupuesto aproximado en mente?",
  },
  { from: "contact", text: "{presupuesto_texto}" },
];

export const HANDOFF_TURN: ScriptTurn = {
  from: "ai",
  text: "¡Gracias, {nombre}! Te comunico con {asesor}, tu asesora/or, para apartar tu cita 🙌",
};

export const HUMAN_TURNS: Record<
  "contactado" | "cotizacion" | "negociacion" | "ganado" | "perdido",
  ScriptTurn[]
> = {
  contactado: [
    {
      from: "user",
      text: "¡Hola {nombre}! Soy {asesor} de GrowGlow MX. ¿Te queda bien una valoración el jueves a las 5 pm?",
    },
    { from: "contact", text: "Déjame checar y te confirmo" },
  ],
  cotizacion: [
    {
      from: "user",
      text: "¡Hola {nombre}! Soy {asesor}. Te comparto la cotización del {producto}: ${precio} MXN, con 3 MSI.",
    },
    { from: "contact", text: "Ok, lo platico y te aviso" },
    { from: "user", text: "Claro, cualquier duda aquí estoy 😊" },
  ],
  negociacion: [
    {
      from: "user",
      text: "{nombre}, si apartas esta semana te dejo el {producto} con 10% de descuento.",
    },
    { from: "contact", text: "¿Y si pago en efectivo me lo dejan en menos?" },
    { from: "user", text: "Déjame revisarlo con mi gerente y te confirmo hoy mismo." },
  ],
  ganado: [
    {
      from: "user",
      text: "¡Listo {nombre}! Tu cita quedó para el sábado a las 11:00. Te mando la ubicación 📍",
    },
    { from: "contact", text: "Perfecto, muchas gracias!!" },
  ],
  perdido: [
    { from: "user", text: "Hola {nombre}, ¿pudiste revisar la información del {producto}?" },
    { from: "contact", text: "Gracias, por ahora no. Está un poco fuera de mi presupuesto" },
  ],
};

export const URGENCY_ANSWERS = [
  { value: "Esta semana", text: "Lo antes posible, esta semana si se puede", score: 25 },
  { value: "Este mes", text: "Este mes", score: 18 },
  { value: "En 1-3 meses", text: "Tal vez en uno o dos meses", score: 8 },
  { value: "Solo estoy viendo", text: "Nomás estoy viendo precios", score: 2 },
];

export const BUDGET_ANSWERS = [
  { value: "Más de $8,000", text: "Lo que sea necesario, quiero algo bueno", score: 25 },
  { value: "$3,000 – $8,000", text: "Como unos 5 mil", score: 20 },
  { value: "$1,000 – $3,000", text: "Entre mil y tres mil", score: 12 },
  { value: "Menos de $1,000", text: "Algo económico, menos de mil", score: 4 },
];
