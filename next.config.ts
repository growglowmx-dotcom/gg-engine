import type { NextConfig } from "next";

// Cache Components queda desactivado a propósito: casi todo el CRM depende de la
// sesión del usuario (RLS), así que renderizamos dinámico por request.
// Ver CLAUDE.md → "Decisiones de arquitectura".
const nextConfig: NextConfig = {
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  poweredByHeader: false,
};

export default nextConfig;
