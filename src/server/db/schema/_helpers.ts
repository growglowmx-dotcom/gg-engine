import { numeric, timestamp, uuid } from "drizzle-orm/pg-core";

/** PK uuid generada en Postgres. */
export const pk = () => uuid("id").primaryKey().defaultRandom();

/** timestamptz (siempre en UTC; se formatea en la TZ de la organización). */
export const tstz = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

export const timestamps = {
  createdAt: tstz("created_at").notNull().defaultNow(),
  updatedAt: tstz("updated_at").notNull().defaultNow(),
};

/** Montos: numeric(14,2). Se leen como number en JS (suficiente para MXN/USD). */
export const money = (name: string) => numeric(name, { precision: 14, scale: 2, mode: "number" });
