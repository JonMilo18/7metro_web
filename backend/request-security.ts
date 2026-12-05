export class RequestFailure extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

export async function readBoundedJson(request: Request, maximum = 2 * 1024 * 1024, timeoutMs = 10000): Promise<Record<string, any>> {
  const contentType = request.headers.get("content-type") || "";
  if (!/^application\/(?:[a-z0-9.+-]+\+)?json(?:\s*;|$)/i.test(contentType)) throw new RequestFailure(415, "Bidali datuak JSON formatuan");
  const declared = request.headers.get("content-length");
  if (declared && (!/^\d+$/.test(declared) || Number(declared) > maximum)) {
    void request.body?.cancel().catch(() => {});
    throw new RequestFailure(413, "Eskaeraren datuak handiegiak dira");
  }
  if (!request.body) throw new RequestFailure(400, "Datuak ez dira baliozkoak");
  const reader = request.body.getReader(), chunks: Uint8Array[] = [];
  let total = 0, timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new RequestFailure(408, "Eskaerak denbora gehiegi behar izan du")), timeoutMs); });
  try {
    for (;;) {
      const { done, value } = await Promise.race([reader.read(), expired]);
      if (done) break;
      total += value.byteLength;
      if (total > maximum) throw new RequestFailure(413, "Eskaeraren datuak handiegiak dira");
      chunks.push(value);
    }
  } catch (error) { void reader.cancel().catch(() => {}); throw error; }
  finally { clearTimeout(timer); reader.releaseLock(); }
  const bytes = new Uint8Array(total); let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  let payload;
  try { payload = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)); }
  catch { throw new RequestFailure(400, "Datuak ez dira baliozkoak"); }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw new RequestFailure(400, "Datuak ez dira baliozkoak");
  const pending: [unknown, number][] = [[payload, 0]]; let nodes = 0;
  while (pending.length) {
    const [value, depth] = pending.pop()!;
    if (++nodes > 100000 || depth > 32) throw new RequestFailure(413, "Eskaeraren egitura konplexuegia da");
    if (value && typeof value === "object") {
      for (const [key, child] of Object.entries(value)) {
        if (["__proto__", "prototype", "constructor"].includes(key)) throw new RequestFailure(400, "Datuak ez dira baliozkoak");
        pending.push([child, depth + 1]);
      }
    }
  }
  if (payload.action !== undefined && (typeof payload.action !== "string" || !/^[a-z_]{1,60}$/.test(payload.action))) throw new RequestFailure(400, "Ekintza ez da baliozkoa");
  const strings: Record<string, number> = { p_usuario: 200, p_pasahitza: 1024, current_password: 1024, username: 200,
    expected_username: 200, izena: 140, abizena: 100, deskribapena: 20000, telefonoa: 50, emaila: 254,
    posizioa: 60, egoera: 60, eskua: 20, oharrak: 5000, lekua: 250, helburu_taktikoa: 250, bideo_url: 2048, arbela_datuak: 200000 };
  for (const [key, limit] of Object.entries(strings)) {
    if (payload[key] != null && (typeof payload[key] !== "string" || payload[key].length > limit)) throw new RequestFailure(400, "Datuak ez dira baliozkoak");
  }
  const arrays: Record<string, number> = { exercises: 1000, exercise_ids: 1000, stats: 500,
    shots: 500, events: 2000, kategoriak: 100, friend_ids: 100 };
  for (const [key, maximum] of Object.entries(arrays)) {
    if (Array.isArray(payload[key]) && payload[key].length > maximum) throw new RequestFailure(413, "Eskaerak elementu gehiegi ditu");
  }
  return payload;
}

export const auditedActions = new Set(["register", "login", "account_update", "account_delete", "team_invite", "team_invitation_answer",
  "team_invitation_cancel", "team_member_remove", "team_delete", "team_rename", "training_share", "session_revoke", "session_revoke_others", "session_rotate"]);
