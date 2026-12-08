import { json, checkPin, requireDb } from "./_util.js";
import { validateBooking, addDays } from "../../public/shared.js";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// GET /api/bookings?from=YYYY-MM-DD&to=YYYY-MM-DD
export async function onRequestGet({ request, env }) {
  const err = requireDb(env);
  if (err) return err;
  const url = new URL(request.url);
  const from = url.searchParams.get("from");
  const to = url.searchParams.get("to");
  if (!DATE_RE.test(from || "") || !DATE_RE.test(to || ""))
    return json({ error: "Parameter from/to fehlen." }, 400);
  const { results } = await env.DB.prepare(
    "SELECT id, date, start, end, team, type, note, series_id, created_at FROM bookings WHERE date BETWEEN ?1 AND ?2 ORDER BY date, start, id"
  )
    .bind(from, to)
    .all();
  return json({ bookings: results, pinRequired: Boolean(env.BUCHUNGS_PIN) });
}

// POST /api/bookings  { date, start, end, team, type, note?, repeatWeeks? }
export async function onRequestPost({ request, env }) {
  const err = requireDb(env) || checkPin(request, env);
  if (err) return err;

  let b;
  try {
    b = await request.json();
  } catch {
    return json({ error: "Ungültige Anfrage." }, 400);
  }
  const invalid = validateBooking(b);
  if (invalid) return json({ error: invalid }, 400);

  const weeks = Number(b.repeatWeeks ?? 1);
  const dates = Array.from({ length: weeks }, (_, i) => addDays(b.date, i * 7));
  const seriesId = weeks > 1 ? crypto.randomUUID() : null;
  const note = b.note ? String(b.note).trim().slice(0, 200) : null;

  // Doppelbuchungen sind erlaubt. Wer zuerst bucht, steht zuerst (Reihenfolge nach Buchungszeit).
  const created = [];
  const overlaps = [];
  for (const date of dates) {
    const clash = await env.DB.prepare(
      "SELECT team, start, end FROM bookings WHERE date = ?1 AND start < ?3 AND end > ?2 ORDER BY id LIMIT 1"
    )
      .bind(date, b.start, b.end)
      .first();
    if (clash) overlaps.push({ date, team: clash.team, start: clash.start, end: clash.end });
    const row = await env.DB.prepare(
      "INSERT INTO bookings (date, start, end, team, type, note, series_id) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7) RETURNING id"
    )
      .bind(date, b.start, b.end, b.team, b.type, note, seriesId)
      .first();
    created.push({ id: row.id, date });
  }
  return json({ created, overlaps }, 201);
}
