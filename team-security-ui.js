"use strict";
(function () {
  var panel = document.getElementById("team-access-manager"), sequence = 0;
  if (!panel) return;
  var members = document.getElementById("team-access-members"), invitations = document.getElementById("team-access-pending"), error = document.getElementById("team-access-error");
  async function load() {
    var id = teamId, current = ++sequence; error.hidden = true;
    members.innerHTML = '<li class="empty">' + esc(t("Kargatzen...")) + '</li>'; invitations.innerHTML = "";
    try {
      var result = await request({ action: "team_members", team_id: id });
      if (current !== sequence || teamId !== id) return;
      members.innerHTML = result.members.map(function (member) {
        return '<li class="item"><strong>' + esc(member.username) + '</strong>' + (member.role === "owner" ? '<span class="muted">' + esc(t("Jabea")) + '</span>' :
          '<button class="btn danger" type="button" data-remove-member="' + Number(member.user_id) + '">' + esc(t("Sarbidea kendu")) + '</button>') + '</li>';
      }).join("");
      invitations.innerHTML = result.invitations.length ? result.invitations.map(function (invitation) {
        return '<li class="item"><strong>' + esc(invitation.username) + '</strong><button class="btn secondary" type="button" data-cancel-invitation="' + Number(invitation.id) + '">' +
          esc(t("Gonbidapena bertan behera utzi")) + '</button></li>';
      }).join("") : '<li class="empty">' + esc(t("Ez dago zain dagoen gonbidapenik")) + '</li>';
    } catch (failure) { if (current === sequence) { error.textContent = failure.message; error.hidden = false; } }
  }
  function visibility() {
    var active = teams.find(function (item) { return Number(item.id_taldea) === Number(teamId); });
    var owner = Boolean(active && active._role === "owner");
    panel.hidden = !owner; document.getElementById("team-invite-form").hidden = !owner;
    if (!owner) { panel.open = false; ++sequence; members.innerHTML = ""; invitations.innerHTML = ""; }
  }
  document.addEventListener("7metro-team-permissions", function () { visibility(); if (panel.open) load(); });
  panel.addEventListener("toggle", function () { if (panel.open && !panel.hidden) load(); });
  document.getElementById("team-access-refresh").addEventListener("click", load);
  panel.addEventListener("click", async function (event) {
    var button = event.target.closest("[data-remove-member],[data-cancel-invitation]"); if (!button) return;
    if (button.dataset.removeMember && !confirm(t("Erabiltzaile honen sarbidea kendu?"))) return;
    button.disabled = true;
    try {
      await request(button.dataset.removeMember ? { action: "team_member_remove", team_id: teamId, user_id: Number(button.dataset.removeMember) } :
        { action: "team_invitation_cancel", team_id: teamId, invitation_id: Number(button.dataset.cancelInvitation) });
      await load();
    } catch (failure) { error.textContent = failure.message; error.hidden = false; button.disabled = false; }
  });
  visibility();
})();
