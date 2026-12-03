import { Inngest } from "inngest";

/** Cliente de Inngest. Las llaves salen de INNGEST_EVENT_KEY / INNGEST_SIGNING_KEY. */
export const inngest = new Inngest({ id: "gg-engine" });
