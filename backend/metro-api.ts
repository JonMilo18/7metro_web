import { normalizeSessionCriteria, handleSessionRating } from "./session-rating-actions.ts";
import { exerciseEditActions, handleExerciseEdit } from "./exercise-actions.ts";
import { sessionTemplateActions, handleSessionTemplateAction } from "./session-template-actions.ts";
import { syncRows } from "./sync-actions.ts";
import { offlineOperation } from "./offline-actions.ts";
import { accountActions, handleAccountAction } from "./account-actions.ts";
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.120.0";
import { playerStatisticsActions, handlePlayerStatisticsAction } from "./player-statistics-actions.ts";
import { inboxActions, handleInboxAction } from "./inbox-actions.ts";
import { weeklyTrainingActions, handleWeeklyTrainingAction } from "./weekly-training-actions.ts";
import { login, checkAuthRateLimit } from "./login-actions.ts";
import { updateMatch } from "./match-actions.ts";
import { addSessionExerciseReferences } from "./session-references.ts";
import { handleSessionAction } from "./session-actions.ts";
import { pushActions, handlePushAction } from "./push-actions.ts";
import { portalActions, handlePortalAction } from "./portal-actions.ts";
import { updatePlayer } from "./player-actions.ts";
import { searchFriendUsers } from "./friend-search.ts";
import { saveMatchReportNotes } from "./report-actions.ts";

// Use the same event_records format as the desktop application.
function normalizeMatchEvents(value: unknown, playerIds: number[]): Array<Record<string, unknown>> | null {
  if (value === undefined) return null;
  if (!Array.isArray(value) || value.length > 2000) throw new Error("Partidaren ekintzak ez dira baliozkoak");
  const allowed = ["gol", "jaurtiketa", "penalti_gol", "penalti_jaurtiketa", "horia", "2min", "gorria", "urdina"];
  const point = (value: unknown): number[] | null => {
    if (value == null) return null;
    if (!Array.isArray(value) || value.length !== 2 || value.some((n) => typeof n !== "number" || !Number.isFinite(n) || n < 0 || n > 1)) {
      throw new Error("Ekintza baten kokapena ez da baliozkoa");
    }
    return value.slice();
  };
  return value.map((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error("Ekintza bat ez da baliozkoa");
    const event = item as Record<string, unknown>;
    const type = String(event.type || ""), side = String(event.taldea || "");
    const minute = Number(event.minute), playerId = event.player_id == null ? null : Number(event.player_id);
    if (!allowed.includes(type) || !["geurea", "aurkaria"].includes(side) || !Number.isInteger(minute) || minute < 0 || minute > 999) {
      throw new Error("Ekintza baten mota, taldea edo minutua ez da baliozkoa");
    }
    if (playerId !== null && (side === "aurkaria" || !Number.isSafeInteger(playerId) || !playerIds.includes(playerId))) {
      throw new Error("Ekintza bateko jokalaria ez da taldekoa");
    }
    let opponent: { zenbakia: string; izena: string } | null = null;
    if (side === "aurkaria" && event.aurkaria != null) {
      if (typeof event.aurkaria !== "object" || Array.isArray(event.aurkaria)) throw new Error("Aurkariaren jokalaria ez da baliozkoa");
      const raw = event.aurkaria as Record<string, unknown>;
      const number = String(raw.zenbakia ?? "").trim(), name = String(raw.izena ?? "").trim();
      if ((!number && !name) || (number && !/^\d{1,3}$/.test(number)) || name.length > 100) throw new Error("Aurkariaren dortsala edo izena ez da baliozkoa");
      opponent = { zenbakia: number ? String(Number(number)) : "", izena: name };
    }
    if (["horia", "2min", "gorria", "urdina"].includes(type) && !(side === "aurkaria" ? opponent : playerId)) {
      throw new Error("Zigorra jokalari bati esleitu behar zaio");
    }
    const from = point(event.shot_from), to = point(event.shot_to);
    if (Boolean(from) !== Boolean(to) || (from && !["gol", "jaurtiketa", "penalti_gol", "penalti_jaurtiketa"].includes(type))) {
      throw new Error("Jaurtiketaren kokapenak ez dira baliozkoak");
    }
    const label = String(event.player_label || "").slice(0, 220);
    return { type, taldea: side, player_id: playerId, player_label: label, minute,
      aurkaria: opponent, shot_from: from, shot_to: to };
  });
}

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-7metro-session",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Expose-Headers": "Retry-After",
  "Content-Type": "application/json; charset=utf-8",
};

function jsonResponse(status: number, body: unknown): Response {
  const headers: Record<string, string> = { ...corsHeaders };
  if (status === 429) headers["Retry-After"] = String(Math.max(1, Math.min(900,
    Number((body as Record<string, unknown>)?.retry_after) || 900)));
  return new Response(JSON.stringify(body), { status, headers });
}

async function isTeamMember(
  supabase: ReturnType<typeof createClient>,
  teamId: unknown,
  userId: number,
): Promise<boolean> {
  const id = Number(teamId);
  if (!Number.isSafeInteger(id) || id < 1) return false;
  const { data, error } = await supabase.from("team_memberships")
    .select("team_id").eq("team_id", id).eq("user_id", userId).maybeSingle();
  if (error) throw error;
  return Boolean(data);
}

async function allForTeam(
  supabase: ReturnType<typeof createClient>,
  table: string,
  teamId: number,
): Promise<{ data: Record<string, unknown>[]; error: string | null }> {
  const rows: Record<string, unknown>[] = [];
  for (let from = 0; ; from += 500) {
    const { data, error } = await supabase.from(table).select("*")
      .eq("id_taldea", teamId).range(from, from + 499);
    if (error) return { data: [], error: `Ezin izan dira ${table} datuak kargatu` };
    rows.push(...(data ?? []) as Record<string, unknown>[]);
    if (!data || data.length < 500) break;
  }
  return { data: rows, error: null };
}

async function allForIds(
  supabase: ReturnType<typeof createClient>,
  table: string,
  column: string,
  ids: number[],
): Promise<{ data: Record<string, unknown>[]; error: string | null }> {
  const rows: Record<string, unknown>[] = [];
  for (let start = 0; start < ids.length; start += 100) {
    const batch = ids.slice(start, start + 100);
    for (let from = 0; ; from += 500) {
      const { data, error } = await supabase.from(table).select("*")
        .in(column, batch).range(from, from + 499);
      if (error) return { data: [], error: `Ezin izan dira ${table} datuak kargatu` };
      rows.push(...(data ?? []) as Record<string, unknown>[]);
      if (!data || data.length < 500) break;
    }
  }
  return { data: rows, error: null };
}

async function getSessionUserId(
  supabase: ReturnType<typeof createClient>,
  request: Request,
): Promise<number | null> {
  const token = request.headers.get("x-7metro-session");
  if (!token) return null;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  const tokenHash = Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
  const { data, error } = await supabase.from("api_sessions")
    .select("user_id")
    .eq("token_hash", tokenHash)
    .gt("expires_at", Math.floor(Date.now() / 1000))
    .maybeSingle();
  if (error || !data) return null;
  return Number(data.user_id);
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (request.method !== "POST") {
    return jsonResponse(405, { error: "Método no permitido" });
  }

  let payload: Record<string, unknown>;
  try {
    payload = await request.json();
  } catch {
    return jsonResponse(400, { error: "La petición debe contener JSON válido" });
  }

  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return jsonResponse(400, { error: "Datuak ez dira baliozkoak" });

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serverKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ??
    Deno.env.get("SUPABASE_SECRET_KEY");
  if (!supabaseUrl || !serverKey) {
    console.error("Faltan las variables de entorno de Supabase para la función.");
    return jsonResponse(500, { error: "El backend no está configurado" });
  }
  const supabase = createClient(supabaseUrl, serverKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  if (payload.action === "register") {
    const username = typeof payload.p_usuario === "string"
      ? payload.p_usuario.trim().toLowerCase()
      : "";
    const password = typeof payload.p_pasahitza === "string"
      ? payload.p_pasahitza
      : "";
    if (username.length < 3 || username.length > 200 || password.length < 8 || password.length > 1024) {
      return jsonResponse(400, { error: "Erabiltzailea edo pasahitza ez da baliozkoa" });
    }
    const limited = await checkAuthRateLimit(supabase, username, "register", request, jsonResponse);
    if (limited) return limited;
    const { data, error } = await supabase.rpc("registrar_usuario_7metro", {
      p_usuario: username,
      p_pasahitza: password,
    });
    if (error) {
      console.error("Ezin izan da online kontua sortu:", error.message);
      return jsonResponse(500, { error: "Ezin izan da kontua sortu" });
    }
    if (data !== true) {
      return jsonResponse(409, { error: "Erabiltzaile hori badago" });
    }
    return jsonResponse(201, { ok: true });
  }

  if (payload.action === "sync") {
    const token = request.headers.get("x-7metro-session");
    if (!token) {
      return jsonResponse(401, { error: "Se necesita una sesión de 7metro" });
    }
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
    const tokenHash = Array.from(new Uint8Array(digest))
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join("");
    const { data: session, error: sessionError } = await supabase
      .from("api_sessions")
      .select("user_id")
      .eq("token_hash", tokenHash)
      .gt("expires_at", Math.floor(Date.now() / 1000))
      .maybeSingle();
    if (sessionError || !session) {
      return jsonResponse(401, { error: "Sesión caducada; inicia sesión de nuevo" });
    }
    const syncError = await syncRows(
      supabase,
      Number(session.user_id),
      payload.tables as Record<string, unknown>,
    );
    if (syncError) return jsonResponse(400, { ok: false, error: syncError });
    return jsonResponse(200, { ok: true });
  }

  const socialActions = new Set([
    "friends_list", "friends_search", "friend_add", "friend_accept", "friend_reject",
    "my_exercises", "exercise_share", "exercise_share_many", "exercise_remove_many",
    "shared_exercises", "exercise_save", "exercise_unsave",
    "my_trainings", "training_share", "shared_trainings",
  ]);
  const teamActions = new Set([
    "pwa_rate_session", "team_snapshot_page", "teams_list", "team_create", "team_invite", "team_invitations",
    "team_invitation_answer", "team_snapshot", "team_members",
    "team_member_remove", "team_delete", "team_rename",
    "pwa_snapshot", "pwa_logout", "pwa_create_player", "pwa_update_player", "pwa_delete_player",
    "pwa_create_exercise", "pwa_delete_exercise", "pwa_create_category", "pwa_delete_category", "pwa_create_macro",
    "pwa_create_micro", "pwa_create_session", "pwa_create_match",
    "pwa_get_session", "pwa_update_session", "pwa_duplicate_session", "pwa_delete_session",
    "pwa_update_match_notes",
    "pwa_update_match", "pwa_save_attendance", "pwa_delete_match",
    "pwa_update_macro", "pwa_delete_macro", "pwa_update_micro", "pwa_delete_micro",
  ]);
  if (exerciseEditActions.has(String(payload.action)) || sessionTemplateActions.has(String(payload.action)) || accountActions.has(String(payload.action)) || playerStatisticsActions.has(String(payload.action)) || inboxActions.has(String(payload.action)) || weeklyTrainingActions.has(String(payload.action)) || pushActions.has(String(payload.action)) || portalActions.has(String(payload.action)) || socialActions.has(String(payload.action)) || teamActions.has(String(payload.action))) {
    const userId = await getSessionUserId(supabase, request);
    if (!userId) return jsonResponse(401, { error: "Saioa iraungi da; hasi berriro" });

    if (exerciseEditActions.has(String(payload.action))) return await handleExerciseEdit(payload, supabase, userId, jsonResponse);
    if (sessionTemplateActions.has(String(payload.action)) || (payload.action === "pwa_create_session" && payload.template_id !== undefined)) {
      return await handleSessionTemplateAction(payload, supabase, userId, jsonResponse);
    }
    if (accountActions.has(String(payload.action))) return await handleAccountAction(payload, supabase, userId, request.headers.get("x-7metro-session") || "", jsonResponse);

    if (playerStatisticsActions.has(String(payload.action))) return await handlePlayerStatisticsAction(payload, supabase, userId, jsonResponse);

    if (inboxActions.has(String(payload.action))) return await handleInboxAction(payload, supabase, userId, jsonResponse);

    if (weeklyTrainingActions.has(String(payload.action))) return await handleWeeklyTrainingAction(payload, supabase, userId, jsonResponse);

    if (pushActions.has(String(payload.action))) return await handlePushAction(payload, supabase, userId,
      request.headers.get("x-7metro-session") || "", Deno.env.get("VAPID_PUBLIC_KEY") || "",
      Boolean(Deno.env.get("VAPID_PUBLIC_KEY") && Deno.env.get("VAPID_PRIVATE_KEY")), jsonResponse);

    if (portalActions.has(String(payload.action))) return await handlePortalAction(payload, supabase, userId, jsonResponse);

    if (payload.action === "pwa_logout") {
      const token = request.headers.get("x-7metro-session");
      if (token) {
        const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
        const tokenHash = Array.from(new Uint8Array(digest))
          .map((byte) => byte.toString(16).padStart(2, "0"))
          .join("");
        const { error } = await supabase.from("api_sessions").delete().eq("token_hash", tokenHash);
        if (error) return jsonResponse(500, { error: "Ezin izan da saioa itxi" });
      }
      return jsonResponse(200, { ok: true });
    }

    if (payload.action === "pwa_rate_session") return await handleSessionRating(payload, supabase, userId, jsonResponse);

    if (payload.action === "team_snapshot_page") {
      const teamId = Number(payload.team_id);
      if (!Number.isSafeInteger(teamId) || teamId < 1 || typeof payload.table !== "string") {
        return jsonResponse(400, { error: "Taldea ez da baliozkoa" });
      }
      const { data, error } = await supabase.rpc("team_snapshot_page", {
        p_user: userId, p_team: teamId, p_table: payload.table, p_after: payload.after || null,
      });
      if (error) return jsonResponse(error.code === "42501" ? 403 : error.code === "54000" ? 413 : 400,
        { error: "Ezin izan dira taldeko datuak kargatu" });
      return jsonResponse(200, data);
    }

    if (payload.action === "teams_list") {
      const { data: memberships, error } = await supabase.from("team_memberships")
        .select("team_id,role,taldeak(id_taldea,izena,id_erabiltzailea)")
        .eq("user_id", userId);
      if (error) return jsonResponse(500, { error: "Ezin izan dira taldeak kargatu" });
      return jsonResponse(200, { ok: true, teams: memberships ?? [] });
    }

    if (payload.action === "team_snapshot" || payload.action === "pwa_snapshot") {
      const teamId = Number(payload.team_id);
      if (!Number.isSafeInteger(teamId) || teamId < 1) {
        return jsonResponse(400, { error: "Taldea ez da baliozkoa" });
      }
      const { data: membership, error: membershipError } = await supabase.from("team_memberships")
        .select("team_id").eq("team_id", teamId).eq("user_id", userId).maybeSingle();
      if (membershipError) return jsonResponse(500, { error: "Ezin izan da taldeko baimena egiaztatu" });
      if (!membership) return jsonResponse(403, { error: "Ez zara talde horretako kidea" });

      const tables: Record<string, Record<string, unknown>[]> = {};
      for (const table of [
        "taldeak", "plangintzak", "ariketak", "jokalariak", "makrozikloak",
        "mikrozikloak", "saioak", "progresioak", "partidak", "txapelketak",
      ]) {
        const result = table === "taldeak"
          ? await supabase.from(table).select("*").eq("id_taldea", teamId)
          : table === "ariketak"
          ? await supabase.from(table).select("*").eq("id_erabiltzailea", userId)
          : await allForTeam(supabase, table, teamId);
        if (result.error) return jsonResponse(500, { error: `Ezin izan dira ${table} datuak kargatu` });
        tables[table] = (result.data ?? []) as Record<string, unknown>[];
      }
      const idList = (table: string, column: string) => [...new Set((tables[table] ?? [])
        .map((row) => Number(row[column])).filter((id) => Number.isSafeInteger(id) && id > 0))];
      const children: Array<[string, string, number[]]> = [
        ["saio_xehetasuna", "id_saio", idList("saioak", "id_saio")],
        ["saio_bertaratzea", "id_saio", idList("saioak", "id_saio")],
        ["partida_jokalariak", "id_partida", idList("partidak", "id_partida")],
        ["partidu_zigorrak", "id_partida", idList("partidak", "id_partida")],
        ["partidu_jaurtiketak", "id_partida", idList("partidak", "id_partida")],
        ["saio_plangintzak", "id_saio", idList("saioak", "id_saio")],
        ["partida_plangintzak", "id_partida", idList("partidak", "id_partida")],
        ["progresioak_has_ariketak", "progresioak_id_progresio", idList("progresioak", "id_progresio")],
        ["kategoriak_has_ariketak", "ariketak_id_ariketa", idList("ariketak", "id_ariketa")],
      ];
      for (const [table, column, ids] of children) {
        const result = await allForIds(supabase, table, column, ids);
        if (result.error) return jsonResponse(500, { error: result.error });
        tables[table] = result.data;
      }
      const referenceError = await addSessionExerciseReferences(tables,
        ids => allForIds(supabase, "ariketak", "id_ariketa", ids));
      if (referenceError) return jsonResponse(500, { error: referenceError });
      const childParents: Record<string, Array<[string, string]>> = {
        saio_xehetasuna: [["id_saio", "saioak"]],
        saio_bertaratzea: [["id_saio", "saioak"], ["id_jokalaria", "jokalariak"]],
        partida_jokalariak: [["id_partida", "partidak"], ["id_jokalaria", "jokalariak"]],
        partidu_zigorrak: [["id_partida", "partidak"], ["id_jokalaria", "jokalariak"]],
        partidu_jaurtiketak: [["id_partida", "partidak"], ["id_jokalaria", "jokalariak"]],
        saio_plangintzak: [["id_saio", "saioak"], ["id_plangintza", "plangintzak"]],
        partida_plangintzak: [["id_partida", "partidak"], ["id_plangintza", "plangintzak"]],
        progresioak_has_ariketak: [["progresioak_id_progresio", "progresioak"], ["ariketak_id_ariketa", "ariketak"]],
        kategoriak_has_ariketak: [["ariketak_id_ariketa", "ariketak"]],
      };
      for (const [table, references] of Object.entries(childParents)) {
        const allowed = new Map(references.map(([column, parent]) => [
          column,
          new Set((tables[parent] ?? []).map((row) => Number(row[
            parent === "saioak" ? "id_saio" : parent === "partidak" ? "id_partida" :
            parent === "plangintzak" ? "id_plangintza" : parent === "ariketak" ? "id_ariketa" :
            parent === "jokalariak" ? "id_jokalaria" : "id_progresio"
          ]))),
        ]));
        tables[table] = (tables[table] ?? []).filter((row) => references.every(([column]) =>
          row[column] === null || row[column] === undefined || allowed.get(column)?.has(Number(row[column]))
        ));
      }
      const ownExerciseIds = new Set(idList("ariketak", "id_ariketa"));
      const referenceCategories = await allForIds(supabase, "kategoriak_has_ariketak", "ariketak_id_ariketa", idList("saio_reference_ariketak", "id_ariketa").filter(id => !ownExerciseIds.has(id)));
      if (referenceCategories.error) return jsonResponse(500, { error: referenceCategories.error });
      tables.kategoriak_has_ariketak.push(...referenceCategories.data);
      for (const table of ["tarteak", "mikro_motak"]) {
        const { data, error } = await supabase.from(table).select(table === "kategoriak" ? "id_kategoria,izena" : "*");
        if (error) return jsonResponse(500, { error: `Ezin izan dira ${table} aukerak kargatu` });
        tables[table] = (data ?? []) as Record<string, unknown>[];
      }
      const categoryCatalog = await supabase.rpc("user_category_catalog", { p_user_id: userId });
      if (categoryCatalog.error) return jsonResponse(500, { error: "Ezin izan dira zure kategoriak kargatu" });
      tables.kategoriak = categoryCatalog.data || [];
      return jsonResponse(200, { ok: true, team_id: teamId, tables });
    }

    const pwaActions = new Set([
      "pwa_create_player", "pwa_update_player", "pwa_delete_player", "pwa_create_exercise",
      "pwa_delete_exercise", "pwa_create_category", "pwa_delete_category", "pwa_create_macro", "pwa_create_micro",
      "pwa_create_session", "pwa_create_match", "pwa_save_attendance",
      "pwa_get_session", "pwa_update_session", "pwa_duplicate_session", "pwa_delete_session",
      "pwa_update_match_notes",
      "pwa_update_match", "pwa_delete_match",
      "pwa_update_macro", "pwa_delete_macro", "pwa_update_micro", "pwa_delete_micro",
    ]);
    if (pwaActions.has(String(payload.action))) {
      const teamId = Number(payload.team_id);
      if (!Number.isSafeInteger(teamId) || teamId < 1) {
        return jsonResponse(400, { error: "Taldea ez da baliozkoa" });
      }
      if (!await isTeamMember(supabase, teamId, userId)) {
        return jsonResponse(403, { error: "Ez zara talde horretako kidea" });
      }

      if (["pwa_create_session", "pwa_update_session", "pwa_duplicate_session", "pwa_create_match"].includes(String(payload.action)) && payload.operation_id !== undefined) {
        const previous = await offlineOperation(payload, supabase, teamId, userId, jsonResponse);
        if (previous) return previous;
      }

      if (["pwa_get_session", "pwa_update_session", "pwa_duplicate_session", "pwa_delete_session"].includes(String(payload.action))) {
        return await handleSessionAction(payload, supabase, teamId, userId, jsonResponse);
      }

      if (payload.action === "pwa_update_match_notes") {
        return await saveMatchReportNotes(payload, supabase, teamId, jsonResponse);
      }

      if (payload.action === "pwa_update_player") {
        return await updatePlayer(payload, supabase, teamId, jsonResponse);
      }

      if (payload.action === "pwa_create_player") {
        const name = typeof payload.izena === "string" ? payload.izena.trim() : "";
        if (!name || name.length > 100) return jsonResponse(400, { error: "Jokalariaren izena beharrezkoa da" });
        const row = {
          izena: name,
          abizena: typeof payload.abizena === "string" ? payload.abizena.trim() : null,
          dortsala: payload.dortsala == null ? null : Number(payload.dortsala),
          posizioa: payload.posizioa || null,
          egoera: payload.egoera || "Erabilgarri",
          jaiotze_data: payload.jaiotze_data || null,
          altuera_cm: payload.altuera_cm == null ? null : Number(payload.altuera_cm),
          pisua_kg: payload.pisua_kg == null ? null : Number(payload.pisua_kg),
          eskua: payload.eskua || null,
          telefonoa: payload.telefonoa || null,
          emaila: payload.emaila || null,
          oharrak: payload.oharrak || null,
          id_erabiltzailea: userId,
          id_taldea: teamId,
        };
        if ((row.dortsala !== null && !Number.isInteger(row.dortsala))
            || (row.altuera_cm !== null && !Number.isFinite(row.altuera_cm))
            || (row.pisua_kg !== null && !Number.isFinite(row.pisua_kg))) {
          return jsonResponse(400, { error: "Jokalariaren zenbakizko datuak ez dira baliozkoak" });
        }
        const { data, error } = await supabase.from("jokalariak").insert(row)
          .select("id_jokalaria").single();
        if (error || !data) return jsonResponse(500, { error: "Ezin izan da jokalaria gorde" });
        return jsonResponse(201, { ok: true, id: data.id_jokalaria });
      }

      if (payload.action === "pwa_delete_player") {
        const id = Number(payload.id);
        if (!Number.isSafeInteger(id) || id < 1) return jsonResponse(400, { error: "Jokalaria ez da baliozkoa" });
        const { data, error } = await supabase.from("jokalariak").delete()
          .eq("id_jokalaria", id).eq("id_taldea", teamId).select("id_jokalaria").maybeSingle();
        if (error) return jsonResponse(500, { error: "Ezin izan da jokalaria ezabatu" });
        if (!data) return jsonResponse(404, { error: "Ez da taldeko jokalaria aurkitu" });
        return jsonResponse(200, { ok: true });
      }

      if (payload.action === "pwa_create_exercise") {
        const name = typeof payload.izena === "string" ? payload.izena.trim() : "";
        if (!name || name.length > 140) return jsonResponse(400, { error: "Ariketaren izena beharrezkoa da" });
        const count = payload.jokalari_kopurua == null ? null : Number(payload.jokalari_kopurua);
        if (count !== null && (!Number.isInteger(count) || count < 1 || count > 100)) {
          return jsonResponse(400, { error: "Jokalari kopurua ez da baliozkoa" });
        }
        const categoryNames = Array.isArray(payload.kategoriak) ? payload.kategoriak : (payload.kategoria ? [payload.kategoria] : []);
        if (categoryNames.length > 100 || categoryNames.some((name: unknown) => typeof name !== "string" || !name.trim() || name.length > 80)) {
          return jsonResponse(400, { error: "Kategoriak ez dira baliozkoak" });
        }
        const boardData = typeof payload.arbela_datuak === "string" ? payload.arbela_datuak : "";
        if (boardData.length > 200_000) return jsonResponse(400, { error: "Arbelaren datuak handiegiak dira" });
        if (boardData) {
          try {
            const parsed = JSON.parse(boardData);
            if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
              return jsonResponse(400, { error: "Arbelaren datuak ez dira baliozkoak" });
            }
          } catch {
            return jsonResponse(400, { error: "Arbelaren datuak ez dira baliozko JSONa" });
          }
        }
        const { data, error } = await supabase.rpc("create_categorized_exercise", {
          p_user_id: userId, p_team_id: teamId, p_names: categoryNames,
          p_data: { izena: name, deskribapena: payload.deskribapena || null,
            jokalari_kopurua: count, arbela_datuak: boardData || null, bideo_url: payload.bideo_url || null },
        });
        if (error || !data) return jsonResponse(400, { error: "Ezin izan da ariketa gorde. Egiaztatu kategoriak eta saiatu berriro." });
        return jsonResponse(201, { ok: true, id: data.id_ariketa });
      }

      if (payload.action === "pwa_create_category") {
        const name = typeof payload.izena === "string" ? payload.izena.trim() : "";
        if (!name || name.length > 80) return jsonResponse(400, { error: "Kategoriaren izena beharrezkoa da (gehienez 80 karaktere)" });
        const { data, error } = await supabase.rpc("resolve_user_category_names", { p_user_id: userId, p_names: [name], p_register: true });
        if (error || !data?.[0]) return jsonResponse(500, { error: "Ezin izan da kategoria sortu" });
        return jsonResponse(201, { ok: true, category: data[0] });
      }

      if (payload.action === "pwa_delete_category") {
        const name = typeof payload.izena === "string" ? payload.izena.trim() : "";
        if (!name || name.length > 80) return jsonResponse(400, { error: "Kategoriaren izena ez da baliozkoa" });
        const { data, error } = await supabase.rpc("detach_user_category", { p_user_id: userId, p_team_id: teamId, p_name: name });
        if (error) return jsonResponse(500, { error: "Ezin izan da kategoria zure ariketetatik kendu" });
        return jsonResponse(200, { ok: true, ...data });
      }

      if (payload.action === "pwa_delete_exercise") {
        const id = Number(payload.id);
        if (!Number.isSafeInteger(id) || id < 1) return jsonResponse(400, { error: "Ariketa ez da baliozkoa" });
        const { data, error } = await supabase.from("ariketak").delete()
          .eq("id_ariketa", id).eq("id_erabiltzailea", userId).select("id_ariketa").maybeSingle();
        if (error) return jsonResponse(500, { error: "Ezin izan da ariketa ezabatu; baliteke entrenamendu edo txantiloi batean erabiltzea" });
        if (!data) return jsonResponse(404, { error: "Ez da zure ariketa aurkitu" });
        return jsonResponse(200, { ok: true });
      }

      if (payload.action === "pwa_create_macro") {
        const name = typeof payload.izena === "string" ? payload.izena.trim() : "";
        if (!name || name.length > 120) return jsonResponse(400, { error: "Makrozikloaren izena beharrezkoa da" });
        const { data, error } = await supabase.from("makrozikloak").insert({
          izena: name, hasiera_data: payload.hasiera_data || null,
          amaiera_data: payload.amaiera_data || null, id_erabiltzailea: userId,
          id_taldea: teamId,
        }).select("id_makro").single();
        if (error || !data) return jsonResponse(500, { error: "Ezin izan da makrozikloa gorde" });
        return jsonResponse(201, { ok: true, id: data.id_makro });
      }

      if (payload.action === "pwa_create_micro") {
        const start = typeof payload.hasiera_data === "string" ? payload.hasiera_data : "";
        const end = typeof payload.amaiera_data === "string" ? payload.amaiera_data : "";
        if (!start || !end) return jsonResponse(400, { error: "Hasiera- eta amaiera-datak beharrezkoak dira" });
        const macroId = payload.id_makro == null ? null : Number(payload.id_makro);
        if (macroId !== null) {
          const { data: macro, error: macroError } = await supabase.from("makrozikloak")
            .select("id_makro").eq("id_makro", macroId).eq("id_taldea", teamId).maybeSingle();
          if (macroError) return jsonResponse(500, { error: "Ezin izan da makrozikloa egiaztatu" });
          if (!macro) return jsonResponse(404, { error: "Ez da taldeko makrozikloa aurkitu" });
        }
        const { data, error } = await supabase.from("mikrozikloak").insert({
          id_makro: macroId, aste_zenbakia: payload.aste_zenbakia == null ? null : Number(payload.aste_zenbakia),
          hasiera_data: start, amaiera_data: end, mota: payload.mota || "Karga",
          helburu_nagusia: payload.helburu_nagusia || null, id_erabiltzailea: userId,
          id_taldea: teamId,
        }).select("id_mikroziklo").single();
        if (error || !data) return jsonResponse(500, { error: "Ezin izan da mikrozikloa gorde" });
        return jsonResponse(201, { ok: true, id: data.id_mikroziklo });
      }

      if (payload.action === "pwa_update_macro") {
        const id = Number(payload.id);
        const name = typeof payload.izena === "string" ? payload.izena.trim() : "";
        if (!Number.isSafeInteger(id) || id < 1) return jsonResponse(400, { error: "Makrozikloa ez da baliozkoa" });
        if (!name || name.length > 120) return jsonResponse(400, { error: "Makrozikloaren izena beharrezkoa da" });
        const { data, error } = await supabase.from("makrozikloak").update({
          izena: name, hasiera_data: payload.hasiera_data || null, amaiera_data: payload.amaiera_data || null,
        }).eq("id_makro", id).eq("id_taldea", teamId).select("id_makro").maybeSingle();
        if (error) return jsonResponse(500, { error: "Ezin izan da makrozikloa eguneratu" });
        if (!data) return jsonResponse(404, { error: "Ez da taldeko makrozikloa aurkitu" });
        return jsonResponse(200, { ok: true });
      }

      if (payload.action === "pwa_delete_macro") {
        const id = Number(payload.id);
        if (!Number.isSafeInteger(id) || id < 1) return jsonResponse(400, { error: "Makrozikloa ez da baliozkoa" });
        const { data, error } = await supabase.from("makrozikloak").delete()
          .eq("id_makro", id).eq("id_taldea", teamId).select("id_makro").maybeSingle();
        if (error) return jsonResponse(500, { error: "Ezin izan da makrozikloa ezabatu" });
        if (!data) return jsonResponse(404, { error: "Ez da taldeko makrozikloa aurkitu" });
        return jsonResponse(200, { ok: true });
      }

      if (payload.action === "pwa_update_micro") {
        const id = Number(payload.id);
        const start = typeof payload.hasiera_data === "string" ? payload.hasiera_data : "";
        const end = typeof payload.amaiera_data === "string" ? payload.amaiera_data : "";
        if (!Number.isSafeInteger(id) || id < 1) return jsonResponse(400, { error: "Mikrozikloa ez da baliozkoa" });
        if (!start || !end) return jsonResponse(400, { error: "Hasiera- eta amaiera-datak beharrezkoak dira" });
        const macroId = payload.id_makro == null || payload.id_makro === "" ? null : Number(payload.id_makro);
        if (macroId !== null) {
          const { data: macro, error: macroError } = await supabase.from("makrozikloak")
            .select("id_makro").eq("id_makro", macroId).eq("id_taldea", teamId).maybeSingle();
          if (macroError) return jsonResponse(500, { error: "Ezin izan da makrozikloa egiaztatu" });
          if (!macro) return jsonResponse(404, { error: "Ez da taldeko makrozikloa aurkitu" });
        }
        const { data, error } = await supabase.from("mikrozikloak").update({
          id_makro: macroId, aste_zenbakia: payload.aste_zenbakia == null || payload.aste_zenbakia === ""
            ? null : Number(payload.aste_zenbakia),
          hasiera_data: start, amaiera_data: end, mota: payload.mota || "Karga",
          helburu_nagusia: payload.helburu_nagusia || null,
        }).eq("id_mikroziklo", id).eq("id_taldea", teamId).select("id_mikroziklo").maybeSingle();
        if (error) return jsonResponse(500, { error: "Ezin izan da mikrozikloa eguneratu" });
        if (!data) return jsonResponse(404, { error: "Ez da taldeko mikrozikloa aurkitu" });
        return jsonResponse(200, { ok: true });
      }

      if (payload.action === "pwa_delete_micro") {
        const id = Number(payload.id);
        if (!Number.isSafeInteger(id) || id < 1) return jsonResponse(400, { error: "Mikrozikloa ez da baliozkoa" });
        const { data, error } = await supabase.from("mikrozikloak").delete()
          .eq("id_mikroziklo", id).eq("id_taldea", teamId).select("id_mikroziklo").maybeSingle();
        if (error) return jsonResponse(500, { error: "Ezin izan da mikrozikloa ezabatu" });
        if (!data) return jsonResponse(404, { error: "Ez da taldeko mikrozikloa aurkitu" });
        return jsonResponse(200, { ok: true });
      }

      if (payload.action === "pwa_create_session") {
        let criteria;
        try { criteria = normalizeSessionCriteria(payload.balorazio_irizpideak); }
        catch { return jsonResponse(400, { error: "Balorazio-irizpideak ez dira baliozkoak" }); }
        const duration = payload.iraupena_minutuak;
        if (duration != null && (!Number.isInteger(duration) || Number(duration) < 0 || Number(duration) > 999)) {
          return jsonResponse(400, { error: "Entrenamenduaren iraupena ez da baliozkoa" });
        }
        const date = typeof payload.data_ordua === "string" ? payload.data_ordua : "";
        const rawExercises: unknown[] = Array.isArray(payload.exercises)
          ? payload.exercises
          : (Array.isArray(payload.exercise_ids) ? payload.exercise_ids : []);
        const seen = new Set<number>();
        const exercises: { id_ariketa: number | null; iraupena_minutuak: number; taldea: string | null; aldaerak: string | null; paraleloa: number }[] = [];
        let invalidExercise = false;
        for (const entry of rawExercises) {
          const item = entry && typeof entry === "object" ? entry as Record<string, unknown> : null;
          if (item?.is_separator === true) {
            const group = typeof item.taldea === "string" ? item.taldea.trim() : "";
            if (!group || group.length > 60) { invalidExercise = true; continue; }
            exercises.push({ id_ariketa: null, iraupena_minutuak: 0, taldea: group, aldaerak: null, paraleloa: 0 });
            continue;
          }
          const id = Number(item ? item.id_ariketa : entry);
          if (!Number.isSafeInteger(id) || id < 1 || seen.has(id)) { invalidExercise = true; continue; }
          const minutesRaw = item ? Number(item.iraupena_minutuak) : NaN;
          const minutes = Number.isFinite(minutesRaw) && minutesRaw >= 0
            ? Math.min(999, Math.round(minutesRaw)) : 15;
          const groupRaw = item?.taldea;
          const group = typeof groupRaw === "string" ? groupRaw.trim() : "";
          const notesRaw = item?.aldaerak;
          const notes = typeof notesRaw === "string" ? notesRaw.trim() : "";
          if (item?.paraleloa != null && ![0, 1, false, true].includes(item.paraleloa as number | boolean)) { invalidExercise = true; continue; }
          if (group.length > 60 || notes.length > 3000) { invalidExercise = true; continue; }
          seen.add(id);
          exercises.push({ id_ariketa: id, iraupena_minutuak: minutes, taldea: group || null, aldaerak: notes || null, paraleloa: item?.paraleloa ? 1 : 0 });
        }
        if (!date || invalidExercise || rawExercises.length !== exercises.length) {
          return jsonResponse(400, { error: "Entrenamenduaren data edo ariketa-zerrenda ez da baliozkoa" });
        }
        const exerciseIds = exercises.flatMap((entry) => entry.id_ariketa === null ? [] : [entry.id_ariketa]);
        const microId = payload.id_mikroziklo == null ? null : Number(payload.id_mikroziklo);
        if (microId !== null) {
          const { data: micro, error: microError } = await supabase.from("mikrozikloak")
            .select("id_mikroziklo").eq("id_mikroziklo", microId).eq("id_taldea", teamId).maybeSingle();
          if (microError) return jsonResponse(500, { error: "Ezin izan da mikrozikloa egiaztatu" });
          if (!micro) return jsonResponse(404, { error: "Ez da taldeko mikrozikloa aurkitu" });
        }
        if (exerciseIds.length) {
          const { data: ownedExercises, error: exerciseError } = await supabase.from("ariketak")
            .select("id_ariketa").eq("id_erabiltzailea", userId).in("id_ariketa", exerciseIds);
          if (exerciseError) return jsonResponse(500, { error: "Ezin izan dira ariketak egiaztatu" });
          if ((ownedExercises ?? []).length !== exerciseIds.length) {
            return jsonResponse(404, { error: "Ariketa bat ez da aurkitu zure liburutegian" });
          }
        }
        if (payload.operation_id !== undefined) {
          return await offlineOperation(payload, supabase, teamId, userId, jsonResponse, {
            session: { id_mikroziklo: microId, data_ordua: date, lekua: payload.lekua || "Kiroldegia",
              rpe_aurreikusia: Number(payload.rpe_aurreikusia) || 5, helburu_taktikoa: payload.helburu_taktikoa || null,
              iraupena_minutuak: duration ?? null, ...(criteria === undefined ? {} : { balorazio_irizpideak: criteria }) },
            details: exercises,
          }) as Response;
        }
        const { data: session, error: sessionError } = await supabase.from("saioak").insert({
          id_mikroziklo: microId, data_ordua: date, lekua: payload.lekua || "Kiroldegia",
          iraupena_minutuak: duration ?? null,
          ...(criteria === undefined ? {} : { balorazio_irizpideak: criteria }),
          rpe_aurreikusia: Number(payload.rpe_aurreikusia) || 5,
          helburu_taktikoa: payload.helburu_taktikoa || null,
          id_erabiltzailea: userId, id_taldea: teamId,
        }).select("id_saio").single();
        if (sessionError || !session) return jsonResponse(500, { error: "Ezin izan da entrenamendua gorde" });
        if (exercises.length) {
          const details = exercises.map((entry, index) => ({
            id_saio: session.id_saio, id_ariketa: entry.id_ariketa,
            ordena: index + 1, iraupena_minutuak: entry.iraupena_minutuak,
            taldea: entry.taldea, aldaerak: entry.aldaerak, paraleloa: entry.paraleloa,
          }));
          const { error } = await supabase.from("saio_xehetasuna").insert(details);
          if (error) {
            await supabase.from("saioak").delete().eq("id_saio", session.id_saio).eq("id_taldea", teamId);
            return jsonResponse(500, { error: "Entrenamendua sortu da, baina ariketak ezin izan dira lotu" });
          }
        }
        return jsonResponse(201, { ok: true, id: session.id_saio });
      }

      if (payload.action === "pwa_create_match") {
        const date = typeof payload.data_ordua === "string" ? payload.data_ordua : "";
        const opponent = typeof payload.aurkaria === "string" ? payload.aurkaria.trim() : "";
        const stats = Array.isArray(payload.stats) ? payload.stats : [];
        if (!date || !opponent || opponent.length > 120) {
          return jsonResponse(400, { error: "Data eta aurkaria beharrezkoak dira" });
        }
        if (stats.some((item) => !item || typeof item !== "object")) {
          return jsonResponse(400, { error: "Jokalarien estatistikak ez dira baliozkoak" });
        }
        const playerIds = [...new Set(stats.map((item) => Number((item as Record<string, unknown>).id_jokalaria)))];
        if (playerIds.some((id) => !Number.isSafeInteger(id) || id < 1)) {
          return jsonResponse(400, { error: "Jokalariaren identifikatzailea ez da baliozkoa" });
        }
        if (playerIds.length) {
          const { data: teamPlayers, error: playerError } = await supabase.from("jokalariak")
            .select("id_jokalaria").eq("id_taldea", teamId).in("id_jokalaria", playerIds);
          if (playerError) return jsonResponse(500, { error: "Ezin izan dira jokalariak egiaztatu" });
          if ((teamPlayers ?? []).length !== playerIds.length) {
            return jsonResponse(404, { error: "Jokalari bat ez da taldekoa" });
          }
        }
        const sanctionTypes = [["horia", "horia"], ["two_min", "2min"], ["gorria", "gorria"], ["urdina", "urdina"]] as const;
        const sanctions: Array<{ id_jokalaria: number; mota: string }> = [];
        let statsError: string | null = null;
        const playerRows = stats.map((item) => {
          const stat = item as Record<string, unknown>;
          const goals = stat.golak == null ? 0 : Number(stat.golak);
          const shots = stat.jaurtiketak == null ? 0 : Number(stat.jaurtiketak);
          const row = {
            id_jokalaria: Number(stat.id_jokalaria),
            golak: goals,
            jaurtiketak: Math.max(shots, goals),
          };
          if ([goals, shots].some((value) => !Number.isInteger(value) || value < 0 || value > 999)) {
            statsError = "Gol edo jaurtiketa kopurua ez da baliozkoa";
          }
          for (const [field, type] of sanctionTypes) {
            const count = stat[field] == null ? 0 : Number(stat[field]);
            if (!Number.isInteger(count) || count < 0 || count > 100) {
              statsError = "Zigor kopurua 0 eta 100 artean egon behar da";
              continue;
            }
            for (let i = 0; i < count; i++) sanctions.push({ id_jokalaria: row.id_jokalaria, mota: type });
          }
          return row;
        });
        if (statsError) return jsonResponse(400, { error: statsError });
        const score = (value: unknown) => value == null ? 0 : Number(value);
        const ownScore = score(payload.emaitza_geurea), opponentScore = score(payload.emaitza_aurkaria);
        if ([ownScore, opponentScore].some((value) => !Number.isInteger(value) || value < 0 || value > 999)) {
          return jsonResponse(400, { error: "Emaitza ez da baliozkoa" });
        }
        const rawShots = Array.isArray(payload.shots) ? payload.shots : [];
        if (rawShots.length > 500) return jsonResponse(400, { error: "Jaurtiketa kopurua handiegia da" });
        let shotsError: string | null = null;
        const shotRows = rawShots.map((item) => {
          const shot = item && typeof item === "object" ? item as Record<string, unknown> : {};
          if (!item || typeof item !== "object" || Array.isArray(item)) shotsError = "Jaurtiketa baten datuak ez dira baliozkoak";
          const playerId = shot.id_jokalaria == null ? null : Number(shot.id_jokalaria);
          const row = {
            id_jokalaria: playerId,
            minutua: Number(shot.minutua),
            mota: String(shot.mota || ""),
            taldea: String(shot.taldea || ""),
            jatorri_x: Number(shot.jatorri_x), jatorri_y: Number(shot.jatorri_y),
            helburu_x: Number(shot.helburu_x), helburu_y: Number(shot.helburu_y),
          };
          if (playerId !== null && (!Number.isSafeInteger(playerId) || !playerIds.includes(playerId))) {
            shotsError = "Jaurtiketa bateko jokalaria ez da taldekoa";
          }
          if (!Number.isInteger(row.minutua) || row.minutua < 0 || row.minutua > 999 ||
            !["gol", "jaurtiketa", "penalti_gol", "penalti_jaurtiketa"].includes(row.mota) || !["geurea", "aurkaria"].includes(row.taldea) ||
            [row.jatorri_x, row.jatorri_y, row.helburu_x, row.helburu_y].some((value) => !Number.isFinite(value) || value < 0 || value > 1)) {
            shotsError = "Jaurtiketa baten datuak ez dira baliozkoak";
          }
          if (row.taldea === "aurkaria" && playerId !== null) shotsError = "Aurkariaren jaurtiketek ez dute gure jokalaria izan behar";
          return row;
        });
        if (shotsError) return jsonResponse(400, { error: shotsError });
        let eventRecords: Array<Record<string, unknown>> | null;
        try { eventRecords = normalizeMatchEvents(payload.event_records, playerIds); }
        catch (error) { return jsonResponse(400, { error: error instanceof Error ? error.message : "Partidaren ekintzak ez dira baliozkoak" }); }
        if (payload.operation_id !== undefined) {
          return await offlineOperation(payload, supabase, teamId, userId, jsonResponse, {
            match: { data_ordua: date, aurkaria: opponent, lekua: payload.lekua || "Etxean",
              emaitza_geurea: ownScore, emaitza_aurkaria: opponentScore,
              estatistika_aurreratuak: eventRecords ? JSON.stringify({ event_records: eventRecords, events: [], saved_at: new Date().toISOString() }) : null },
            players: playerRows, sanctions, shots: shotRows, events_saved: eventRecords !== null,
          }) as Response;
        }
        const { data: match, error: matchError } = await supabase.from("partidak").insert({
          data_ordua: date, aurkaria: opponent, lekua: payload.lekua || "Etxean",
          emaitza_geurea: ownScore, emaitza_aurkaria: opponentScore,
          xehetasun_maila: 1, id_erabiltzailea: userId, id_taldea: teamId,
          ...(eventRecords ? { estatistika_aurreratuak: JSON.stringify({ event_records: eventRecords, events: [], saved_at: new Date().toISOString() }) } : {}),
        }).select("id_partida").single();
        if (matchError || !match) return jsonResponse(500, { error: "Ezin izan da partida gorde" });
        if (playerRows.length) {
          const { error } = await supabase.from("partida_jokalariak")
            .insert(playerRows.map((row) => ({ ...row, id_partida: match.id_partida })));
          if (error) {
            await supabase.from("partidak").delete().eq("id_partida", match.id_partida).eq("id_taldea", teamId);
            return jsonResponse(500, { error: "Partida sortu da, baina jokalarien estatistikak ezin izan dira gorde" });
          }
        }
        if (sanctions.length) {
          const { error } = await supabase.from("partidu_zigorrak")
            .insert(sanctions.map((row) => ({ ...row, id_partida: match.id_partida, minutua: 0 })));
          if (error) {
            await supabase.from("partidak").delete().eq("id_partida", match.id_partida).eq("id_taldea", teamId);
            return jsonResponse(500, { error: "Partida sortu da, baina zigorrak ezin izan dira gorde" });
          }
        }
        if (shotRows.length) {
          const { error } = await supabase.from("partidu_jaurtiketak")
            .insert(shotRows.map((row) => ({ ...row, id_partida: match.id_partida })));
          if (error) {
            await supabase.from("partidak").delete().eq("id_partida", match.id_partida).eq("id_taldea", teamId);
            return jsonResponse(500, { error: "Partida sortu da, baina jaurtiketen kokapenak ezin izan dira gorde" });
          }
        }
        return jsonResponse(201, { ok: true, id: match.id_partida, event_records_saved: eventRecords !== null });
      }

      if (payload.action === "pwa_update_match") {
        return await updateMatch(payload, supabase, teamId, jsonResponse);
      }

      if (payload.action === "pwa_save_attendance") {
        const sessionId = Number(payload.id_saio), playerId = Number(payload.id_jokalaria);
        if (!Number.isSafeInteger(sessionId) || !Number.isSafeInteger(playerId) || sessionId < 1 || playerId < 1) {
          return jsonResponse(400, { error: "Entrenamendua edo jokalaria ez da baliozkoa" });
        }
        const [{ data: session, error: sessionError }, { data: player, error: playerError }] = await Promise.all([
          supabase.from("saioak").select("id_saio").eq("id_saio", sessionId).eq("id_taldea", teamId).maybeSingle(),
          supabase.from("jokalariak").select("id_jokalaria").eq("id_jokalaria", playerId).eq("id_taldea", teamId).maybeSingle(),
        ]);
        if (sessionError || playerError) return jsonResponse(500, { error: "Ezin izan dira asistentzia-datuak egiaztatu" });
        if (!session || !player) return jsonResponse(404, { error: "Entrenamendua edo jokalaria ez da taldekoa" });
        const lateMinutes = Number(payload.atzerapena_min) || 0;
        if (!Number.isInteger(lateMinutes) || lateMinutes < 0 || lateMinutes > 999) {
          return jsonResponse(400, { error: "Berandutze-minutuak ez dira baliozkoak" });
        }
        const { error } = await supabase.from("saio_bertaratzea").upsert({
          id_saio: sessionId, id_jokalaria: playerId,
          bertaratu: payload.bertaratu === false || Number(payload.bertaratu) === 0 ? 0 : 1,
          atzerapena_min: lateMinutes, atzerapena_mota: payload.atzerapena_mota || "",
        }, { onConflict: "id_saio,id_jokalaria" });
        if (error) return jsonResponse(500, { error: "Ezin izan da asistentzia gorde" });
        return jsonResponse(200, { ok: true });
      }

      if (payload.action === "pwa_delete_match") {
        const id = Number(payload.id);
        if (!Number.isSafeInteger(id) || id < 1) return jsonResponse(400, { error: "Partida ez da baliozkoa" });
        const { data, error } = await supabase.from("partidak").delete()
          .eq("id_partida", id).eq("id_taldea", teamId).select("id_partida").maybeSingle();
        if (error) return jsonResponse(500, { error: "Ezin izan da partida ezabatu" });
        if (!data) return jsonResponse(404, { error: "Ez da taldeko partida aurkitu" });
        return jsonResponse(200, { ok: true });
      }
    }

    if (["team_members", "team_member_remove", "team_delete", "team_rename"].includes(String(payload.action))) {
      const teamId = Number(payload.team_id);
      if (!Number.isSafeInteger(teamId) || teamId < 1) {
        return jsonResponse(400, { error: "Taldea ez da baliozkoa" });
      }
      const { data: ownerMembership, error: ownerError } = await supabase.from("team_memberships")
        .select("role").eq("team_id", teamId).eq("user_id", userId).maybeSingle();
      if (ownerError) return jsonResponse(500, { error: "Ezin izan da jabetza egiaztatu" });
      if (ownerMembership?.role !== "owner") return jsonResponse(403, { error: "Taldearen sortzaileak bakarrik kudea ditzake sarbideak" });

      if (payload.action === "team_members") {
        const { data, error } = await supabase.from("team_memberships")
          .select("user_id,role,erabiltzaileak(izena)").eq("team_id", teamId).order("created_at");
        if (error) return jsonResponse(500, { error: "Ezin izan dira taldekideak kargatu" });
        return jsonResponse(200, { ok: true, members: (data ?? []).map((member: any) => ({
          user_id: member.user_id, role: member.role, username: member.erabiltzaileak?.izena ?? "Erabiltzailea",
        })) });
      }

      if (payload.action === "team_member_remove") {
        const memberId = Number(payload.user_id);
        if (!Number.isSafeInteger(memberId) || memberId < 1 || memberId === userId) {
          return jsonResponse(400, { error: "Ezin da kendu jabea edo erabiltzaile baliogabea" });
        }
        const { data: member, error: memberError } = await supabase.from("team_memberships")
          .select("role").eq("team_id", teamId).eq("user_id", memberId).maybeSingle();
        if (memberError || !member) return jsonResponse(404, { error: "Ez da taldekide hori aurkitu" });
        if (member.role === "owner") return jsonResponse(403, { error: "Ezin da taldearen jabea kendu" });
        const { error } = await supabase.from("team_memberships").delete()
          .eq("team_id", teamId).eq("user_id", memberId);
        if (error) return jsonResponse(500, { error: "Ezin izan zaio sarbidea kendu" });
        return jsonResponse(200, { ok: true });
      }

      if (payload.action === "team_rename") {
        const name = typeof payload.name === "string" ? payload.name.trim() : "";
        if (name.length < 2 || name.length > 100) {
          return jsonResponse(400, { error: "Taldearen izenak 2 eta 100 karaktere artean izan behar ditu" });
        }
        const { data: renamed, error } = await supabase.from("taldeak")
          .update({ izena: name }).eq("id_taldea", teamId)
          .select("id_taldea,izena,id_erabiltzailea").maybeSingle();
        if (error) return jsonResponse(500, { error: "Ezin izan da taldearen izena aldatu" });
        if (!renamed) return jsonResponse(404, { error: "Ez da taldea aurkitu" });
        return jsonResponse(200, { ok: true, team: renamed });
      }

      const { error } = await supabase.rpc("delete_team_owned", { p_team_id: teamId, p_owner_id: userId });
      if (error) return jsonResponse(500, { error: "Ezin izan da taldea ezabatu; egiaztatu migrazioa 20261002_team_management.sql" });
      return jsonResponse(200, { ok: true });
    }

    if (payload.action === "team_create") {
      const name = typeof payload.name === "string" ? payload.name.trim() : "";
      if (name.length < 2 || name.length > 100) {
        return jsonResponse(400, { error: "Taldearen izenak 2 eta 100 karaktere artean izan behar ditu" });
      }
      const { data: team, error: teamError } = await supabase.from("taldeak")
        .insert({ izena: name, id_erabiltzailea: userId })
        .select("id_taldea,izena,id_erabiltzailea").single();
      if (teamError || !team) return jsonResponse(500, { error: "Ezin izan da taldea sortu" });
      const { error: memberError } = await supabase.from("team_memberships")
        .insert({ team_id: team.id_taldea, user_id: userId, role: "owner" });
      if (memberError) return jsonResponse(500, { error: "Taldea sortu da, baina jabetza ezin izan da ezarri" });
      return jsonResponse(201, { ok: true, team, role: "owner" });
    }

    if (payload.action === "team_invite") {
      const teamId = Number(payload.team_id);
      const targetUsername = typeof payload.username === "string" ? payload.username.trim().toLowerCase() : "";
      if (!Number.isSafeInteger(teamId) || teamId < 1 || !targetUsername) {
        return jsonResponse(400, { error: "Taldea edo erabiltzaile-izena ez da baliozkoa" });
      }
      const { data: membership } = await supabase.from("team_memberships")
        .select("role").eq("team_id", teamId).eq("user_id", userId).maybeSingle();
      if (!membership) return jsonResponse(403, { error: "Ez zara talde horretako kidea" });
      const { data: target, error: targetError } = await supabase.from("erabiltzaileak")
        .select("id_erabiltzailea").eq("izena", targetUsername).maybeSingle();
      if (targetError) return jsonResponse(500, { error: "Ezin izan da erabiltzailea bilatu" });
      if (!target) return jsonResponse(404, { error: "Ez da erabiltzaile hori aurkitu" });
      const targetId = Number(target.id_erabiltzailea);
      if (targetId === userId) return jsonResponse(400, { error: "Ezin duzu zeure burua gonbidatu" });
      const { data: friendship } = await supabase.from("friend_requests").select("id")
        .eq("status", "accepted")
        .or(`and(requester_id.eq.${userId},recipient_id.eq.${targetId}),and(requester_id.eq.${targetId},recipient_id.eq.${userId})`)
        .limit(1).maybeSingle();
      if (!friendship) return jsonResponse(403, { error: "Lehenik erabiltzaile hori lagun gisa onartu behar duzue" });
      const { error } = await supabase.from("team_invitations").insert({
        team_id: teamId, invited_user_id: targetId, invited_by: userId,
      });
      if (error?.code === "23505") return jsonResponse(409, { error: "Gonbidapena bidalita dago edo erabiltzailea taldeko kidea da" });
      if (error) return jsonResponse(500, { error: "Ezin izan da taldeko gonbidapena bidali" });
      return jsonResponse(201, { ok: true });
    }

    if (payload.action === "team_invitations") {
      const { data, error } = await supabase.from("team_invitations")
        .select("id,team_id,invited_by,status,created_at,taldeak(izena)")
        .eq("invited_user_id", userId).eq("status", "pending").order("created_at", { ascending: false });
      if (error) return jsonResponse(500, { error: "Ezin izan dira taldeko gonbidapenak kargatu" });
      return jsonResponse(200, { ok: true, invitations: data ?? [] });
    }

    if (payload.action === "team_invitation_answer") {
      const invitationId = Number(payload.invitation_id);
      const accept = payload.accept === true;
      if (!Number.isSafeInteger(invitationId) || invitationId < 1) {
        return jsonResponse(400, { error: "Gonbidapena ez da baliozkoa" });
      }
      const { data: invitation, error: invitationError } = await supabase.from("team_invitations")
        .select("id,team_id").eq("id", invitationId).eq("invited_user_id", userId)
        .eq("status", "pending").maybeSingle();
      if (invitationError || !invitation) return jsonResponse(404, { error: "Ez da zain dagoen gonbidapenik aurkitu" });
      if (accept) {
        const { error: memberError } = await supabase.from("team_memberships")
          .upsert({ team_id: invitation.team_id, user_id: userId, role: "editor" }, { onConflict: "team_id,user_id" });
        if (memberError) return jsonResponse(500, { error: "Ezin izan da taldean sartu" });
      }
      const { error } = await supabase.from("team_invitations").delete().eq("id", invitationId);
      if (error) return jsonResponse(500, { error: "Ezin izan da gonbidapena eguneratu" });
      return jsonResponse(200, { ok: true, accepted: accept, team_id: invitation.team_id });
    }

    if (payload.action === "friends_search") {
      return await searchFriendUsers(payload, supabase, userId, jsonResponse);
    }

    if (payload.action === "friends_list") {
      const { data: requests, error: requestError } = await supabase
        .from("friend_requests")
        .select("id,requester_id,recipient_id,status,created_at")
        .or(`requester_id.eq.${userId},recipient_id.eq.${userId}`)
        .order("created_at", { ascending: false });
      if (requestError) return jsonResponse(500, { error: "Ezin izan dira lagunak kargatu" });
      const otherIds = [...new Set((requests ?? []).map((row) =>
        Number(row.requester_id) === userId ? Number(row.recipient_id) : Number(row.requester_id)
      ))];
      const { data: users, error: usersError } = otherIds.length
        ? await supabase.from("erabiltzaileak").select("id_erabiltzailea,izena").in("id_erabiltzailea", otherIds)
        : { data: [], error: null };
      if (usersError) return jsonResponse(500, { error: "Ezin izan dira erabiltzaileak kargatu" });
      const usernames = new Map((users ?? []).map((row) => [Number(row.id_erabiltzailea), row.izena]));
      const mapped = (requests ?? []).map((row) => {
        const outgoing = Number(row.requester_id) === userId;
        const otherId = outgoing ? Number(row.recipient_id) : Number(row.requester_id);
        return { id: row.id, user_id: otherId, username: usernames.get(otherId) ?? "", status: row.status, direction: outgoing ? "outgoing" : "incoming" };
      });
      return jsonResponse(200, {
        ok: true,
        friends: mapped.filter((row) => row.status === "accepted"),
        incoming: mapped.filter((row) => row.status === "pending" && row.direction === "incoming"),
        outgoing: mapped.filter((row) => row.status === "pending" && row.direction === "outgoing"),
      });
    }

    if (payload.action === "friend_add") {
      const username = typeof payload.username === "string" ? payload.username.trim().toLowerCase() : "";
      if (username.length < 3 || username.length > 200) {
        return jsonResponse(400, { error: "Sartu erabiltzaile-izen baliodun bat" });
      }
      const { data: target, error: targetError } = await supabase.from("erabiltzaileak")
        .select("id_erabiltzailea")
        .eq("izena", username)
        .maybeSingle();
      if (targetError) return jsonResponse(500, { error: "Ezin izan da erabiltzailea bilatu" });
      if (!target) return jsonResponse(404, { error: "Ez da erabiltzaile hori aurkitu" });
      const targetId = Number(target.id_erabiltzailea);
      if (targetId === userId) return jsonResponse(400, { error: "Ezin duzu zeure burua lagun gisa gehitu" });

      const { data: existing, error: existingError } = await supabase.from("friend_requests")
        .select("id,requester_id,recipient_id,status")
        .or(`and(requester_id.eq.${userId},recipient_id.eq.${targetId}),and(requester_id.eq.${targetId},recipient_id.eq.${userId})`);
      if (existingError) return jsonResponse(500, { error: "Ezin izan da lagun-eskaera egiaztatu" });
      if ((existing ?? []).some((row) => row.status === "accepted")) {
        return jsonResponse(409, { error: "Dagoeneko lagunak zarete" });
      }
      if ((existing ?? []).some((row) => Number(row.requester_id) === targetId && row.status === "pending")) {
        return jsonResponse(409, { error: "Pertsona horrek dagoeneko bidali dizu eskaera; onartu sarrerako eskaeretan" });
      }
      if ((existing ?? []).some((row) => Number(row.requester_id) === userId && row.status === "pending")) {
        return jsonResponse(409, { error: "Lagun-eskaera bidalita dago" });
      }
      const { error } = await supabase.from("friend_requests").insert({
        requester_id: userId,
        recipient_id: targetId,
        status: "pending",
      });
      if (error) return jsonResponse(500, { error: "Ezin izan da lagun-eskaera bidali" });
      return jsonResponse(201, { ok: true });
    }

    if (payload.action === "friend_accept" || payload.action === "friend_reject") {
      const requestId = Number(payload.request_id);
      if (!Number.isSafeInteger(requestId) || requestId < 1) {
        return jsonResponse(400, { error: "Lagun-eskaera ez da baliozkoa" });
      }
      if (payload.action === "friend_accept") {
        const { data, error } = await supabase.from("friend_requests")
          .update({ status: "accepted" })
          .eq("id", requestId).eq("recipient_id", userId).eq("status", "pending")
          .select("id").maybeSingle();
        if (error) return jsonResponse(500, { error: "Ezin izan da lagun-eskaera onartu" });
        if (!data) return jsonResponse(404, { error: "Ez da sarrerako eskaera aurkitu" });
      } else {
        const { data, error } = await supabase.from("friend_requests")
          .delete().eq("id", requestId).eq("recipient_id", userId).eq("status", "pending")
          .select("id").maybeSingle();
        if (error) return jsonResponse(500, { error: "Ezin izan da lagun-eskaera baztertu" });
        if (!data) return jsonResponse(404, { error: "Ez da sarrerako eskaera aurkitu" });
      }
      return jsonResponse(200, { ok: true });
    }

    if (payload.action === "my_exercises") {
      const [{ data: hiddenRows, error: hiddenError }, { data: ownedRows, error }] = await Promise.all([
        supabase.from("exercise_owner_hides").select("exercise_id").eq("owner_id", userId),
        supabase.from("ariketak")
        .select("id_ariketa,izena,deskribapena,jokalari_kopurua,bideo_url,arbela_datuak,id_kategoria,kategoria")
        .eq("id_erabiltzailea", userId),
      ]);
      if (error || hiddenError) return jsonResponse(500, { error: "Ezin izan dira ariketak kargatu" });
      const hiddenIds = new Set((hiddenRows ?? []).map((row) => Number(row.exercise_id)));
      const ownedExercises = (ownedRows ?? []).filter((row) => !hiddenIds.has(Number(row.id_ariketa)));
      const { data: savedRows, error: savesError } = await supabase.from("exercise_saves")
        .select("exercise_id,created_at").eq("saved_by", userId).order("created_at", { ascending: false });
      if (savesError) return jsonResponse(500, { error: "Ezin izan dira gordetako ariketak kargatu" });
      const savedIds = [...new Set((savedRows ?? []).map((row) => Number(row.exercise_id)))];
      let savedExercises: Record<string, unknown>[] = [];
      if (savedIds.length) {
        const { data: validShares, error: sharesError } = await supabase.from("exercise_shares")
          .select("exercise_id,shared_by").eq("shared_with", userId).in("exercise_id", savedIds);
        if (sharesError) return jsonResponse(500, { error: "Ezin izan da ariketa partekatua egiaztatu" });
        const sharedByIds = [...new Set((validShares ?? []).map((row) => Number(row.shared_by)))];
        const [{ data: exercises, error: exercisesError }, { data: owners, error: ownersError }] = await Promise.all([
          validShares?.length
            ? supabase.from("ariketak").select("id_ariketa,izena,deskribapena,jokalari_kopurua,bideo_url,arbela_datuak,id_kategoria,kategoria")
              .in("id_ariketa", validShares.map((row) => Number(row.exercise_id)))
            : Promise.resolve({ data: [], error: null }),
          sharedByIds.length
            ? supabase.from("erabiltzaileak").select("id_erabiltzailea,izena").in("id_erabiltzailea", sharedByIds)
            : Promise.resolve({ data: [], error: null }),
        ]);
        if (exercisesError || ownersError) return jsonResponse(500, { error: "Ezin izan dira ariketa partekatuak kargatu" });
        const ownerNames = new Map((owners ?? []).map((row) => [Number(row.id_erabiltzailea), row.izena]));
        const sharesByExercise = new Map((validShares ?? []).map((row) => [Number(row.exercise_id), Number(row.shared_by)]));
        savedExercises = (exercises ?? []).map((row) => ({
          ...row,
          _is_shared: true,
          _shared_by: sharesByExercise.get(Number(row.id_ariketa)),
          _shared_by_username: ownerNames.get(sharesByExercise.get(Number(row.id_ariketa))) ?? "",
        }));
      }
      const ownIds = new Set((ownedExercises ?? []).map((row) => Number(row.id_ariketa)));
      const data = [
        ...(ownedExercises ?? []).map((row) => ({ ...row, _is_shared: false })),
        ...savedExercises.filter((row) => !ownIds.has(Number(row.id_ariketa))),
      ].sort((a, b) => String(a.izena ?? "").localeCompare(String(b.izena ?? "")));
      const exerciseIds = (data ?? []).map((row) => Number(row.id_ariketa))
        .filter((id) => Number.isSafeInteger(id) && id > 0);
      const categoryRelations = await allForIds(
        supabase, "kategoriak_has_ariketak", "ariketak_id_ariketa", exerciseIds,
      );
      if (categoryRelations.error) {
        return jsonResponse(500, { error: "Ezin izan dira ariketen kategoriak kargatu" });
      }
      return jsonResponse(200, {
        ok: true,
        exercises: data ?? [],
        exercise_categories: categoryRelations.data,
      });
    }

    if (payload.action === "exercise_save" || payload.action === "exercise_unsave") {
      const exerciseId = Number(payload.exercise_id);
      if (!Number.isSafeInteger(exerciseId) || exerciseId < 1) {
        return jsonResponse(400, { error: "Ariketa ez da baliozkoa" });
      }
      if (payload.action === "exercise_save") {
        const { data: share, error: shareError } = await supabase.from("exercise_shares")
          .select("exercise_id").eq("exercise_id", exerciseId).eq("shared_with", userId).maybeSingle();
        if (shareError) return jsonResponse(500, { error: "Ezin izan da partekatzea egiaztatu" });
        if (!share) return jsonResponse(403, { error: "Ariketa hau ez dago zurekin partekatuta" });
        const { error } = await supabase.from("exercise_saves").upsert(
          { exercise_id: exerciseId, saved_by: userId }, { onConflict: "exercise_id,saved_by" },
        );
        if (error) return jsonResponse(500, { error: "Ezin izan da ariketa zure zerrendara gehitu" });
      } else {
        const { error } = await supabase.from("exercise_saves").delete()
          .eq("exercise_id", exerciseId).eq("saved_by", userId);
        if (error) return jsonResponse(500, { error: "Ezin izan da ariketa zure zerrendatik kendu" });
      }
      return jsonResponse(200, { ok: true });
    }

    if (payload.action === "exercise_remove_many") {
      const rawIds = payload.exercise_ids;
      if (!Array.isArray(rawIds) || rawIds.length < 1 || rawIds.length > 100) {
        return jsonResponse(400, { error: "Ariketa-zerrenda ez da baliozkoa" });
      }
      const exerciseIds = [...new Set(rawIds.map(Number))];
      if (exerciseIds.some((id) => !Number.isSafeInteger(id) || id < 1)) {
        return jsonResponse(400, { error: "Ariketa-zerrendan ID baliogabe bat dago" });
      }
      const [{ data: ownedRows, error: ownedError }, { data: savedRows, error: savesError }] = await Promise.all([
        supabase.from("ariketak").select("id_ariketa")
          .eq("id_erabiltzailea", userId).in("id_ariketa", exerciseIds),
        supabase.from("exercise_saves").select("exercise_id")
          .eq("saved_by", userId).in("exercise_id", exerciseIds),
      ]);
      if (ownedError || savesError) return jsonResponse(500, { error: "Ezin izan dira ariketak egiaztatu" });
      const ownedIds = new Set((ownedRows ?? []).map((row) => Number(row.id_ariketa)));
      const savedIds = new Set((savedRows ?? []).map((row) => Number(row.exercise_id)));
      if (exerciseIds.some((id) => !ownedIds.has(id) && !savedIds.has(id))) {
        return jsonResponse(403, { error: "Ariketa bat ez da zure zerrendakoa" });
      }
      const { data: shareRows, error: shareError } = ownedIds.size
        ? await supabase.from("exercise_shares").select("exercise_id")
          .eq("shared_by", userId).in("exercise_id", [...ownedIds])
        : { data: [], error: null };
      if (shareError) return jsonResponse(500, { error: "Ezin izan dira partekatutako ariketak egiaztatu" });
      const sharedIds = new Set((shareRows ?? []).map((row) => Number(row.exercise_id)));
      const archivedIds = [...ownedIds].filter((id) => sharedIds.has(id));
      const deletedIds = [...ownedIds].filter((id) => !sharedIds.has(id));
      if (archivedIds.length) {
        const { error } = await supabase.from("exercise_owner_hides").upsert(
          archivedIds.map((exerciseId) => ({ exercise_id: exerciseId, owner_id: userId })),
          { onConflict: "exercise_id,owner_id" },
        );
        if (error) return jsonResponse(500, { error: "Ezin izan dira ariketa partekatuak zure zerrendatik kendu" });
      }
      if (deletedIds.length) {
        const { error } = await supabase.from("ariketak").delete()
          .eq("id_erabiltzailea", userId).in("id_ariketa", deletedIds);
        if (error) return jsonResponse(500, { error: "Ezin izan dira ariketak ezabatu" });
      }
      const savedOnlyIds = exerciseIds.filter((id) => savedIds.has(id) && !ownedIds.has(id));
      if (savedOnlyIds.length) {
        const { error } = await supabase.from("exercise_saves").delete()
          .eq("saved_by", userId).in("exercise_id", savedOnlyIds);
        if (error) return jsonResponse(500, { error: "Ezin izan dira ariketa partekatuak kendu zure zerrendatik" });
      }
      return jsonResponse(200, {
        ok: true, archived_count: archivedIds.length,
        deleted_count: deletedIds.length, removed_saved_count: savedOnlyIds.length,
      });
    }

    if (payload.action === "my_trainings") {
      const { data, error } = await supabase.from("saioak")
        .select("id_saio,data_ordua,lekua,rpe_aurreikusia,helburu_taktikoa")
        .eq("id_erabiltzailea", userId).order("data_ordua", { ascending: false });
      if (error) return jsonResponse(500, { error: "Ezin izan dira entrenamenduak kargatu" });
      return jsonResponse(200, { ok: true, trainings: data ?? [] });
    }

    if (payload.action === "exercise_share") {
      const friendId = Number(payload.friend_id);
      const exerciseId = Number(payload.exercise_id);
      if (!Number.isSafeInteger(friendId) || !Number.isSafeInteger(exerciseId) || friendId < 1 || exerciseId < 1) {
        return jsonResponse(400, { error: "Ariketa edo laguna ez da baliozkoa" });
      }
      const { data: friendship, error: friendshipError } = await supabase.from("friend_requests")
        .select("id")
        .eq("status", "accepted")
        .or(`and(requester_id.eq.${userId},recipient_id.eq.${friendId}),and(requester_id.eq.${friendId},recipient_id.eq.${userId})`)
        .limit(1).maybeSingle();
      if (friendshipError) return jsonResponse(500, { error: "Ezin izan da adiskidetasuna egiaztatu" });
      if (!friendship) return jsonResponse(403, { error: "Ariketak lagunei bakarrik parteka diezazkiekezu" });
      const { data: exercise, error: exerciseError } = await supabase.from("ariketak")
        .select("id_ariketa")
        .eq("id_ariketa", exerciseId).eq("id_erabiltzailea", userId).maybeSingle();
      if (exerciseError) return jsonResponse(500, { error: "Ezin izan da ariketa egiaztatu" });
      if (!exercise) return jsonResponse(404, { error: "Ariketa ez da zurea edo ez da aurkitu" });
      const { error } = await supabase.from("exercise_shares").insert({
        exercise_id: exerciseId, shared_by: userId, shared_with: friendId,
      });
      if (error?.code === "23505") return jsonResponse(409, { error: "Ariketa pertsona horrekin partekatuta dago jada" });
      if (error) return jsonResponse(500, { error: "Ezin izan da ariketa partekatu" });
      return jsonResponse(201, { ok: true });
    }

    if (payload.action === "exercise_share_many") {
      const rawFriendIds = Array.isArray(payload.friend_ids)
        ? payload.friend_ids : [payload.friend_id];
      const rawIds = payload.exercise_ids;
      if (!Array.isArray(rawFriendIds) || rawFriendIds.length < 1 || rawFriendIds.length > 100
          || !Array.isArray(rawIds) || rawIds.length < 1 || rawIds.length > 100) {
        return jsonResponse(400, { error: "Erabiltzaile- edo ariketa-zerrenda ez da baliozkoa" });
      }
      const friendIds = [...new Set(rawFriendIds.map(Number))];
      const exerciseIds = [...new Set(rawIds.map(Number))];
      if (friendIds.some((id) => !Number.isSafeInteger(id) || id < 1)
          || exerciseIds.some((id) => !Number.isSafeInteger(id) || id < 1)
          || friendIds.includes(userId) || friendIds.length * exerciseIds.length > 2000) {
        return jsonResponse(400, { error: "Erabiltzaile- edo ariketa-zerrendan ID baliogabe bat dago" });
      }
      const [{ data: outgoingFriends, error: outgoingError }, { data: incomingFriends, error: incomingError }] = await Promise.all([
        supabase.from("friend_requests").select("recipient_id")
          .eq("status", "accepted").eq("requester_id", userId).in("recipient_id", friendIds),
        supabase.from("friend_requests").select("requester_id")
          .eq("status", "accepted").eq("recipient_id", userId).in("requester_id", friendIds),
      ]);
      if (outgoingError || incomingError) return jsonResponse(500, { error: "Ezin izan dira laguntasunak egiaztatu" });
      const acceptedFriendIds = new Set([
        ...(outgoingFriends ?? []).map((row) => Number(row.recipient_id)),
        ...(incomingFriends ?? []).map((row) => Number(row.requester_id)),
      ]);
      if (friendIds.some((id) => !acceptedFriendIds.has(id))) {
        return jsonResponse(403, { error: "Hautatutako erabiltzaile guztiak lagunak izan behar dira" });
      }
      const { data: owned, error: ownedError } = await supabase.from("ariketak")
        .select("id_ariketa").eq("id_erabiltzailea", userId).in("id_ariketa", exerciseIds);
      if (ownedError) return jsonResponse(500, { error: "Ezin izan dira ariketak egiaztatu" });
      const ownedIds = new Set((owned ?? []).map((row) => Number(row.id_ariketa)));
      if (exerciseIds.some((id) => !ownedIds.has(id))) {
        return jsonResponse(403, { error: "Hautatutako ariketa bat ez da zurea" });
      }
      const { data: priorRows, error: priorError } = await supabase.from("exercise_shares")
        .select("exercise_id,shared_with").in("shared_with", friendIds).in("exercise_id", exerciseIds);
      if (priorError) return jsonResponse(500, { error: "Ezin izan dira aurreko partekatzeak egiaztatu" });
      const pairKey = (exerciseId: number, friendId: number) => `${exerciseId}:${friendId}`;
      const priorPairs = new Set((priorRows ?? []).map((row) =>
        pairKey(Number(row.exercise_id), Number(row.shared_with))
      ));
      const shareRows = friendIds.flatMap((friendId) => exerciseIds.map((exerciseId) => ({
        exercise_id: exerciseId, shared_by: userId, shared_with: friendId,
      })));
      const { error } = await supabase.from("exercise_shares").upsert(
        shareRows,
        { onConflict: "exercise_id,shared_with", ignoreDuplicates: true },
      );
      if (error) return jsonResponse(500, { error: "Ezin izan dira hautatutako ariketak partekatu" });
      return jsonResponse(200, {
        ok: true,
        shared_count: shareRows.filter((row) => !priorPairs.has(pairKey(row.exercise_id, row.shared_with))).length,
        already_shared_count: priorPairs.size,
      });
    }

    if (payload.action === "shared_exercises") {
      const { data: shares, error: sharesError } = await supabase.from("exercise_shares")
        .select("exercise_id,shared_by,created_at")
        .eq("shared_with", userId).order("created_at", { ascending: false });
      if (sharesError) return jsonResponse(500, { error: "Ezin izan dira partekatutako ariketak kargatu" });
      const exerciseIds = [...new Set((shares ?? []).map((row) => Number(row.exercise_id)))];
      const ownerIds = [...new Set((shares ?? []).map((row) => Number(row.shared_by)))];
      const [{ data: exercises, error: exercisesError }, { data: owners, error: ownersError }] = await Promise.all([
        exerciseIds.length
          ? supabase.from("ariketak").select("id_ariketa,izena,deskribapena,jokalari_kopurua,bideo_url,arbela_datuak,id_kategoria,kategoria").in("id_ariketa", exerciseIds)
          : Promise.resolve({ data: [], error: null }),
        ownerIds.length
          ? supabase.from("erabiltzaileak").select("id_erabiltzailea,izena").in("id_erabiltzailea", ownerIds)
          : Promise.resolve({ data: [], error: null }),
      ]);
      if (exercisesError || ownersError) return jsonResponse(500, { error: "Ezin izan dira partekatutako ariketak kargatu" });
      const exerciseById = new Map((exercises ?? []).map((row) => [Number(row.id_ariketa), row]));
      const ownerById = new Map((owners ?? []).map((row) => [Number(row.id_erabiltzailea), row.izena]));
      const { data: savedRows, error: savesError } = await supabase.from("exercise_saves")
        .select("exercise_id").eq("saved_by", userId).in("exercise_id", exerciseIds);
      if (savesError) return jsonResponse(500, { error: "Ezin izan da gordetako egoera kargatu" });
      const savedIds = new Set((savedRows ?? []).map((row) => Number(row.exercise_id)));
      const result = (shares ?? []).flatMap((row) => {
        const exercise = exerciseById.get(Number(row.exercise_id));
        return exercise ? [{ ...exercise, is_saved: savedIds.has(Number(row.exercise_id)), shared_by: Number(row.shared_by), shared_by_username: ownerById.get(Number(row.shared_by)) ?? "" }] : [];
      });
      return jsonResponse(200, { ok: true, exercises: result });
    }

    if (payload.action === "training_share") {
      const friendId = Number(payload.friend_id);
      const trainingId = Number(payload.training_id);
      if (!Number.isSafeInteger(friendId) || !Number.isSafeInteger(trainingId) || friendId < 1 || trainingId < 1) {
        return jsonResponse(400, { error: "Entrenamendua edo laguna ez da baliozkoa" });
      }
      const { data: friendship, error: friendshipError } = await supabase.from("friend_requests")
        .select("id").eq("status", "accepted")
        .or(`and(requester_id.eq.${userId},recipient_id.eq.${friendId}),and(requester_id.eq.${friendId},recipient_id.eq.${userId})`)
        .limit(1).maybeSingle();
      if (friendshipError) return jsonResponse(500, { error: "Ezin izan da adiskidetasuna egiaztatu" });
      if (!friendship) return jsonResponse(403, { error: "Entrenamenduak lagunei bakarrik parteka diezazkiekezu" });
      const { data: training, error: trainingError } = await supabase.from("saioak")
        .select("id_saio").eq("id_saio", trainingId).eq("id_erabiltzailea", userId).maybeSingle();
      if (trainingError) return jsonResponse(500, { error: "Ezin izan da entrenamendua egiaztatu" });
      if (!training) return jsonResponse(404, { error: "Entrenamendua ez da zurea edo ez da aurkitu" });
      const { error } = await supabase.from("training_shares").insert({
        training_id: trainingId, shared_by: userId, shared_with: friendId,
      });
      if (error?.code === "23505") return jsonResponse(409, { error: "Entrenamendua pertsona horrekin partekatuta dago jada" });
      if (error) return jsonResponse(500, { error: "Ezin izan da entrenamendua partekatu" });
      return jsonResponse(201, { ok: true });
    }

    if (payload.action === "shared_trainings") {
      const { data: shares, error: sharesError } = await supabase.from("training_shares")
        .select("training_id,shared_by,created_at")
        .eq("shared_with", userId).order("created_at", { ascending: false });
      if (sharesError) return jsonResponse(500, { error: "Ezin izan dira partekatutako entrenamenduak kargatu" });
      const trainingIds = [...new Set((shares ?? []).map((row) => Number(row.training_id)))];
      const ownerIds = [...new Set((shares ?? []).map((row) => Number(row.shared_by)))];
      const [{ data: trainings, error: trainingsError }, { data: owners, error: ownersError }, { data: details, error: detailsError }] = await Promise.all([
        trainingIds.length
          ? supabase.from("saioak").select("id_saio,data_ordua,lekua,rpe_aurreikusia,helburu_taktikoa").in("id_saio", trainingIds)
          : Promise.resolve({ data: [], error: null }),
        ownerIds.length
          ? supabase.from("erabiltzaileak").select("id_erabiltzailea,izena").in("id_erabiltzailea", ownerIds)
          : Promise.resolve({ data: [], error: null }),
        trainingIds.length
          ? supabase.from("saio_xehetasuna").select("id_saio,id_ariketa,ordena,iraupena_minutuak,aldaerak,taldea,paraleloa").in("id_saio", trainingIds).order("ordena", { ascending: true })
          : Promise.resolve({ data: [], error: null }),
      ]);
      if (trainingsError || ownersError || detailsError) {
        return jsonResponse(500, { error: "Ezin izan dira partekatutako entrenamenduak kargatu" });
      }
      const exerciseIds = [...new Set((details ?? []).map((row) => Number(row.id_ariketa)).filter((id) => id > 0))];
      const { data: exercises, error: exercisesError } = exerciseIds.length
        ? await supabase.from("ariketak").select("id_ariketa,izena,deskribapena,jokalari_kopurua,bideo_url,arbela_datuak,id_kategoria,kategoria").in("id_ariketa", exerciseIds)
        : { data: [], error: null };
      if (exercisesError) return jsonResponse(500, { error: "Ezin izan dira entrenamenduko ariketak kargatu" });
      const trainingById = new Map((trainings ?? []).map((row) => [Number(row.id_saio), row]));
      const ownerById = new Map((owners ?? []).map((row) => [Number(row.id_erabiltzailea), row.izena]));
      const exerciseById = new Map((exercises ?? []).map((row) => [Number(row.id_ariketa), row]));
      const detailByTraining = new Map<number, unknown[]>();
      for (const row of details ?? []) {
        const list = detailByTraining.get(Number(row.id_saio)) ?? [];
        const exercise = row.id_ariketa ? exerciseById.get(Number(row.id_ariketa)) : null;
        list.push({
          ordena: row.ordena,
          taldea: row.taldea,
          iraupena_minutuak: row.iraupena_minutuak,
          aldaerak: row.aldaerak,
          paraleloa: row.paraleloa,
          exercise: exercise ?? null,
        });
        detailByTraining.set(Number(row.id_saio), list);
      }
      const result = (shares ?? []).flatMap((share) => {
        const id = Number(share.training_id);
        const training = trainingById.get(id);
        return training ? [{
          ...training,
          shared_by: Number(share.shared_by),
          shared_by_username: ownerById.get(Number(share.shared_by)) ?? "",
          details: detailByTraining.get(id) ?? [],
        }] : [];
      });
      return jsonResponse(200, { ok: true, trainings: result });
    }
  }

  return await login(payload, supabase, jsonResponse, request);
});
