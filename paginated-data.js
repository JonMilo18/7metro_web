"use strict";
window.PagedData = {
  snapshot: async function (payload, signal) {
    var names = ["taldeak", "plangintzak", "ariketak", "saio_reference_ariketak", "jokalariak", "makrozikloak", "mikrozikloak", "saioak",
      "progresioak", "partidak", "txapelketak", "saio_xehetasuna", "saio_bertaratzea", "partida_jokalariak", "partidu_zigorrak",
      "partidu_jaurtiketak", "saio_plangintzak", "partida_plangintzak", "progresioak_has_ariketak", "kategoriak_has_ariketak", "kategoriak", "tarteak", "mikro_motak"];
    var next = 0, tables = {};
    async function worker() {
      while (next < names.length) {
        var name = names[next++], after = null, rows = [], seen = new Set();
        do {
          var page = await requestImpl({ action: "team_snapshot_page", team_id: payload.team_id, table: name, after: after }, false, signal);
          rows = rows.concat(page.rows); after = page.next_after;
          if (after) { var key = JSON.stringify(after); if (seen.has(key)) throw new Error(t("Datuak ez dira baliozkoak")); seen.add(key); }
        } while (after);
        tables[name] = rows;
      }
    }
    await Promise.all([worker(), worker(), worker(), worker()]);
    return { ok: true, team_id: payload.team_id, tables: tables };
  }
};
