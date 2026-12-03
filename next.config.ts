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
  // El indicador de dev tapa los botones del compositor del inbox en móvil.
  devIndicators: false,
  experimental: {
    // Adjuntos del inbox (WhatsApp acepta hasta 16 MB) e importación CSV de contactos.
    serverActions: { bodySizeLimit: "17mb" },
  },
};

export default nextConfig;
