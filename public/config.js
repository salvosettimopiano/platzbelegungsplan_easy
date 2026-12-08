// =============================================================
//  Platzbelegungsplan – Einstellungen
//  Hier kannst du Mannschaften, Buchungsarten und Zeiten ändern.
//  Nach dem Ändern einfach neu deployen (git push genügt).
// =============================================================

// Name des Platzes / Vereins (wird oben in der App angezeigt)
export const PLATZ_NAME = "TSV Dettingen/Erms · Kunstrasenplatz";

// Start-Mannschaften: werden nur beim allerersten Start in die Datenbank übernommen.
// Danach pflegst du die Mannschaften im Admin-Bereich der App (⚙️ Admin).
export const TEAMS = [
  "Bambini",
  "F-Jugend",
  "E-Jugend",
  "D-Jugend",
  "C-Jugend",
  "B-Jugend",
  "A-Jugend",
  "Damen",
  "1. Herren",
  "2. Herren",
  "Alte Herren",
];

// Buchungsarten mit Farbe (die erste ist beim Buchen vorausgewählt)
export const TYPES = [
  { id: "training",     label: "Training",           color: "#2563eb", icon: "⚽" },
  { id: "foerder",      label: "Fördertraining",     color: "#16a34a", icon: "⭐" },
  { id: "freundschaft", label: "Freundschaftsspiel", color: "#f59e0b", icon: "🤝" },
  { id: "leistung",     label: "Leistungsvergleich", color: "#dc2626", icon: "🏆" },
];

// Buchbare Zeiten (jeden Tag ganztags buchbar)
// Wer z. B. Mo–Fr nur 16–21 Uhr erlauben will: weekday auf 16:00/21:00 setzen.
export const HOURS = {
  weekday: { from: "08:00", to: "22:00" },
  weekend: { from: "08:00", to: "22:00" },
};

// Standard-Ausschnitt im Kalender. Gibt es frühere/spätere Buchungen,
// wird der Ausschnitt automatisch bis dahin erweitert.
export const DEFAULT_VIEW = { from: "16:00", to: "21:00" };

// Raster in Minuten für Beginn/Ende einer Buchung (15 = Viertelstunden)
export const SLOT_MINUTES = 15;

// Wie viele Wochen eine Serie maximal laufen darf
export const MAX_REPEAT_WEEKS = 52;
