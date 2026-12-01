import postgres from "npm:postgres@4.2.0";
import { generateRequestDetails } from "npm:web-push@4.0.0";
import { handlePushWorker } from "./push-worker.ts";
import { pushDatabase } from "./push-database.ts";
import { supabaseCa } from "./supabase-ca.ts";

const databaseUrl = Deno.env.get("METRO_PUSH_DATABASE_URL");
// Drop unused administrative credentials from this worker's runtime environment.
for (const name of ["SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_SECRET_KEY", "SUPABASE_SECRET_KEYS", "SUPABASE_SERVICE_ROLE_KEYS", "SUPABASE_DB_URL"]) Deno.env.delete(name);
const sql = databaseUrl ? postgres(databaseUrl, { ssl: { ca: supabaseCa, rejectUnauthorized: true }, max: 2, prepare: false, idle_timeout: 10, connect_timeout: 10, fetch_types: false }) : null;
const database = pushDatabase(async (query, values) => {
  if (!sql) throw Error("Database unavailable");
  return await sql.unsafe(query, values as any[]);
});

Deno.serve((request) => handlePushWorker(request,
  database,
  { publicKey: Deno.env.get("VAPID_PUBLIC_KEY") || "", privateKey: Deno.env.get("VAPID_PRIVATE_KEY") || "", subject: Deno.env.get("VAPID_SUBJECT") || "" },
  Deno.env.get("PUSH_WORKER_TOKEN") || "", generateRequestDetails));
