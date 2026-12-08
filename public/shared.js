// Gemeinsame Hilfsfunktionen für App (Browser) und API (Cloudflare)
import { HOURS, SLOT_MINUTES, TYPES, MAX_REPEAT_WEEKS } from "./config.js";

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
// Alle Termine einer wöchentlichen Serie vom Startdatum bis einschließlich "bis"-Datum
export function seriesDates(date, until) {
  const out = [date];
  if (!until) return out;
  for (let d = addDays(date, 7); d <= until; d = addDays(d, 7)) out.push(d);
  return out;
}

// teams: Liste erlaubter Mannschaftsnamen; ignoreHours: für Backup-Import
export function validateBooking(b, { teams = null, ignoreHours = false } = {}) {
  if (!b || typeof b !== "object") return "Ungültige Anfrage.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(b.date || "")) return "Ungültiges Datum.";
  if (!/^\d{2}:\d{2}$/.test(b.start || "") || !/^\d{2}:\d{2}$/.test(b.end || ""))
    return "Ungültige Uhrzeit.";
  if (!(typeof b.team === "string" && b.team.trim() && b.team.length <= 60)) return "Bitte eine Mannschaft wählen.";
  if (teams && !teams.includes(b.team)) return "Diese Mannschaft gibt es nicht (mehr). Bitte Seite neu laden.";
  if (!TYPES.some((t) => t.id === b.type)) return "Bitte eine Buchungsart wählen.";
  const { from, to } = hoursFor(b.date);
  const s = toMin(b.start), e = toMin(b.end);
  if (s % SLOT_MINUTES || e % SLOT_MINUTES) return "Uhrzeit passt nicht ins Raster.";
  if (e <= s) return "Ende muss nach dem Beginn liegen.";
  if (!ignoreHours && (s < toMin(from) || e > toMin(to)))
    return `An diesem Tag kann nur zwischen ${from} und ${to} Uhr gebucht werden.`;
  if (b.note && String(b.note).length > 200) return "Notiz ist zu lang (max. 200 Zeichen).";
  if (b.repeatUntil != null && b.repeatUntil !== "") {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(b.repeatUntil)) return "Bitte angeben, bis wann wiederholt wird.";
    if (b.repeatUntil < addDays(b.date, 7)) return "Das Enddatum muss mindestens eine Woche nach dem ersten Termin liegen.";
    if (seriesDates(b.date, b.repeatUntil).length > MAX_REPEAT_WEEKS)
      return `Eine Serie darf höchstens ${MAX_REPEAT_WEEKS} Wochen lang sein.`;
  }
  return null;
}
