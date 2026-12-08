import { json, checkPin, requireDb } from "../_util.js";

// DELETE /api/bookings/:id            -> löscht eine Buchung
// DELETE /api/bookings/:id?series=1   -> löscht diese und alle folgenden Termine der Serie
export async function onRequestDelete({ request, env, params }) {
  const err = requireDb(env) || checkPin(request, env);
  if (err) return err;

  const id = Number(params.id);
  if (!Number.isInteger(id)) return json({ error: "Ungültige ID." }, 400);

  const row = await env.DB.prepare("SELECT id, date, series_id FROM bookings WHERE id = ?1")
    .bind(id)
    .first();
  if (!row) return json({ error: "Buchung nicht gefunden." }, 404);

  const series = new URL(request.url).searchParams.get("series") === "1";
  let res;
  if (series && row.series_id) {
    res = await env.DB.prepare("DELETE FROM bookings WHERE series_id = ?1 AND date >= ?2")
      .bind(row.series_id, row.date)
      .run();
  } else {
    res = await env.DB.prepare("DELETE FROM bookings WHERE id = ?1").bind(id).run();
  }
  return json({ deleted: res.meta?.changes ?? 1 });
}
