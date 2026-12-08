import { drizzle as drizzlePg } from "drizzle-orm/postgres-js";
import { migrate as migratePg } from "drizzle-orm/postgres-js/migrator";
import { drizzle as drizzleLite } from "drizzle-orm/pglite";
import { migrate as migrateLite } from "drizzle-orm/pglite/migrator";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { PGlite } from "@electric-sql/pglite";
import * as schema from "./schema";

export type DB = PostgresJsDatabase<typeof schema>;

async function create(): Promise<DB> {
  const url = process.env.DATABASE_URL;
  if (url) {
    const db = drizzlePg(postgres(url, { max: 5 }), { schema });
    await migratePg(db, { migrationsFolder: "./drizzle" });
    return db;
  }
  // Dev/test fallback: embedded Postgres. In-memory when DATABASE_MEMORY=1.
  const client = new PGlite(process.env.DATABASE_MEMORY ? undefined : ".data/pglite");
  const db = drizzleLite(client, { schema });
  await migrateLite(db, { migrationsFolder: "./drizzle" });
  return db as unknown as DB;
}

const g = globalThis as unknown as { __db?: Promise<DB> };

export function getDb(): Promise<DB> {
  return (g.__db ??= create());
}
