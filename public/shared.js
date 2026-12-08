// Gemeinsame Hilfsfunktionen für App (Browser) und API (Cloudflare)
import { HOURS, SLOT_MINUTES, TEAMS, TYPES, MAX_REPEAT_WEEKS } from "./config.js";

export const toMin = (t) => {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
};
export const toTime = (min) =>
  `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

// "YYYY-MM-DD" -> Date (lokal, 12 Uhr mittags, um Zeitzonen-Probleme zu vermeiden)
export const parseDate = (s) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12));
};
export const fmtDate = (d) => d.toISOString().slice(0, 10);
export const addDays = (s, n) => {
  const d = parseDate(s);
  d.setUTCDate(d.getUTCDate() + n);
  return fmtDate(d);
};
export const isWeekend = (s) => {
  const wd = parseDate(s).getUTCDay();
  return wd === 0 || wd === 6;
};
export const hoursFor = (s) => (isWeekend(s) ? HOURS.weekend : HOURS.weekday);

// Prüft eine Buchung. Gibt eine Fehlermeldung zurück oder null.
export function validateBooking(b, { ignoreHours = false } = {}) {
  if (!b || typeof b !== "object") return "Ungültige Anfrage.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(b.date || "")) return "Ungültiges Datum.";
  if (!/^\d{2}:\d{2}$/.test(b.start || "") || !/^\d{2}:\d{2}$/.test(b.end || ""))
    return "Ungültige Uhrzeit.";
  if (ignoreHours ? !(typeof b.team === "string" && b.team.trim() && b.team.length <= 60) : !TEAMS.includes(b.team))
    return "Bitte eine Mannschaft wählen.";
  if (!TYPES.some((t) => t.id === b.type)) return "Bitte eine Buchungsart wählen.";
  const { from, to } = hoursFor(b.date);
  const s = toMin(b.start), e = toMin(b.end);
  if (s % SLOT_MINUTES || e % SLOT_MINUTES) return "Uhrzeit passt nicht ins Raster.";
  if (e <= s) return "Ende muss nach dem Beginn liegen.";
  if (!ignoreHours && (s < toMin(from) || e > toMin(to)))
    return `An diesem Tag kann nur zwischen ${from} und ${to} Uhr gebucht werden.`;
  if (b.note && String(b.note).length > 200) return "Notiz ist zu lang (max. 200 Zeichen).";
  const r = Number(b.repeatWeeks ?? 1);
  if (!Number.isInteger(r) || r < 1 || r > MAX_REPEAT_WEEKS) return "Ungültige Wiederholung.";
  return null;
}
