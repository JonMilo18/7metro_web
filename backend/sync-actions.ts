import { reconcileCategorySync } from "./category-actions.ts";

// Authorization and writes run together in PostgreSQL, including child rows.
export async function syncRows(supabase: any, userId: number, input: unknown): Promise<string | null> {
  if (!input || typeof input !== "object" || Array.isArray(input)) return "Sinkronizazioaren datuak ez dira baliozkoak";
  let tables: Record<string, any> = input as Record<string, any>;
  const allowed = new Set(["kategoriak", "tarteak", "mikro_motak", "taldeak", "ariketak", "jokalariak",
    "makrozikloak", "progresioak", "partidak", "txapelketak", "mikrozikloak", "plangintzak", "saioak",
    "saio_xehetasuna", "saio_bertaratzea", "partida_jokalariak", "partidu_zigorrak", "partidu_jaurtiketak",
    "saio_plangintzak", "partida_plangintzak", "progresioak_has_ariketak", "kategoriak_has_ariketak"]);
  let count = 0;
  for (const [table, rows] of Object.entries(tables)) {
    if (!allowed.has(table) || !Array.isArray(rows) || rows.some(row => !row || typeof row !== "object" || Array.isArray(row))) {
      return "Sinkronizazioaren datuak ez dira baliozkoak";
    }
    count += rows.length;
  }
  if (count > 500) return "Sinkronizazioak erregistro gehiegi ditu";
  try { tables = await reconcileCategorySync(supabase, tables, userId); }
  catch { return "Ezin izan dira kategoriak sinkronizatu"; }
  const { error } = await supabase.rpc("sync_authorized_rows", { p_user_id: userId, p_tables: tables });
  if (!error) return null;
  if (error.code === "42501") return "Ez duzu erregistro horiek edo taldearen ezarpenak aldatzeko baimenik";
  if (["22023", "22P02", "23502", "23503", "23505", "23514"].includes(error.code)) return "Sinkronizazioaren datuak edo loturak ez dira baliozkoak";
  return "Ezin izan da sinkronizazioa gorde; saiatu berriro";
}
