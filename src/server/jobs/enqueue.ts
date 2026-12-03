import "server-only";

import { after } from "next/server";

import { queueMode } from "@/lib/env";

import { inngest } from "./client";
import type { JobEvents, JobName } from "./events";
import { jobHandlers } from "./handlers";

/**
 * Encola un job.
 * - `inngest`: lo manda a Inngest (reintentos, concurrencia por conversación).
 * - `inline`: lo corre en este proceso con `after()` cuando ya se respondió la
 *   petición. Fuera de una petición (scripts, tests) lo corre en el momento.
 */
export async function enqueue<K extends JobName>(name: K, data: JobEvents[K]): Promise<void> {
  if (queueMode() === "inngest") {
    await inngest.send({ name, data });
    return;
  }
  const run = async () => {
    try {
      await jobHandlers[name](data);
    } catch (error) {
      console.error(`[jobs] ${name} falló`, error);
    }
  };
  try {
    after(run);
  } catch {
    await run();
  }
}
