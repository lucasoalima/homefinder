import "@/lib/load-env";
import { createDb, runMigrations } from "./client";

const file = process.env.DATABASE_PATH ?? "./data/app.db";
runMigrations(createDb(file));
console.log(JSON.stringify({ level: "info", msg: "migrations applied", file }));
