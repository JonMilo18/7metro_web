export const sessionDeviceActions = new Set(["session_list", "session_revoke", "session_revoke_others", "session_rotate", "pwa_logout"]);
export async function handleSessionDevice(payload: Record<string, any>, client: any, rawToken: string, respond: any, rotationKey: string) {
  const hash = async (value: string) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))))
    .map(byte => byte.toString(16).padStart(2, "0")).join("");
  let candidate = "";
  if (payload.action === "session_rotate") {
    if (!rotationKey) return respond(503, { error: "Ezin izan dira saioak kudeatu" });
    // Concurrent tabs and a retry after a lost response derive the same successor.
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(rotationKey), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    candidate = Array.from(new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode("7metro-session-v1:" + rawToken))), byte => byte.toString(16).padStart(2, "0")).join("");
  }
  if (payload.action === "session_revoke" && (typeof payload.id !== "string" || !/^[0-9a-f-]{36}$/i.test(payload.id))) return respond(400, { error: "Saioa ez da baliozkoa" });
  const { data, error } = await client.rpc("session_device_action", { p_hash: await hash(rawToken), p_action: payload.action,
    p_data: { id: payload.id, ...(candidate ? { new_hash: await hash(candidate) } : {}) } });
  if (error) return respond(error.code === "42501" ? 401 : error.code === "P0002" ? 404 : error.code === "22P02" ? 400 : 500,
    { error: error.code === "42501" ? "Saioa iraungi da; hasi berriro" : "Ezin izan dira saioak kudeatu" });
  return respond(200, { ...data, ...(candidate && data.changed ? { token: candidate } : {}) });
}
