import Database from "better-sqlite3";
import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import fs from "node:fs";
import path from "node:path";
import * as schema from "./schema";

export type DB = BetterSQLite3Database<typeof schema>;

export function createDb(file: string): DB {
  if (file !== ":memory:") fs.mkdirSync(path.dirname(file), { recursive: true });
  const sqlite = new Database(file);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  return drizzle(sqlite, { schema });
}

export function runMigrations(db: DB) {
  migrate(db, { migrationsFolder: path.join(process.cwd(), "drizzle") });
}

const globalForDb = globalThis as unknown as { __afDb?: DB };

/** Singleton para o servidor Next (evita múltiplas conexões no hot reload). */
export function getDb(): DB {
  if (!globalForDb.__afDb) {
    globalForDb.__afDb = createDb(process.env.DATABASE_PATH ?? "./data/app.db");
  }
  return globalForDb.__afDb;
}
