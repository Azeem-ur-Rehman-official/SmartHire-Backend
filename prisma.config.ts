import path from "node:path";
import dotenv from "dotenv";
import { defineConfig } from "prisma/config";

dotenv.config();

function getCliDatabaseUrl(): string {
  const raw = process.env.DIRECT_URL ?? process.env.DATABASE_URL ?? "";
  // Supabase PgBouncer transaction mode (:6543) hangs Prisma CLI DDL/locks; use session mode (:5432) for CLI
  if (raw.includes("pooler.supabase.com:6543")) {
    return raw
      .replace(":6543/", ":5432/")
      .replace(/([?&])pgbouncer=true&?/, "$1")
      .replace(/[?&]$/, "");
  }
  return raw;
}

export default defineConfig({
  schema: path.join("prisma", "schema.prisma"),
  migrations: {
    path: path.join("prisma", "migrations"),
    seed: "tsx prisma/seed.ts",
  },
  datasource: {
    url: getCliDatabaseUrl(),
  },
});
