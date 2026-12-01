export const securedTeamActions = new Set(["team_create", "team_members", "team_member_remove", "team_rename", "team_delete",
  "team_invite", "team_invitations", "team_invitation_answer", "team_invitation_cancel"]);
export const securedTrainingActions = new Set(["my_trainings", "training_share", "shared_trainings"]);

export async function handleTeamSecurity(payload: Record<string, any>, client: any, userId: number, respond: any) {
  const action = String(payload.action);
  if (!securedTeamActions.has(action) && !securedTrainingActions.has(action)) return respond(400, { error: "Ekintza ez da baliozkoa" });
  if (action === "team_invitation_answer" && typeof payload.accept !== "boolean") return respond(400, { error: "Datuak ez dira baliozkoak" });
  const input: Record<string, any> = {};
  for (const key of ["team_id", "user_id", "invitation_id", "friend_id", "training_id", "before_id", "limit"]) {
    if (payload[key] !== undefined) {
      const value = Number(payload[key]);
      if (!Number.isSafeInteger(value) || value < 1 || value > 2147483647) return respond(400, { error: "Datuak ez dira baliozkoak" });
      input[key] = value;
    }
  }
  for (const key of ["name", "username"]) if (payload[key] !== undefined) {
    if (typeof payload[key] !== "string" || payload[key].length > (key === "name" ? 100 : 200)) return respond(400, { error: "Datuak ez dira baliozkoak" });
    input[key] = payload[key].trim();
  }
  if (payload.accept !== undefined) input.accept = payload.accept;
  const { data, error } = await client.rpc(securedTeamActions.has(action) ? "team_security_action" : "training_security_action", {
    p_user: userId, p_action: action, p_data: input,
  });
  if (error) {
    const status = ({ "42501": 403, "P0002": 404, "23505": 409, "22023": 400, "22P02": 400, "23502": 400 } as Record<string, number>)[error.code] || 500;
    const message = status === 403 ? "Ez duzu ekintza hori egiteko baimenik" : status === 404 ? "Gonbidapena edo edukia ez dago erabilgarri" :
      status === 409 ? "Erabiltzailea kidea da edo gonbidapena edo partekatzea eginda dago jada" : status === 400 ? "Datuak ez dira baliozkoak" : "Ezin izan da ekintza burutu";
    return respond(status, { error: message });
  }
  return respond(["team_create", "team_invite", "training_share"].includes(action) ? 201 : 200, data);
}
