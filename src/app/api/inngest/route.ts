import { serve } from "inngest/next";

import { inngest } from "@/server/jobs/client";
import { functions } from "@/server/jobs/functions";

// Endpoint que Inngest (cloud o `pnpm inngest:dev`) llama para ejecutar los jobs.
export const { GET, POST, PUT } = serve({ client: inngest, functions });
