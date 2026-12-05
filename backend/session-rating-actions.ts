export function normalizeSessionCriteria(value: unknown): Array<{ id: string; label: string }> | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length > 20) throw new Error("Balorazio-irizpideak ez dira baliozkoak");
  const seen = new Set<string>();
  return value.map((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item) ||
      typeof item.id !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(item.id) ||
      seen.has(item.id) || typeof item.label !== "string" || !item.label.trim() || item.label.trim().length > 120) {
      throw new Error("Balorazio-irizpideak ez dira baliozkoak");
    }
    seen.add(item.id);
    return { id: item.id, label: item.label.trim() };
  });
}

export async function handleSessionRating(payload: Record<string, any>, client: any, userId: number, respond: any) {
  const teamId = Number(payload.team_id), sessionId = Number(payload.id);
  if (!Number.isSafeInteger(teamId) || teamId < 1 || !Number.isSafeInteger(sessionId) || sessionId < 1 ||
    !payload.expected || !Array.isArray(payload.expected.criteria) || !payload.expected.scores ||
    typeof payload.expected.scores !== "object" || Array.isArray(payload.expected.scores) ||
    !payload.scores || typeof payload.scores !== "object" || Array.isArray(payload.scores) || Object.keys(payload.scores).length > 20) {
    return respond(400, { error: "Balorazioa ez da baliozkoa" });
  }
  let criteria;
  try { criteria = normalizeSessionCriteria(payload.expected.criteria); }
  catch { return respond(400, { error: "Balorazio-irizpideak ez dira baliozkoak" }); }
  const ids = new Set(criteria!.map((item) => item.id));
  if (Object.entries(payload.scores).some(([id, value]) => !ids.has(id) || typeof value !== "number" || !Number.isFinite(value) || value < .5 || value > 5 || !Number.isInteger(value * 2))) {
    return respond(400, { error: "Balorazioa ez da baliozkoa" });
  }
  const { data, error } = await client.rpc("rate_team_session", {
    p_user: userId, p_team: teamId, p_session: sessionId,
    p_criteria: criteria, p_expected: payload.expected.scores, p_scores: payload.scores,
  });
  if (error) {
    const status = ({ "42501": 403, "P0002": 404, "PT409": 409, "40001": 409, "22023": 400 } as Record<string, number>)[error.code] || 500;
    return respond(status, { error: status === 409 ? "Balorazioa beste gailu batean aldatu da. Birkargatu entrenamendua" :
      status === 403 ? "Ez duzu entrenamendu hau baloratzeko baimenik" : status === 404 ? "Ez da taldeko entrenamendua aurkitu" :
      status === 400 ? "Balorazioa ez da baliozkoa" : "Ezin izan da balorazioa gorde" });
  }
  return respond(200, data);
}
