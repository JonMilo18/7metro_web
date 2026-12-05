import { checkAuthRateLimit } from "./login-actions.ts";

type Respond = (status: number, body: unknown) => Response;

// Hosted Supabase ingress supplies this header. Do not fall back to the first
// X-Forwarded-For value: callers can prepend arbitrary addresses to that chain.
export function registrationIp(request: Request): string | null {
  const raw = request.headers.get("cf-connecting-ip")?.trim();
  if (!raw || raw.length > 64) return null;
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(raw)) {
    const parts = raw.split(".").map(Number);
    return parts.every(part => part <= 255) ? parts.join(".") : null;
  }
  if (!raw.includes(":") || !/^[a-f\d:.]+$/i.test(raw)) return null;
  try {
    const canonical = new URL(`http://[${raw}]/`).hostname.slice(1, -1);
    const mapped = canonical.match(/^::ffff:([a-f\d]{1,4}):([a-f\d]{1,4})$/i);
    if (!mapped) return canonical;
    const high = parseInt(mapped[1], 16), low = parseInt(mapped[2], 16);
    return [high >> 8, high & 255, low >> 8, low & 255].join(".");
  } catch { return null; }
}

export async function registerAccount(payload: Record<string, unknown>, client: any, request: Request, respond: Respond): Promise<Response> {
  const username = typeof payload.p_usuario === "string" ? payload.p_usuario.trim().toLowerCase() : "";
  const password = typeof payload.p_pasahitza === "string" ? payload.p_pasahitza : "";
  if (username.length < 3 || username.length > 200 || password.length < 8 || password.length > 1024) {
    return respond(400, { error: "Erabiltzailea edo pasahitza ez da baliozkoa" });
  }
  const ip = registrationIp(request);
  if (!ip) return respond(503, { error: "Ezin izan da eskaera egiaztatu" });
  const limited = await checkAuthRateLimit(client, username, "register", request, respond, ip);
  if (limited) return limited;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ip));
  const ipHash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
  const { data, error } = await client.rpc("register_account_limited", {
    p_username: username, p_password: password, p_ip_hash: ipHash,
  });
  if (error || typeof data?.created !== "boolean") return respond(503, { error: "Ezin izan da kontua sortu" });
  if (data.created) return respond(201, { ok: true });
  if (data.reason === "username_exists") return respond(409, { error: "Erabiltzaile hori badago" });
  if (data.reason === "rate_limit" && Number.isInteger(data.retry_after) && data.retry_after >= 1 && data.retry_after <= 60) {
    return respond(429, { error: "Saiakera gehiegi egin dituzu; itxaron berriro saiatu aurretik", retry_after: data.retry_after });
  }
  return respond(503, { error: "Ezin izan da kontua sortu" });
}
