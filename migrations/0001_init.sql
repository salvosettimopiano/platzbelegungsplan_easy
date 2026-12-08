-- Tabelle für alle Platzbuchungen
CREATE TABLE IF NOT EXISTS bookings (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  date       TEXT NOT NULL,          -- YYYY-MM-DD
  start      TEXT NOT NULL,          -- HH:MM
  end        TEXT NOT NULL,          -- HH:MM
  team       TEXT NOT NULL,
  type       TEXT NOT NULL,          -- training | foerder | freundschaft | leistung
  note       TEXT,
  series_id  TEXT,                   -- gleiche ID für wöchentliche Wiederholungen
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_bookings_date ON bookings(date);
