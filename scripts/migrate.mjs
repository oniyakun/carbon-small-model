import fs from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { Client } from "pg";

async function readLocalEnv() {
  try {
    const raw = await fs.readFile(path.resolve(".env.local"), "utf8");
    return Object.fromEntries(
      raw
        .split(/\r?\n/)
        .filter((line) => line && !line.startsWith("#") && line.includes("="))
        .map((line) => {
          const index = line.indexOf("=");
          return [line.slice(0, index), line.slice(index + 1)];
        }),
    );
  } catch {
    return {};
  }
}

const localEnv = await readLocalEnv();
const projectUrl =
  process.env.NEXT_PUBLIC_SUPABASE_URL || localEnv.NEXT_PUBLIC_SUPABASE_URL;
const projectRef =
  process.env.SUPABASE_PROJECT_REF ||
  (projectUrl ? new URL(projectUrl).hostname.split(".")[0] : "");

async function getDatabaseUrl() {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  try {
    return (await fs.readFile(path.resolve(".database-url.local"), "utf8")).trim();
  } catch {
    // Fall back to the password file for environments that only store a password.
  }
  if (!projectRef) {
    throw new Error("SUPABASE_PROJECT_REF or NEXT_PUBLIC_SUPABASE_URL is required");
  }
  const password =
    process.env.SUPABASE_DB_PASSWORD ||
    (await fs.readFile(path.resolve(".db-password.local"), "utf8"));
  return `postgresql://postgres:${encodeURIComponent(password.trim())}@db.${projectRef}.supabase.co:5432/postgres`;
}

const migrationsDir = path.resolve("supabase/migrations");
const files = (await fs.readdir(migrationsDir))
  .filter((file) => file.endsWith(".sql"))
  .sort();

const client = new Client({
  connectionString: await getDatabaseUrl(),
  ssl: { rejectUnauthorized: false },
});

await client.connect();
try {
  for (const file of files) {
    const sql = await fs.readFile(path.join(migrationsDir, file), "utf8");
    console.log(`Applying ${file}...`);
    await client.query(sql);
    console.log(`Applied ${file}`);
  }
} finally {
  await client.end();
}
