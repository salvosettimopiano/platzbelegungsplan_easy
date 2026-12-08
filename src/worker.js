// Cloudflare Worker: API unter /api/*, alles andere sind die statischen Dateien aus public/
import { validateBooking, seriesDates } from "../public/shared.js";
import { TEAMS as DEFAULT_TEAMS } from "../public/config.js";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

// Tabelle beim ersten Aufruf automatisch anlegen (kein Terminal nötig)
let schemaReady = false;
async function ensureSchema(db) {
  if (schemaReady) return;
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS bookings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL, start TEXT NOT NULL, end TEXT NOT NULL,
      team TEXT NOT NULL, type TEXT NOT NULL, note TEXT, series_id TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')))`),
    db.prepare("CREATE INDEX IF NOT EXISTS idx_bookings_date ON bookings(date)"),
    db.prepare(`CREATE TABLE IF NOT EXISTS teams (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE COLLATE NOCASE,
      sort INTEGER NOT NULL DEFAULT 0)`),
  ]);
  // Beim allerersten Start die Mannschaften aus config.js übernehmen
  const { n } = await db.prepare("SELECT COUNT(*) AS n FROM teams").first();
  if (n === 0)
    await db.batch(DEFAULT_TEAMS.map((name, i) =>
      db.prepare("INSERT OR IGNORE INTO teams (name, sort) VALUES (?1, ?2)").bind(name, i)));
  schemaReady = true;
}

// ---------- Admin ----------
// Passwort kommt aus dem Cloudflare-Secret ADMIN_PASSWORD (nie im Code speichern!)
async function sha256(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, "0")).join("");
}
async function isAdmin(request, env) {
  const given = request.headers.get("x-admin");
  if (!env.ADMIN_PASSWORD || !given) return false;
  return (await sha256(given)) === (await sha256(String(env.ADMIN_PASSWORD)));
}
async function adminError(request, env) {
  if (!env.ADMIN_PASSWORD)
    return json({ error: "Der Admin-Bereich ist noch nicht eingerichtet (Secret ADMIN_PASSWORD fehlt in Cloudflare)." }, 503);
  if (await isAdmin(request, env)) return null;
  return json({ error: "Falsches Admin-Passwort." }, 401);
}

const teamNames = async (env) =>
  (await env.DB.prepare("SELECT name FROM teams ORDER BY sort, name").all()).results.map((r) => r.name);

async function listTeams(env) {
  const { results } = await env.DB.prepare("SELECT id, name, sort FROM teams ORDER BY sort, name").all();
  return json({ teams: results });
}
const cleanName = (v) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ") : "");

async function addTeam(request, env) {
  const name = cleanName((await request.json().catch(() => ({}))).name);
  if (!name || name.length > 60) return json({ error: "Bitte einen Namen (max. 60 Zeichen) eingeben." }, 400);
  if (await env.DB.prepare("SELECT 1 FROM teams WHERE name = ?1").bind(name).first())
    return json({ error: `„${name}“ gibt es schon.` }, 409);
  const { m } = await env.DB.prepare("SELECT COALESCE(MAX(sort), -1) + 1 AS m FROM teams").first();
  await env.DB.prepare("INSERT INTO teams (name, sort) VALUES (?1, ?2)").bind(name, m).run();
  return listTeams(env);
}

async function renameTeam(id, request, env) {
  const name = cleanName((await request.json().catch(() => ({}))).name);
  if (!name || name.length > 60) return json({ error: "Bitte einen Namen (max. 60 Zeichen) eingeben." }, 400);
  const old = await env.DB.prepare("SELECT name FROM teams WHERE id = ?1").bind(id).first();
  if (!old) return json({ error: "Mannschaft nicht gefunden." }, 404);
  if (await env.DB.prepare("SELECT 1 FROM teams WHERE name = ?1 AND id != ?2").bind(name, id).first())
    return json({ error: `„${name}“ gibt es schon.` }, 409);
  // Bestehende Buchungen werden mit umbenannt
  await env.DB.batch([
    env.DB.prepare("UPDATE teams SET name = ?1 WHERE id = ?2").bind(name, id),
    env.DB.prepare("UPDATE bookings SET team = ?1 WHERE team = ?2").bind(name, old.name),
  ]);
  return listTeams(env);
}

async function deleteTeam(id, env) {
  // Bereits gebuchte Termine bleiben im Kalender stehen
  await env.DB.prepare("DELETE FROM teams WHERE id = ?1").bind(id).run();
  return listTeams(env);
}

// Optionaler Vereins-PIN (Variable/Secret BUCHUNGS_PIN). Admins brauchen keinen PIN.
async function pinError(request, env) {
  if (!env.BUCHUNGS_PIN) return null;
  if (await isAdmin(request, env)) return null;
  if (request.headers.get("x-pin") === String(env.BUCHUNGS_PIN)) return null;
  return json({ error: "Falscher oder fehlender PIN." }, 401);
}

async function listBookings(url, env) {
  const from = url.searchParams.get("from");
  const to = url.searchParams.get("to");
  if (!DATE_RE.test(from || "") || !DATE_RE.test(to || ""))
    return json({ error: "Parameter from/to fehlen." }, 400);
  const { results } = await env.DB.prepare(
    "SELECT id, date, start, end, team, type, note, series_id, created_at FROM bookings WHERE date BETWEEN ?1 AND ?2 ORDER BY date, start, id"
  ).bind(from, to).all();
  return json({ bookings: results, pinRequired: Boolean(env.BUCHUNGS_PIN) });
}

async function createBooking(request, env) {
  let b;
  try { b = await request.json(); } catch { return json({ error: "Ungültige Anfrage." }, 400); }
  const invalid = validateBooking(b, { teams: await teamNames(env) });
  if (invalid) return json({ error: invalid }, 400);

  const dates = seriesDates(b.date, b.repeatUntil || null);
  const seriesId = dates.length > 1 ? crypto.randomUUID() : null;
  const note = b.note ? String(b.note).trim().slice(0, 200) : null;

  // Doppelbuchungen sind erlaubt. Wer zuerst bucht, steht zuerst.
  const created = [], overlaps = [];
  for (const date of dates) {
    const clash = await env.DB.prepare(
      "SELECT team, start, end FROM bookings WHERE date = ?1 AND start < ?3 AND end > ?2 ORDER BY id LIMIT 1"
    ).bind(date, b.start, b.end).first();
    if (clash) overlaps.push({ date, team: clash.team, start: clash.start, end: clash.end });
    const row = await env.DB.prepare(
      "INSERT INTO bookings (date, start, end, team, type, note, series_id) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7) RETURNING id"
    ).bind(date, b.start, b.end, b.team, b.type, note, seriesId).first();
    created.push({ id: row.id, date });
  }
  return json({ created, overlaps }, 201);
}

async function deleteBooking(id, url, env) {
  const row = await env.DB.prepare("SELECT id, date, series_id FROM bookings WHERE id = ?1").bind(id).first();
  if (!row) return json({ error: "Buchung nicht gefunden." }, 404);
  const res = url.searchParams.get("series") === "1" && row.series_id
    ? await env.DB.prepare("DELETE FROM bookings WHERE series_id = ?1 AND date >= ?2").bind(row.series_id, row.date).run()
    : await env.DB.prepare("DELETE FROM bookings WHERE id = ?1").bind(id).run();
  return json({ deleted: res.meta?.changes ?? 1 });
}

// ---------- Backup: Export / Import ----------
const COLS = ["id", "date", "start", "end", "team", "type", "note", "series_id", "created_at"];

async function exportData(url, env) {
  const { results } = await env.DB.prepare(
    `SELECT ${COLS.join(", ")} FROM bookings ORDER BY date, start, id`
  ).all();
  const stamp = new Date().toISOString().slice(0, 10);
  if (url.searchParams.get("format") === "csv") {
    const esc = (v) => (v == null ? "" : /[";\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
    const csv = "\uFEFF" + [COLS.join(";"), ...results.map((r) => COLS.map((c) => esc(r[c])).join(";"))].join("\r\n");
    return new Response(csv, {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="platzbelegung-${stamp}.csv"`,
      },
    });
  }
  return new Response(JSON.stringify({ app: "platzbelegungsplan", version: 1, exported_at: new Date().toISOString(), bookings: results }, null, 2), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "content-disposition": `attachment; filename="platzbelegung-backup-${stamp}.json"`,
    },
  });
}

async function importData(request, env) {
  let data;
  try { data = await request.json(); } catch { return json({ error: "Datei ist kein gültiges Backup (JSON)." }, 400); }
  const list = Array.isArray(data) ? data : data?.bookings;
  if (!Array.isArray(list)) return json({ error: "Im Backup wurden keine Buchungen gefunden." }, 400);
  const mode = new URL(request.url).searchParams.get("mode") === "replace" ? "replace" : "merge";

  const rows = [], invalid = [];
  for (const b of list) {
    const err = validateBooking({ ...b, repeatUntil: null }, { ignoreHours: true });
    if (err) { invalid.push({ date: b?.date, team: b?.team, error: err }); continue; }
    rows.push(b);
  }

  const stmts = [];
  if (mode === "replace") stmts.push(env.DB.prepare("DELETE FROM bookings"));
  let skipped = 0;
  for (const b of rows) {
    if (mode === "merge") {
      const dup = await env.DB.prepare(
        "SELECT 1 FROM bookings WHERE date=?1 AND start=?2 AND end=?3 AND team=?4 AND type=?5 LIMIT 1"
      ).bind(b.date, b.start, b.end, b.team, b.type).first();
      if (dup) { skipped++; continue; }
    }
    stmts.push(env.DB.prepare(
      "INSERT INTO bookings (date, start, end, team, type, note, series_id, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, COALESCE(?8, datetime('now')))"
    ).bind(b.date, b.start, b.end, b.team, b.type, b.note ?? null, b.series_id ?? null, b.created_at ?? null));
  }
  // batch() läuft als eine Transaktion: entweder alles oder nichts
  if (stmts.length) await env.DB.batch(stmts);
  return json({ mode, imported: stmts.length - (mode === "replace" ? 1 : 0), skipped, invalid });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    if (!env.DB) return json({ error: "Datenbank (D1) ist nicht verbunden." }, 500);

    try {
      await ensureSchema(env.DB);
      const m = request.method;
      if (url.pathname === "/api/bookings") {
        if (m === "GET") return listBookings(url, env);
        if (m === "POST") return (await pinError(request, env)) || createBooking(request, env);
      }
      if (url.pathname === "/api/export" && m === "GET") return (await adminError(request, env)) || exportData(url, env);
      if (url.pathname === "/api/import" && m === "POST") return (await adminError(request, env)) || importData(request, env);

      if (url.pathname === "/api/teams") {
        if (m === "GET") return listTeams(env);
        if (m === "POST") return (await adminError(request, env)) || addTeam(request, env);
      }
      const tm = url.pathname.match(/^\/api\/teams\/(\d+)$/);
      if (tm && m === "PUT") return (await adminError(request, env)) || renameTeam(Number(tm[1]), request, env);
      if (tm && m === "DELETE") return (await adminError(request, env)) || deleteTeam(Number(tm[1]), env);
      if (url.pathname === "/api/admin/login" && m === "POST") return (await adminError(request, env)) || json({ ok: true });

      const match = url.pathname.match(/^\/api\/bookings\/(\d+)$/);
      if (match && m === "DELETE") return (await pinError(request, env)) || deleteBooking(Number(match[1]), url, env);
      return json({ error: "Nicht gefunden." }, 404);
    } catch (e) {
      return json({ error: "Serverfehler: " + e.message }, 500);
    }
  },
};
