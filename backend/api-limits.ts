type Respond = (status: number, body: unknown) => Response;

// Every authenticated branch, including desktop sync, uses the same durable
// quota. The subject comes from resolve_session, never from request data.
export async function checkApiRateLimit(client: any, userId: number, action: string, respond: Respond): Promise<Response | null> {
  try {
    const { data, error } = await client.rpc("consume_api_quota", { p_user: userId, p_action: action });
    if (error || typeof data?.allowed !== "boolean" ||
      (!data.allowed && (!Number.isInteger(data.retry_after) || data.retry_after < 1 || data.retry_after > 60))) {
      return respond(503, { error: "Ezin izan da eskaera egiaztatu" });
    }
    return data.allowed ? null : respond(429, {
      error: "Eskaera gehiegi; saiatu berriro une batean", retry_after: data.retry_after,
    });
  } catch {
    return respond(503, { error: "Ezin izan da eskaera egiaztatu" });
  }
}

// Bound malformed tokens before hashing or contacting Postgres. This accepts
// both original base64url tokens and rotated hexadecimal tokens.
export function validSessionToken(token: string | null): token is string {
  return typeof token === "string" && /^[A-Za-z0-9_-]{32,128}$/.test(token);
}
