import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.120.0";

export async function updateMatch(payload: Record<string, unknown>, supabase: SupabaseClient, teamId: number,
  jsonResponse: (status: number, body: unknown) => Response, userId: number): Promise<Response> {
const id = Number(payload.id);
const venue = payload.lekua;
if (venue !== undefined && venue !== "Etxean" && venue !== "Kanpoan") {
  return jsonResponse(400, { error: "Tokia ez da baliozkoa" });
}
const stats = Array.isArray(payload.stats) ? payload.stats : null;
if (!Number.isSafeInteger(id) || id < 1) return jsonResponse(400, { error: "Partida ez da baliozkoa" });
if (!stats || stats.length > 500 || stats.some((item) => !item || typeof item !== "object" || Array.isArray(item))) {
  return jsonResponse(400, { error: "Jokalarien estatistikak ez dira baliozkoak" });
}
const playerIds = stats.map((item) => Number((item as Record<string, unknown>).id_jokalaria));
if (playerIds.some((playerId) => !Number.isSafeInteger(playerId) || playerId < 1) ||
  new Set(playerIds).size !== playerIds.length) {
  return jsonResponse(400, { error: "Jokalariaren identifikatzailea ez da baliozkoa" });
}
if (stats.some((item) => typeof (item as Record<string, unknown>).jokatu !== "boolean")) {
  return jsonResponse(400, { error: "Jokalariaren partaidetza adierazi behar da" });
}
const ownScore = Number(payload.emaitza_geurea), opponentScore = Number(payload.emaitza_aurkaria);
if ([ownScore, opponentScore].some((value) => !Number.isInteger(value) || value < 0 || value > 999)) {
  return jsonResponse(400, { error: "Emaitza ez da baliozkoa" });
}
if (playerIds.length) {
  const { data: teamPlayers, error: playerError } = await supabase.from("jokalariak")
    .select("id_jokalaria").eq("id_taldea", teamId).in("id_jokalaria", playerIds);
  if (playerError) return jsonResponse(500, { error: "Ezin izan dira jokalariak egiaztatu" });
  if ((teamPlayers ?? []).length !== playerIds.length) {
    return jsonResponse(404, { error: "Jokalari bat ez da taldekoa" });
  }
}
const { data: existingMatch, error: existingMatchError } = await supabase.from("partidak")
  .select("id_partida").eq("id_partida", id).eq("id_taldea", teamId).maybeSingle();
if (existingMatchError) return jsonResponse(500, { error: "Ezin izan da partida egiaztatu" });
if (!existingMatch) return jsonResponse(404, { error: "Ez da taldeko partida aurkitu" });

const sanctionTypes = [["horia", "horia"], ["two_min", "2min"], ["gorria", "gorria"], ["urdina", "urdina"]] as const;
const playerRows: Array<{ id_jokalaria: number; golak: number; jaurtiketak: number }> = [];
const unplayedPlayerIds: number[] = [];
const sanctions: Array<{ id_jokalaria: number; mota: string }> = [];
let statsError: string | null = null;
for (const item of stats) {
  const stat = item as Record<string, unknown>;
  const playerId = Number(stat.id_jokalaria);
  const played = stat.jokatu === true;
  const goals = stat.golak == null ? 0 : Number(stat.golak);
  const shots = stat.jaurtiketak == null ? 0 : Number(stat.jaurtiketak);
  if ([goals, shots].some((value) => !Number.isInteger(value) || value < 0 || value > 999)) {
    statsError = "Gol edo jaurtiketa kopurua ez da baliozkoa";
  }
  if (played) playerRows.push({
    id_jokalaria: playerId, golak: goals, jaurtiketak: Math.max(shots, goals),
  });
  else unplayedPlayerIds.push(playerId);
  for (const [field, type] of sanctionTypes) {
    const count = stat[field] == null ? 0 : Number(stat[field]);
    if (!Number.isInteger(count) || count < 0 || count > 100) {
      statsError = "Zigor kopurua 0 eta 100 artean egon behar da";
      continue;
    }
    if (played) {
      for (let index = 0; index < count; index++) sanctions.push({ id_jokalaria: playerId, mota: type });
    }
  }
}
if (statsError) return jsonResponse(400, { error: statsError });

if (sanctions.length > 2000) return jsonResponse(400, { error: "Zigor kopurua handiegia da" });
const { data, error } = await supabase.rpc("save_team_match", {
  p_user: userId, p_team: teamId, p_match: id,
  p_score: { emaitza_geurea: ownScore, emaitza_aurkaria: opponentScore, ...(venue === undefined ? {} : { lekua: venue }) },
  p_players: playerRows, p_unplayed: unplayedPlayerIds, p_sanctions: sanctions,
});
if (error) {
  const status = ({ "42501": 403, "P0002": 404, "22023": 400, "23514": 400 } as Record<string, number>)[error.code] || 500;
  return jsonResponse(status, { error: status === 403 ? "Ez duzu ekintza hori egiteko baimenik" : status === 404 ? "Ez da taldeko partida aurkitu" :
    status === 400 ? "Partidaren datuak ez dira baliozkoak" : "Ezin izan da partida eguneratu" });
}
return jsonResponse(200, data);
}
