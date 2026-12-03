import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const PRIVILEGED_MODULES = [
  {
    group: ["@/server/db/admin", "@/lib/supabase/admin", "@/server/services/*"],
    message:
      "Acceso sin RLS: solo desde src/server/services, src/server/jobs, src/app/api, server actions (src/features/**/*actions.ts) o scripts. En UI usa asUser/withSession.",
  },
];

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
    },
  },
  {
    // Componentes y páginas no pueden tocar la BD sin RLS ni la service role.
    files: ["src/components/**", "src/app/**/*.tsx", "src/features/**/components/**"],
    ignores: ["src/app/(auth)/invite/**"],
    rules: { "no-restricted-imports": ["error", { patterns: PRIVILEGED_MODULES }] },
  },
  globalIgnores([
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    "playwright-report/**",
    "test-results/**",
    "drizzle/meta/**",
  ]),
]);

export default eslintConfig;
