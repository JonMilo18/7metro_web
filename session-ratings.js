"use strict";
(function () {
  var active = null, generation = 0, opener = null;
  var dialog = $("session-rating-dialog");
  var star = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 2.8 2.8 5.7 6.3.9-4.6 4.5 1.1 6.3-5.6-3-5.6 3 1.1-6.3-4.6-4.5 6.3-.9Z"/></svg>';
  function criteria(session) { return Array.isArray(session.balorazio_irizpideak) ? session.balorazio_irizpideak : []; }
  function scores(session) { return session.balorazio_puntuak || {}; }
  function ratingNumber(value) { return value.toLocaleString(I18n.locale(), { maximumFractionDigits: 1 }); }
  function editorCriteria() {
    return Array.from($("session-rating-criteria").querySelectorAll("input")).map(function (input) {
      return { id: input.dataset.criterionId, label: input.value.trim() };
    });
  }
  function editorCount() {
    var count = editorCriteria().length;
    $("session-rating-count").textContent = count ? String(count) : "";
    $("session-rating-add").disabled = count >= 20;
    $("session-rating-empty").hidden = count > 0;
  }
  function setCriteria(items) {
    $("session-rating-criteria").innerHTML = (items || []).map(function (item, index) {
      return '<div class="session-criterion-editor"><label for="session-criterion-' + index + '">' + esc(t("Irizpidearen izena")) +
        '<input id="session-criterion-' + index + '" data-criterion-id="' + esc(item.id) + '" value="' + esc(item.label) +
        '" maxlength="120" required autocomplete="off"></label><button type="button" class="btn secondary" data-remove-criterion="' + esc(item.id) +
        '" aria-label="' + esc(t("Irizpidea kendu")) + '"><span aria-hidden="true">×</span></button></div>';
    }).join("");
    editorCount();
  }
  function summary(session) {
    var items = criteria(session), values = scores(session), rated = items.filter(function (item) { return values[item.id] >= .5 && values[item.id] <= 5; });
    if (!items.length) return "";
    if (!rated.length) return t("Baloratu gabe");
    var average = rated.reduce(function (sum, item) { return sum + values[item.id]; }, 0) / rated.length;
    return t("Balorazioa: {value}/5 · {count}/{total}", { value: average.toLocaleString(I18n.locale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 }), count: rated.length, total: items.length });
  }
  function selectedScores() {
    var result = {};
    $("session-rating-fields").querySelectorAll("input:checked").forEach(function (input) { result[input.dataset.ratingCriterion] = Number(input.value); });
    return result;
  }
  function same(a, b) { return Object.keys(a).length === Object.keys(b).length && Object.keys(a).every(function (key) { return a[key] === b[key]; }); }
  function paint(field, value) {
    field.querySelectorAll(".session-rating-star").forEach(function (element) {
      var fill = Math.max(0, Math.min(1, value - Number(element.dataset.star) + 1)) * 100;
      element.classList.toggle("is-filled", fill === 100);
      element.classList.toggle("is-half", fill === 50);
      element.style.setProperty("--rating-fill", fill + "%");
    });
  }
  function update() {
    if (!active) return;
    var selected = selectedScores();
    $("session-rating-fields").querySelectorAll("fieldset").forEach(function (field) {
      var value = selected[field.dataset.criterion] || 0;
      paint(field, value);
      field.querySelector("[data-rating-value]").textContent = value ? t("{count}/5 izar", { count: ratingNumber(value) }) : t("Baloratu gabe");
    });
    $("session-rating-summary").textContent = summary({ balorazio_irizpideak: active.criteria, balorazio_puntuak: selected });
    $("session-rating-save").disabled = active.busy || same(selected, active.expected);
    $("session-rating-close").disabled = active.busy;
    $("session-rating-edit").disabled = active.busy;
    $("session-rating-reload").disabled = active.busy;
  }
  function metadata() {
    $("session-rating-name").textContent = active.session.helburu_taktikoa || t("Entrenamendua");
    $("session-rating-meta").textContent = [formatDay(active.session), active.session.lekua].filter(Boolean).join(" · ");
  }
  function render(session) {
    generation++;
    active = { team: teamId, id: Number(session.id_saio), token: token, session: session, criteria: criteria(session), expected: Object.assign({}, scores(session)), busy: false };
    metadata();
    $("session-rating-status").textContent = "";
    $("session-rating-reload").hidden = true;
    $("session-rating-form").hidden = !active.criteria.length;
    $("session-rating-empty-saved").hidden = Boolean(active.criteria.length);
    $("session-rating-fields").inert = false;
    renderFields(active.expected);
    update();
  }
  function renderFields(selected) {
    $("session-rating-fields").innerHTML = active.criteria.map(function (item) {
      var value = selected[item.id] || 0;
      return '<fieldset class="session-rating-row" data-criterion="' + esc(item.id) + '"><legend>' + esc(item.label) + '</legend><div class="session-rating-controls"><div class="session-rating-stars">' +
        [1, 2, 3, 4, 5].map(function (number) {
          return '<span class="session-rating-star" data-star="' + number + '">' +
            star.replace('<svg ', '<svg class="session-rating-outline" ') + star.replace('<svg ', '<svg class="session-rating-fill" ') +
            [number - .5, number].map(function (score, index) {
              var label = esc(t("{count}/5 izar", { count: ratingNumber(score) }));
              return '<label class="session-rating-hit" data-rating-side="' + index + '" data-rating-score="' + score + '" title="' + label + '"><input type="radio" name="rating-' +
                esc(item.id) + '" data-rating-criterion="' + esc(item.id) + '" value="' + score + '" aria-label="' + label + '"' +
                (score === value ? ' checked' : '') + '></label>';
            }).join("") + '</span>';
        }).join("") + '</div><button type="button" class="session-rating-clear" data-clear-rating="' + esc(item.id) + '">' + esc(t("Garbitu")) +
        '</button></div><small data-rating-value></small></fieldset>';
    }).join("");
  }
  function detail(session) {
    var hasCriteria = Boolean(criteria(session).length);
    $("saved-session-rate").hidden = !hasCriteria;
    $("saved-session-rate").dataset.rateSession = String(session.id_saio);
    $("saved-session-rating-summary").hidden = !hasCriteria;
    $("saved-session-rating-summary").textContent = summary(session);
  }
  function refreshList() {
    var expanded = Array.from(document.querySelectorAll("#sessions-list .session-options[open]")).map(function (item) {
      return item.closest("[data-session-card]").dataset.sessionCard;
    });
    renderSessions();
    expanded.forEach(function (id) {
      var options = document.querySelector('#sessions-list [data-session-card="' + id + '"] .session-options');
      if (options) options.open = true;
    });
  }
  function close(force, restoreFocus) {
    if (!force && active && (active.busy || (!same(selectedScores(), active.expected) && !confirm(t("Gorde gabeko balorazioa baztertu nahi duzu?"))))) return false;
    var state = active, target = opener;
    active = null; opener = null; generation++;
    if (dialog.open) dialog.close();
    if (restoreFocus !== false && state) {
      if (!target || !target.isConnected || !target.getClientRects().length) target = document.querySelector('section.on [data-rate-session="' + state.id + '"]');
      if (!target || !target.getClientRects().length) target = document.querySelector('section.on [data-view-session="' + state.id + '"]');
      if (target) target.focus({ preventScroll: true });
    }
    return true;
  }
  function open(id, trigger) {
    if (sessionEditorBusy || (active && active.busy)) return;
    var session = sessions.find(function (item) { return Number(item.id_saio) === Number(id); });
    if (!session) return notify(t("Ezin izan da entrenamendua aurkitu. Birkargatu zerrenda."), "error");
    if (!criteria(session).length) return;
    if (dialog.open && !close(false, false)) return;
    opener = trigger || document.activeElement;
    render(session); dialog.showModal();
    var first = $("session-rating-fields").querySelector("input:checked") || $("session-rating-fields").querySelector("input");
    if (first) first.focus({ preventScroll: true });
  }
  function current(state, version) { return active === state && generation === version && teamId === state.team && token === state.token; }
  $("session-rating-close").addEventListener("click", function () { close(); });
  dialog.addEventListener("cancel", function (event) { event.preventDefault(); close(); });
  dialog.addEventListener("close", function () { if (!dialog.open && active) { active = null; opener = null; generation++; } });
  dialog.addEventListener("click", function (event) {
    if (event.target !== dialog) return;
    var rect = dialog.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) close();
  });
  $("session-rating-edit").addEventListener("click", function () {
    var id = active && active.id;
    if (id && close()) openSessionEditor(id, false);
  });
  $("session-rating-add").addEventListener("click", function () {
    var items = editorCriteria(); if (items.length >= 20) return;
    items.push({ id: crypto.randomUUID(), label: "" }); setCriteria(items);
    $("session-rating-criteria").lastElementChild.querySelector("input").focus();
    $("session-form").dispatchEvent(new Event("input", { bubbles: true }));
  });
  $("session-rating-criteria").addEventListener("click", function (event) {
    var button = event.target.closest("[data-remove-criterion]"); if (!button) return;
    setCriteria(editorCriteria().filter(function (item) { return item.id !== button.dataset.removeCriterion; }));
    $("session-rating-add").focus();
    $("session-form").dispatchEvent(new Event("input", { bubbles: true }));
  });
  $("session-rating-criteria").addEventListener("invalid", function () { $("session-rating-settings").open = true; }, true);
  $("session-rating-fields").addEventListener("change", function () { $("session-rating-status").textContent = t("Gorde gabeko aldaketak"); update(); });
  $("session-rating-fields").addEventListener("pointerover", function (event) {
    var hit = event.target.closest("[data-rating-score]");
    if (hit && active && !active.busy && event.pointerType !== "touch") paint(hit.closest("fieldset"), Number(hit.dataset.ratingScore));
  });
  $("session-rating-fields").addEventListener("pointerout", function (event) {
    var stars = event.target.closest(".session-rating-stars");
    if (!stars || stars.contains(event.relatedTarget) || !active) return;
    var field = stars.closest("fieldset");
    paint(field, selectedScores()[field.dataset.criterion] || 0);
  });
  $("session-rating-fields").addEventListener("click", function (event) {
    var button = event.target.closest("[data-clear-rating]"); if (!button || !active || active.busy) return;
    button.closest("fieldset").querySelectorAll("input").forEach(function (input) { input.checked = false; });
    $("session-rating-status").textContent = t("Gorde gabeko aldaketak"); update();
  });
  $("session-rating-form").addEventListener("submit", async function (event) {
    event.preventDefault(); if (!active || active.busy || !dialog.open) return;
    var state = active, version = generation, selected = selectedScores();
    state.busy = true; $("session-rating-fields").inert = true; update();
    $("session-rating-status").textContent = t("Gordetzen...");
    try {
      var result = await request({ action: "pwa_rate_session", team_id: state.team, id: state.id,
        expected: { criteria: state.criteria, scores: state.expected }, scores: selected });
      if (!current(state, version)) return;
      tables.saioak = records("saioak").filter(function (row) { return Number(row.id_saio) !== state.id; }).concat([result.session]);
      sessions = records("saioak").slice().sort(function (a, b) { return String(b.data_ordua).localeCompare(String(a.data_ordua)); });
      refreshList();
      if (Number($("v-session-detail").dataset.sessionId) === state.id) detail(result.session);
      close(true); notify(t("Balorazioa gorde da"), "success");
    } catch (error) {
      if (current(state, version)) {
        $("session-rating-status").textContent = error.message;
        $("session-rating-reload").hidden = error.status !== 409;
      }
    } finally { if (current(state, version)) { state.busy = false; $("session-rating-fields").inert = false; update(); } }
  });
  $("session-rating-reload").addEventListener("click", async function () {
    if (!active || active.busy) return;
    if (!same(selectedScores(), active.expected) && !confirm(t("Gorde gabeko balorazioa baztertu nahi duzu?"))) return;
    var state = active, version = generation; state.busy = true; $("session-rating-fields").inert = true; update();
    try {
      var result = await request({ action: "pwa_get_session", team_id: state.team, id: state.id });
      if (!current(state, version)) return;
      cacheSessionSource(result); refreshList(); render(result.session);
      if (Number($("v-session-detail").dataset.sessionId) === state.id) detail(result.session);
    } catch (error) { if (current(state, version)) $("session-rating-status").textContent = error.message; }
    finally { if (current(state, version)) { state.busy = false; $("session-rating-fields").inert = false; update(); } }
  });
  window.addEventListener("languagechange", function () {
    var details = $("session-rating-settings"), open = details.open;
    setCriteria(editorCriteria()); details.open = open;
    if (active) {
      renderFields(selectedScores()); metadata(); update();
      if (active.busy) $("session-rating-status").textContent = t("Gordetzen...");
    }
  });
  window.SessionRatings = { criteria: editorCriteria, setCriteria: setCriteria, render: detail, summary: summary, open: open,
    reset: function () { close(true, false); } };
})();
