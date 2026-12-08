// Cloudflare Worker: API unter /api/*, alles andere sind die statischen Dateien aus public/
import { validateBooking, addDays } from "../public/shared.js";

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
  ]);
  schemaReady = true;
}

// Optionaler Vereins-PIN (Variable/Secret BUCHUNGS_PIN)
function pinError(request, env) {
  if (!env.BUCHUNGS_PIN) return null;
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
  const invalid = validateBooking(b);
  if (invalid) return json({ error: invalid }, 400);

  const weeks = Number(b.repeatWeeks ?? 1);
  const dates = Array.from({ length: weeks }, (_, i) => addDays(b.date, i * 7));
  const seriesId = weeks > 1 ? crypto.randomUUID() : null;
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
        if (m === "POST") return pinError(request, env) || createBooking(request, env);
      }
      const match = url.pathname.match(/^\/api\/bookings\/(\d+)$/);
      if (match && m === "DELETE") return pinError(request, env) || deleteBooking(Number(match[1]), url, env);
      return json({ error: "Nicht gefunden." }, 404);
    } catch (e) {
      return json({ error: "Serverfehler: " + e.message }, 500);
    }
  },
};
