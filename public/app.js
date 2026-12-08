import { PLATZ_NAME, TYPES, SLOT_MINUTES, MAX_REPEAT_WEEKS, DEFAULT_VIEW } from "./config.js";
import { toMin, toTime, parseDate, addDays, isWeekend, hoursFor, seriesDates } from "./shared.js";

// ---------- Hilfen ----------
const $ = (s) => document.querySelector(s);
const el = (tag, props = {}, ...kids) => {
  const e = Object.assign(document.createElement(tag), props);
  for (const k of kids) if (k != null) e.append(k);
  return e;
};
// Raster im Kalender (Darstellung); gebucht werden kann im SLOT_MINUTES-Takt
const GRID = 30;
const TYPE = Object.fromEntries(TYPES.map((t) => [t.id, t]));
const WD_SHORT = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];
const WD_LONG = ["Sonntag", "Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag"];
const MONTHS = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];

const localToday = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const mondayOf = (s) => addDays(s, -((parseDate(s).getUTCDay() + 6) % 7));
const dayNum = (s) => parseDate(s).getUTCDate();
const wd = (s) => parseDate(s).getUTCDay();
const shortDate = (s) => `${dayNum(s)}.${parseDate(s).getUTCMonth() + 1}.`;
const longDate = (s) => `${WD_LONG[wd(s)]}, ${dayNum(s)}. ${MONTHS[parseDate(s).getUTCMonth()]}`;
const kw = (s) => {
  const d = parseDate(s);
  d.setUTCDate(d.getUTCDate() + 3 - ((d.getUTCDay() + 6) % 7));
  const w1 = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  return 1 + Math.round(((d - w1) / 864e5 - 3 + ((w1.getUTCDay() + 6) % 7)) / 7);
};
const hourLabel = (t) => (t.endsWith(":00") ? String(Number(t.slice(0, 2))) : t);

// ---------- Zustand ----------
const today = localToday();
const state = {
  selected: today,
  weekStart: mondayOf(today),
  view: localStorage.getItem("view") || (window.innerWidth >= 760 ? "week" : "day"),
  bookings: [],
  pinRequired: false,
  teams: [], // [{id, name}]
};
const adminPw = () => sessionStorage.getItem("adminPw") || "";
const authHeaders = (pin) => ({ "x-pin": pin || "", "x-admin": adminPw() });

async function loadTeams() {
  try {
    const r = await fetch("/api/teams");
    const d = await r.json();
    if (r.ok) { state.teams = d.teams; renderTeamChips(); }
  } catch {}
}

// ---------- Daten ----------
async function load() {
  const from = state.weekStart, to = addDays(from, 6);
  try {
    const r = await fetch(`/api/bookings?from=${from}&to=${to}`);
    const data = await r.json();
    if (!r.ok) throw new Error(data.error || "Fehler beim Laden");
    if (from !== state.weekStart) return; // inzwischen weitergeblättert
    state.bookings = data.bookings;
    state.pinRequired = data.pinRequired;
  } catch (e) {
    toast("⚠️ " + (e.message || "Keine Verbindung"));
  }
  render();
}
const bookingsOn = (date) => state.bookings.filter((b) => b.date === date);
// Reihenfolge: Buchungszeitpunkt, bei Gleichstand die ID
const earlier_ = (a, b) => (a.created_at || "") < (b.created_at || "") || ((a.created_at || "") === (b.created_at || "") && a.id < b.id);
const byOrder = (a, b) => (earlier_(a, b) ? -1 : earlier_(b, a) ? 1 : 0);
const overlap = (a, b) => a.start < b.end && b.start < a.end;
const bookedAt = (b) => {
  if (!b.created_at) return "";
  const d = new Date(b.created_at.replace(" ", "T") + "Z");
  return d.toLocaleString("de-DE", { day: "numeric", month: "numeric", year: "2-digit", hour: "2-digit", minute: "2-digit" });
};

// Doppelbuchungen: Reihenfolge (wer zuerst gebucht hat) und Spalten nebeneinander
function layoutDay(list) {
  const byId = [...list].sort(byOrder); // wer zuerst gebucht hat, steht vorne
  const info = new Map();
  for (const b of byId) {
    const earlier = byId.filter((o) => earlier_(o, b) && overlap(o, b));
    const used = new Set(earlier.map((o) => info.get(o.id).lane));
    let lane = 0;
    while (used.has(lane)) lane++;
    info.set(b.id, { lane, rank: earlier.length + 1, conflict: false, before: earlier });
  }
  // Gruppen überlappender Buchungen -> gemeinsame Spaltenanzahl
  const seen = new Set();
  for (const b of byId) {
    if (seen.has(b.id)) continue;
    const group = [b], stack = [b];
    seen.add(b.id);
    while (stack.length) {
      const x = stack.pop();
      for (const o of byId)
        if (!seen.has(o.id) && overlap(o, x)) { seen.add(o.id); group.push(o); stack.push(o); }
    }
    const lanes = Math.max(...group.map((g) => info.get(g.id).lane)) + 1;
    for (const g of group) Object.assign(info.get(g.id), { lanes, group, conflict: group.length > 1 });
  }
  return info;
}

// ---------- Darstellung ----------
function render() {
  document.querySelectorAll(".viewSwitch button").forEach((b) =>
    b.classList.toggle("active", b.dataset.view === state.view)
  );
  const ws = state.weekStart, we = addDays(ws, 6);
  const m1 = parseDate(ws).getUTCMonth(), m2 = parseDate(we).getUTCMonth(), y = parseDate(we).getUTCFullYear();
  // Monat ausgeschrieben, damit "1.2." nicht mit "1.12." verwechselt wird
  $("#weekLabel").textContent = m1 === m2
    ? `KW ${kw(ws)} · ${dayNum(ws)}.–${dayNum(we)}. ${MONTHS[m1]} ${y}`
    : `KW ${kw(ws)} · ${dayNum(ws)}. ${MONTHS[m1].slice(0, 3)}. – ${dayNum(we)}. ${MONTHS[m2].slice(0, 3)}. ${y}`;
  $("#todayBtn small").hidden = mondayOf(today) === ws;
  renderDayStrip();
  renderCalendar();
}

function renderDayStrip() {
  const strip = $("#dayStrip");
  strip.replaceChildren();
  for (let i = 0; i < 7; i++) {
    const d = addDays(state.weekStart, i);
    const dots = el("span", { className: "dots" });
    for (const b of bookingsOn(d).slice(0, 5))
      dots.append(el("i", { style: `background:${TYPE[b.type]?.color}` }));
    const btn = el(
      "button",
      {
        className: "dayChip" +
          (d === state.selected && state.view === "day" ? " sel" : "") +
          (d === today ? " today" : "") +
          (isWeekend(d) ? " we" : ""),
        onclick: () => { state.selected = d; setView("day"); },
      },
      el("small", { textContent: WD_SHORT[wd(d)] }),
      el("b", { textContent: dayNum(d) }),
      dots
    );
    strip.append(btn);
  }
}

function renderCalendar() {
  if (state.view === "list") return renderList();
  const dates = state.view === "day"
    ? [state.selected]
    : Array.from({ length: 7 }, (_, i) => addDays(state.weekStart, i));

  $("#dayTitle").textContent = state.view === "day"
    ? `${longDate(state.selected)} · ${hoursFor(state.selected).from}–${hoursFor(state.selected).to} Uhr`
    : "Wochenübersicht";

  const openFrom = Math.min(...dates.map((d) => toMin(hoursFor(d).from)));
  const openTo = Math.max(...dates.map((d) => toMin(hoursFor(d).to)));
  // Standard: 16–21 Uhr; frühere/spätere Buchungen erweitern den Ausschnitt
  const shown = state.bookings.filter((b) => dates.includes(b.date));
  let start = Math.min(toMin(DEFAULT_VIEW.from), ...shown.map((b) => toMin(b.start)));
  let end = Math.max(toMin(DEFAULT_VIEW.to), ...shown.map((b) => toMin(b.end)));
  if (state.fullDay) { start = openFrom; end = openTo; }
  start = Math.max(openFrom, Math.floor(start / 60) * 60);
  end = Math.min(openTo, Math.ceil(end / 60) * 60);
  const canExpand = start > openFrom || end < openTo;
  const tg = $("#rangeToggle");
  tg.hidden = !canExpand && !state.fullDay;
  tg.textContent = state.fullDay
    ? `↕️ Nur ${DEFAULT_VIEW.from.slice(0, 2)}–${DEFAULT_VIEW.to.slice(0, 2)} Uhr anzeigen`
    : `↕️ Ganzen Tag anzeigen (${toTime(openFrom).slice(0, 2)}–${toTime(openTo).slice(0, 2)} Uhr)`;
  const slots = (end - start) / GRID;
  const cal = $("#calendar");
  cal.className = "calendar " + state.view;
  cal.style.setProperty("--slots", slots);
  cal.style.setProperty("--cols", dates.length);
  cal.replaceChildren();

  // Kopfzeile (nur Wochenansicht)
  if (state.view === "week") {
    cal.append(el("div", { className: "corner" }));
    for (const d of dates)
      cal.append(
        el("button", {
          className: "colHead" + (d === today ? " today" : "") + (isWeekend(d) ? " we" : ""),
          innerHTML: `<small>${WD_SHORT[wd(d)]}</small><b>${dayNum(d)}</b>`,
          onclick: () => { state.selected = d; setView("day"); },
        })
      );
  }

  // Zeitspalte
  const times = el("div", { className: "times" });
  for (let m = start; m <= end; m += 60)
    times.append(el("span", { textContent: hourLabel(toTime(m)), style: `top:calc(${(m - start) / GRID} * var(--slot))` }));
  cal.append(times);

  // Tagesspalten
  for (const d of dates) {
    const col = el("div", { className: "col" + (d === today ? " today" : "") });
    const { from, to } = hoursFor(d);
    const f = Math.max(toMin(from), start), t = Math.min(toMin(to), end);
    const pos = (a, b) => `top:calc(${(a - start) / GRID} * var(--slot));height:calc(${(b - a) / GRID} * var(--slot))`;

    // Gesperrte Zeiten
    if (f > start) col.append(el("div", { className: "closed", style: pos(start, f) }));
    if (t < end) col.append(el("div", { className: "closed", style: pos(t, end) }));

    // Stundenlinien
    for (let m = start + 60; m < end; m += 60)
      col.append(el("div", { className: "hourLine", style: `top:calc(${(m - start) / GRID} * var(--slot))` }));

    const list = bookingsOn(d);
    const busy = (m) => list.some((b) => toMin(b.start) <= m && toMin(b.end) > m);

    // Freie Slots
    for (let m = f; m < t; m += GRID) {
      // erste freie Startzeit innerhalb dieses Kästchens (z. B. 17:15)
      let free = null;
      for (let x = m; x < m + GRID; x += SLOT_MINUTES) if (!busy(x)) { free = x; break; }
      if (free == null) continue;
      col.append(
        el("button", {
          className: "free",
          style: pos(free, m + GRID),
          ariaLabel: `${toTime(free)} frei – buchen`,
          innerHTML: state.view === "day" ? `<span>＋ ${toTime(free)}</span>` : "<span>＋</span>",
          onclick: () => openBook(d, toTime(free)),
        })
      );
    }

    // Buchungen
    const lay = layoutDay(list);
    for (const b of list) {
      const ty = TYPE[b.type] || { color: "#64748b", label: b.type, icon: "" };
      const s = toMin(b.start), e = toMin(b.end);
      const L = lay.get(b.id);
      // Wochenansicht: Doppelbuchungen zusammengefasst (Erstbucher + "+N"), Tippen öffnet den Tag
      if (state.view === "week" && L.conflict) {
        if (L.group.some((o) => earlier_(o, b))) continue; // nur einmal pro Gruppe
        const gs = Math.min(...L.group.map((o) => toMin(o.start)));
        const ge = Math.max(...L.group.map((o) => toMin(o.end)));
        const others = L.group.length - 1;
        col.append(el("button", {
          className: "booking double" + ((ge - gs) / GRID < 2 ? " small" : ""),
          style: `${pos(gs, ge)};--c:${ty.color}`,
          onclick: () => { state.selected = d; setView("day"); },
        }, el("b", {}, el("span", { className: "rank", textContent: L.rank }), b.team),
           others ? el("span", { className: "more", textContent: `+${others}` }) : null));
        continue;
      }
      const small = (e - s) / GRID < 2;
      col.append(
        el(
          "button",
          {
            className: "booking" + (small ? " small" : "") + (L.conflict ? " double" : "") + (L.rank > 1 ? " later" : ""),
            style: `${pos(s, e)};--c:${ty.color};left:calc(${L.lane} * 100% / ${L.lanes} + 2px);right:auto;width:calc(100% / ${L.lanes} - 4px)`,
            title: L.conflict ? `${L.rank}. Buchung` : "",
            onclick: () => openDetail(b, L),
          },
          el("b", {}, L.conflict ? el("span", { className: "rank", textContent: L.rank }) : null, b.team),
          el("span", { className: "bType", textContent: `${ty.icon} ${ty.label}` }),
          el("span", { className: "bTime", textContent: `${b.start}–${b.end}` }),
          b.note && state.view === "day" ? el("span", { className: "bNote", textContent: b.note }) : null
        )
      );
    }
    cal.append(col);
  }

  // Legende
  const lg = $("#legend");
  lg.replaceChildren(
    ...TYPES.map((t) => el("span", { innerHTML: `<i style="background:${t.color}"></i>${t.label}` })),
  );
  // Graue Flächen nur erklären, wenn es welche gibt
  if (document.querySelector("#calendar .closed"))
    lg.append(el("span", { innerHTML: `<i class="closedSwatch"></i>geschlossen` }));
}

// ---------- Listenansicht ----------
function renderList() {
  $("#rangeToggle").hidden = true;
  $("#dayTitle").textContent = "Alle Buchungen dieser Woche";
  const cal = $("#calendar");
  cal.className = "calendar list";
  cal.replaceChildren();
  for (let i = 0; i < 7; i++) {
    const d = addDays(state.weekStart, i);
    const list = bookingsOn(d).sort((a, b) => a.start.localeCompare(b.start) || byOrder(a, b));
    const lay = layoutDay(list);
    const day = el("section", { className: "listDay" + (d === today ? " today" : "") },
      el("h3", { textContent: longDate(d) + (d === today ? " · heute" : "") }));
    if (!list.length) day.append(el("p", { className: "muted empty", textContent: "Keine Buchungen" }));
    for (const b of list) {
      const ty = TYPE[b.type] || { color: "#64748b", label: b.type, icon: "" };
      const L = lay.get(b.id);
      day.append(el("button", { className: "listItem", style: `--c:${ty.color}`, onclick: () => openDetail(b, L) },
        el("span", { className: "lTime", textContent: `${b.start}–${b.end}` }),
        el("span", { className: "lMain" },
          el("b", {}, L.conflict ? el("span", { className: "rank", textContent: L.rank }) : null, b.team),
          el("small", { textContent: `${ty.icon} ${ty.label}${b.series_id ? " · 🔁" : ""}${b.note ? " · " + b.note : ""}` }))));
    }
    day.append(el("button", { className: "linkBtn addHere", textContent: "＋ an diesem Tag buchen", onclick: () => openBook(d, DEFAULT_VIEW.from) }));
    cal.append(day);
  }
  const lg = $("#legend");
  lg.replaceChildren(...TYPES.map((t) => el("span", { innerHTML: `<i style="background:${t.color}"></i>${t.label}` })));
}

function setView(v) {
  state.view = v;
  localStorage.setItem("view", v);
  if (v === "day" && mondayOf(state.selected) !== state.weekStart) state.selected = state.weekStart;
  window.scrollTo({ top: 0 });
  render();
}

function goWeek(delta) {
  state.weekStart = addDays(state.weekStart, delta * 7);
  state.selected = mondayOf(today) === state.weekStart ? today : state.weekStart;
  state.bookings = [];
  render();
  load();
}

// ---------- Buchen ----------
const bookDialog = $("#bookDialog");
const form = {
  date: $("#fDate"), start: $("#fStart"), end: $("#fEnd"),
  repeat: $("#fRepeat"), until: $("#fUntil"), note: $("#fNote"), pin: $("#fPin"),
};

function renderTeamChips() {
  const tc = $("#teamChips");
  const checked = document.querySelector('input[name="team"]:checked')?.value;
  tc.replaceChildren(...state.teams.map((t) =>
    el("label", { className: "chip" },
      el("input", { type: "radio", name: "team", value: t.name, checked: t.name === checked }),
      el("span", { textContent: t.name }))));
}

function buildFormStatics() {
  const yc = $("#typeChips");
  for (const t of TYPES)
    yc.append(el("label", { className: "typeChip", style: `--c:${t.color}` },
      el("input", { type: "radio", name: "type", value: t.id, required: true }),
      el("span", { textContent: `${t.icon} ${t.label}` })));
}

// Wiederholung: "bis"-Datum ist Pflicht, sobald wiederholt wird
function updateRepeat() {
  const on = form.repeat.checked;
  $("#untilRow").hidden = !on;
  form.until.required = on;
  const d = form.date.value;
  if (!d) return;
  form.until.min = addDays(d, 7);
  form.until.max = addDays(d, (MAX_REPEAT_WEEKS - 1) * 7);
  const info = $("#untilInfo");
  if (on && form.until.value && form.until.value >= form.until.min) {
    const n = seriesDates(d, form.until.value).length;
    info.textContent = `= ${n} Termine, jeden ${WD_LONG[wd(d)]} bis ${shortDate(seriesDates(d, form.until.value).at(-1))}`;
  } else info.textContent = on ? "Bitte Enddatum wählen." : "";
}
form.repeat.addEventListener("change", updateRepeat);
form.until.addEventListener("change", updateRepeat);

function fillTimes(keepStart, keepEnd) {
  const d = form.date.value;
  if (!d) return;
  const { from, to } = hoursFor(d);
  const f = toMin(from), t = toMin(to);
  form.start.replaceChildren();
  for (let m = f; m < t; m += SLOT_MINUTES) form.start.append(el("option", { value: toTime(m), textContent: toTime(m) }));
  form.start.value = keepStart && toMin(keepStart) >= f && toMin(keepStart) < t ? keepStart : from;
  fillEnd(keepEnd);
}

function fillEnd(keepEnd) {
  const d = form.date.value;
  const t = toMin(hoursFor(d).to);
  const s = toMin(form.start.value);
  form.end.replaceChildren();
  for (let m = s + SLOT_MINUTES; m <= t; m += SLOT_MINUTES) form.end.append(el("option", { value: toTime(m), textContent: toTime(m) }));
  // Vorschlag: 90 Minuten oder bis zur nächsten Buchung
  const next = bookingsOn(d).map((b) => toMin(b.start)).filter((m) => m > s).sort((a, b) => a - b)[0];
  const def = Math.min(s + 90, t, next ?? Infinity);
  form.end.value = keepEnd && toMin(keepEnd) > s && toMin(keepEnd) <= t ? keepEnd : toTime(def);
}

function openBook(date = state.selected, start, end) {
  $("#formError").hidden = true;
  form.date.value = date;
  fillTimes(start, end);
  form.repeat.checked = false;
  form.until.value = "";
  updateRepeat();
  form.note.value = "";
  const lastTeam = localStorage.getItem("team");
  document.querySelectorAll('input[name="team"]').forEach((i) => (i.checked = i.value === lastTeam));
  document.querySelectorAll('input[name="type"]').forEach((i) => (i.checked = i.value === TYPES[0].id)); // Standard: Training
  $("#pinRow").hidden = !state.pinRequired;
  form.pin.value = localStorage.getItem("pin") || "";
  checkOverlap();
  bookDialog.showModal();
}

function checkOverlap() {
  const w = $("#overlapWarn");
  const probe = { start: form.start.value, end: form.end.value };
  const hits = bookingsOn(form.date.value).filter((b) => overlap(b, probe)).sort(byOrder);
  if (!hits.length) { w.hidden = true; return; }
  w.replaceChildren(
    el("b", { textContent: "⚠️ Zu dieser Zeit ist schon gebucht:" }),
    ...hits.map((b, i) => el("span", { textContent: `${i + 1}. ${b.team} (${b.start}–${b.end}, ${TYPE[b.type]?.label || b.type})` })),
    el("span", { className: "muted", textContent: `Du kannst trotzdem buchen – du stehst dann an Stelle ${hits.length + 1}.` })
  );
  w.hidden = false;
}
form.date.addEventListener("change", () => { fillTimes(form.start.value, form.end.value); updateRepeat(); checkOverlap(); });
form.start.addEventListener("change", () => { fillEnd(form.end.value); checkOverlap(); });
form.end.addEventListener("change", checkOverlap);

$("#bookForm").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const fd = new FormData(ev.target);
  const showErr = (m) => { const p = $("#formError"); p.textContent = m; p.hidden = false; };
  if (!fd.get("team")) return showErr("Bitte eine Mannschaft wählen.");
  if (!fd.get("type")) return showErr("Bitte auswählen, was gebucht wird.");
  if (form.repeat.checked && !form.until.value) return showErr("Bitte angeben, bis wann wiederholt wird.");
  const body = {
    date: form.date.value, start: form.start.value, end: form.end.value,
    team: fd.get("team"), type: fd.get("type"),
    note: form.note.value.trim(), repeatUntil: form.repeat.checked ? form.until.value : null,
  };
  const btn = $("#submitBtn");
  btn.disabled = true;
  try {
    const r = await fetch("/api/bookings", {
      method: "POST",
      headers: { "content-type": "application/json", ...authHeaders(form.pin.value) },
      body: JSON.stringify(body),
    });
    const data = await r.json();
    if (!r.ok) return showErr(data.error || "Buchen fehlgeschlagen.");
    localStorage.setItem("team", body.team);
    if (form.pin.value) localStorage.setItem("pin", form.pin.value);
    bookDialog.close();
    let msg = data.created.length > 1 ? `✅ ${data.created.length} Termine gebucht` : "✅ Gebucht";
    if (data.overlaps?.length)
      msg += ` · Achtung: ${data.overlaps.length === 1 && data.created.length === 1
        ? `${data.overlaps[0].team} hat zuerst gebucht`
        : `an ${data.overlaps.length} Tag(en) war schon jemand vor dir`}`;
    toast(msg);
    state.selected = body.date;
    state.weekStart = mondayOf(body.date);
    load();
  } catch {
    showErr("Keine Verbindung. Bitte nochmal versuchen.");
  } finally {
    btn.disabled = false;
  }
});

// ---------- Details / Löschen ----------
const detailDialog = $("#detailDialog");
let current = null;

function openDetail(b, L = layoutDay(bookingsOn(b.date)).get(b.id)) {
  current = b;
  const ty = TYPE[b.type] || { label: b.type, color: "#64748b", icon: "" };
  $("#dTeam").textContent = b.team;
  $("#dBody").replaceChildren(...[
    el("p", { className: "typeBadge", style: `--c:${ty.color}`, textContent: `${ty.icon} ${ty.label}` }),
    el("p", { innerHTML: `📅 ${longDate(b.date)}` }),
    el("p", { innerHTML: `🕒 ${b.start} – ${b.end} Uhr` }),
    b.series_id ? el("p", { textContent: "🔁 Wöchentlicher Termin" }) : null,
    b.note ? el("p", { textContent: `📝 ${b.note}` }) : null,
    b.created_at ? el("p", { className: "muted", textContent: `Gebucht am ${bookedAt(b)}` }) : null,
    L?.conflict
      ? el("div", { className: L.rank === 1 ? "order first" : "order" },
          el("b", { textContent: L.rank === 1 ? "🥇 Zuerst gebucht" : `Doppelbuchung – ${L.rank}. in der Reihenfolge` }),
          ...[...L.before, b, ...bookingsOn(b.date).filter((o) => earlier_(b, o) && overlap(o, b))]
            .sort(byOrder)
            .map((o, i) => el("span", { className: o.id === b.id ? "me" : "",
              textContent: `${i + 1}. ${o.team} · ${o.start}–${o.end} · gebucht ${bookedAt(o)}` })))
      : null
  ].filter(Boolean));
  $("#delSeries").hidden = !b.series_id;
  $("#dPinRow").hidden = !state.pinRequired;
  $("#dPin").value = localStorage.getItem("pin") || "";
  $("#dError").hidden = true;
  detailDialog.showModal();
}

async function del(series) {
  if (!current) return;
  const q = series ? "?series=1" : "";
  const label = series ? "diesen und alle folgenden Termine" : "diese Buchung";
  if (!confirm(`Wirklich ${label} löschen?`)) return;
  try {
    const r = await fetch(`/api/bookings/${current.id}${q}`, { method: "DELETE", headers: authHeaders($("#dPin").value) });
    const data = await r.json();
    if (!r.ok) { const p = $("#dError"); p.textContent = data.error || "Löschen fehlgeschlagen."; p.hidden = false; return; }
    if ($("#dPin").value) localStorage.setItem("pin", $("#dPin").value);
    detailDialog.close();
    toast(data.deleted > 1 ? `🗑️ ${data.deleted} Termine gelöscht` : "🗑️ Gelöscht");
    load();
  } catch {
    toast("⚠️ Keine Verbindung");
  }
}
$("#delOne").onclick = () => del(false);
$("#alsoBook").onclick = () => { detailDialog.close(); openBook(current.date, current.start, current.end); };
$("#delSeries").onclick = () => del(true);

// ---------- Daten sichern (nur Admin) ----------
async function download(format) {
  try {
    const r = await fetch(`/api/export?format=${format}`, { headers: authHeaders() });
    if (!r.ok) return adminMsg((await r.json()).error || "Export fehlgeschlagen.", true);
    const blob = await r.blob();
    const name = (r.headers.get("content-disposition") || "").match(/filename="([^"]+)"/)?.[1] || `platzbelegung.${format}`;
    const a = el("a", { href: URL.createObjectURL(blob), download: name });
    document.body.append(a); a.click(); a.remove();
    adminMsg(`✅ ${name} wurde heruntergeladen.`);
  } catch { adminMsg("Keine Verbindung.", true); }
}
$("#expJson").onclick = () => download("json");
$("#expCsv").onclick = () => download("csv");
// ---------- Admin-Bereich ----------
const adminDialog = $("#adminDialog");
const adminMsg = (m, err) => { const p = $("#aMsg"); p.textContent = m; p.className = err ? "error" : "okMsg"; p.hidden = !m; };
async function adminFetch(url, opts = {}) {
  const r = await fetch(url, { ...opts, headers: { "content-type": "application/json", "x-admin": adminPw(), ...(opts.headers || {}) } });
  const d = await r.json().catch(() => ({}));
  if (r.status === 401) { sessionStorage.removeItem("adminPw"); showAdmin(); }
  if (!r.ok) throw new Error(d.error || "Fehler");
  return d;
}
function showAdmin() {
  const logged = Boolean(adminPw());
  $("#aLogin").hidden = logged;
  $("#aPanel").hidden = !logged;
  if (logged) renderAdminTeams();
}
function renderAdminTeams() {
  $("#aTeams").replaceChildren(...state.teams.map((t) => {
    const input = el("input", { type: "text", value: t.name, maxLength: 60, ariaLabel: "Name" });
    const save = el("button", { type: "button", className: "mini", textContent: "💾", title: "Speichern", onclick: async () => {
      try { const d = await adminFetch(`/api/teams/${t.id}`, { method: "PUT", body: JSON.stringify({ name: input.value }) });
        state.teams = d.teams; renderTeamChips(); renderAdminTeams(); adminMsg(`✅ Umbenannt in „${input.value.trim()}“ (auch in allen Buchungen).`); load();
      } catch (e) { adminMsg(e.message, true); }
    } });
    const del = el("button", { type: "button", className: "mini danger", textContent: "🗑️", title: "Löschen", onclick: async () => {
      if (!confirm(`Mannschaft „${t.name}“ löschen? Bereits gebuchte Termine bleiben stehen.`)) return;
      try { const d = await adminFetch(`/api/teams/${t.id}`, { method: "DELETE" });
        state.teams = d.teams; renderTeamChips(); renderAdminTeams(); adminMsg(`🗑️ „${t.name}“ gelöscht.`);
      } catch (e) { adminMsg(e.message, true); }
    } });
    input.addEventListener("input", () => save.classList.toggle("dirty", input.value.trim() !== t.name));
    return el("div", { className: "teamRow" }, input, save, del);
  }));
}
$("#adminBtn").onclick = () => { adminMsg(""); $("#aPw").value = ""; $("#aFile").value = ""; showAdmin(); adminDialog.showModal(); };
$("#aLoginBtn").onclick = async () => {
  sessionStorage.setItem("adminPw", $("#aPw").value);
  try { await adminFetch("/api/admin/login", { method: "POST" }); adminMsg(""); showAdmin(); }
  catch (e) { sessionStorage.removeItem("adminPw"); adminMsg(e.message, true); }
};
$("#aPw").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); $("#aLoginBtn").click(); } });
$("#aLogout").onclick = () => { sessionStorage.removeItem("adminPw"); adminMsg(""); showAdmin(); };
$("#aAddBtn").onclick = async () => {
  const name = $("#aNew").value;
  try { const d = await adminFetch("/api/teams", { method: "POST", body: JSON.stringify({ name }) });
    state.teams = d.teams; renderTeamChips(); renderAdminTeams(); $("#aNew").value = ""; adminMsg(`✅ „${name.trim()}“ hinzugefügt.`);
  } catch (e) { adminMsg(e.message, true); }
};
$("#aNew").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); $("#aAddBtn").click(); } });
$("#impBtn").onclick = async () => {
  const file = $("#aFile").files[0];
  if (!file) return adminMsg("Bitte zuerst eine Backup-Datei (.json) auswählen.", true);
  const mode = $("#aMode").value;
  if (mode === "replace" && !confirm("Achtung: Alle aktuellen Buchungen werden durch das Backup ersetzt. Fortfahren?")) return;
  try {
    const d = await adminFetch(`/api/import?mode=${mode}`, { method: "POST", body: await file.text() });
    adminMsg(`✅ ${d.imported} Buchungen eingespielt` + (d.skipped ? `, ${d.skipped} waren schon vorhanden` : "") + (d.invalid?.length ? `, ${d.invalid.length} ungültig übersprungen` : "") + ".");
    load();
  } catch (e) { adminMsg(e.message, true); }
};

// ---------- Allgemein ----------
let toastTimer;
function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 3500);
}

document.querySelectorAll("[data-close]").forEach((b) => (b.onclick = () => b.closest("dialog").close()));
document.querySelectorAll("dialog").forEach((d) =>
  d.addEventListener("click", (e) => { if (e.target === d) d.close(); })
);
document.querySelectorAll(".viewSwitch button").forEach((b) => (b.onclick = () => setView(b.dataset.view)));
$("#rangeToggle").onclick = () => { state.fullDay = !state.fullDay; render(); };
$("#prevWeek").onclick = () => goWeek(-1);
$("#nextWeek").onclick = () => goWeek(1);
$("#todayBtn").onclick = () => { state.weekStart = mondayOf(today); state.selected = today; load(); render(); };
$("#fab").onclick = () => openBook(state.view === "day" ? state.selected : (mondayOf(today) === state.weekStart ? today : state.weekStart));

// Wischen zwischen Tagen / Wochen
let touchX = null;
$("main").addEventListener("touchstart", (e) => (touchX = e.touches[0].clientX), { passive: true });
$("main").addEventListener("touchend", (e) => {
  if (touchX == null) return;
  const dx = e.changedTouches[0].clientX - touchX;
  touchX = null;
  if (Math.abs(dx) < 70) return;
  const dir = dx < 0 ? 1 : -1;
  if (state.view === "week") return goWeek(dir);
  const next = addDays(state.selected, dir);
  if (mondayOf(next) !== state.weekStart) { state.weekStart = mondayOf(next); state.selected = next; state.bookings = []; render(); load(); }
  else { state.selected = next; render(); }
});

// Automatisch aktualisieren
document.addEventListener("visibilitychange", () => { if (!document.hidden) load(); });
setInterval(() => { if (!document.hidden) load(); }, 60_000);

$("#platzName").textContent = PLATZ_NAME;
buildFormStatics();
render();
load();
loadTeams();
