import { config } from "dotenv";

// Scripts CLI: cargan .env.local (y .env como respaldo) igual que Next.js.
config({ path: ".env.local", quiet: true });
config({ quiet: true });

export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Falta la variable de entorno ${name} (ver .env.example)`);
  }
  return value;
}
