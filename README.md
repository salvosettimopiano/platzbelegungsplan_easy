<p align="center">
  <img src="public/logo.svg" width="110" alt="TSV Dettingen/Erms" />
</p>

<h1 align="center">Platzbelegungsplan</h1>

<p align="center">Kleine Web-App fürs Smartphone, um den <b>Kunstrasenplatz des TSV Dettingen/Erms</b> zu buchen.<br/>
Man sieht im Kalender auf einen Blick, wer wann auf dem Platz ist.</p>

<p align="center">
  <img src="docs/screenshot-tag.png" width="280" alt="Tagesansicht" />
  <img src="docs/screenshot-details.png" width="280" alt="Details mit Reihenfolge" />
</p>

---

## Was kann die App?

- 📅 **Kalender** mit Tages- und Wochenansicht (wischen zum Blättern)
- ⚽ **Vordefinierte Mannschaften** – antippen statt tippen
- 🎨 **Farbige Buchungsarten**
  | Farbe | Art |
  |---|---|
  | 🟦 Blau | Training |
  | 🟩 Grün | Fördertraining |
  | 🟧 Orange | Freundschaftsspiel |
  | 🟥 Rot | Leistungsvergleich |
- 🕓 **Buchbare Zeiten**: Mo–Fr 16–21 Uhr, Sa/So ganztags (8–22 Uhr), im 30‑Minuten-Raster
- 👥 **Doppelbuchungen erlaubt** – eine Nummer (①②③) zeigt, **wer zuerst gebucht hat**. Vor dem Buchen gibt es einen Hinweis, wenn schon jemand da ist.
- 🔁 **Wöchentlich wiederholen** (z. B. Training jeden Dienstag für 12 Wochen); Serie kann ab einem Termin gelöscht werden
- 🔒 **Optionaler Vereins-PIN** zum Buchen/Löschen
- 💾 **Backup** direkt in der App: als JSON (zum Wiederherstellen) oder CSV (für Excel) herunterladen und wieder einspielen
- ☁️ **Für alle gleich**: Buchungen liegen in einer Cloudflare-D1-Datenbank
- 📱 Lässt sich als App auf den Startbildschirm legen

## Anpassen (Mannschaften, Zeiten, Farben)

Alles steht in **[`public/config.js`](public/config.js)**:

```js
export const TEAMS = ["Bambini", "F-Jugend", "E-Jugend", /* ... */];
export const HOURS = {
  weekday: { from: "16:00", to: "21:00" },
  weekend: { from: "08:00", to: "22:00" },
};
```

Datei ändern → committen → wird automatisch neu deployt (siehe unten).

## Technik

| Teil | Wo |
|---|---|
| Oberfläche (HTML/CSS/JS, ohne Framework) | `public/` |
| API (Cloudflare Worker) | `src/worker.js` |
| Datenbank (Cloudflare D1 / SQLite) | wird automatisch angelegt, Schema in `migrations/` |
| Cloudflare-Konfiguration | `wrangler.toml` |

API:
- `GET /api/bookings?from=YYYY-MM-DD&to=YYYY-MM-DD`
- `POST /api/bookings` `{ date, start, end, team, type, note?, repeatWeeks? }`
- `DELETE /api/bookings/:id` (mit `?series=1` alle folgenden Termine der Serie)
- `GET /api/export` (JSON) bzw. `GET /api/export?format=csv`
- `POST /api/import` (JSON-Backup; `?mode=replace` ersetzt alles, nur mit gesetztem PIN)

## Auf Cloudflare veröffentlichen (ohne Terminal)

1. Cloudflare Dashboard → **Workers & Pages → Create → Import a repository** → dieses Repo wählen.
2. Einstellungen:
   | Feld | Wert |
   |---|---|
   | Project name | `platzbelegungsplan-easy` (muss zu `name` in `wrangler.toml` passen) |
   | Build command | leer lassen |
   | Deploy command | `npx wrangler deploy` |
   | Preview command | `npx wrangler versions upload` (oder Preview builds ausschalten) |
3. **Deploy** klicken. Beim ersten Deploy legt Cloudflare die D1-Datenbank `platzbelegungsplan` automatisch an und verbindet sie; die Tabelle erstellt die App beim ersten Aufruf selbst.
4. Fertig – die Adresse steht oben im Worker (`https://platzbelegungsplan-easy.<dein-name>.workers.dev`). Jeder Push auf `main` deployt neu.

### Optional: Vereins-PIN

Worker → **Settings → Variables and Secrets → Add** → Typ *Secret*, Name `BUCHUNGS_PIN`, Wert z. B. `1234`.
Die App fragt dann beim Buchen/Löschen nach dem PIN (wird auf dem Handy gemerkt).

## Daten sichern & umziehen

Die Buchungen liegen in **Cloudflare D1**, einer echten SQLite-Datenbank. Sie bleibt bestehen, auch wenn die App neu deployt oder der Code geändert wird. Gelöscht wird sie nur, wenn du die Datenbank selbst im Dashboard löschst.

Für den Umzug oder als zusätzliche Sicherheit gibt es drei Wege:

1. **In der App** (am einfachsten): unten auf **„💾 Daten sichern / Backup“** tippen.
   - *Backup (JSON)*: komplette Kopie inkl. Buchungszeitpunkt, damit die Reihenfolge „wer zuerst gebucht hat“ erhalten bleibt.
   - *Tabelle (CSV)*: zum Anschauen in Excel.
   - *Backup einspielen*: JSON-Datei hochladen, entweder **hinzufügen** (Doppelte werden erkannt) oder **alles ersetzen** (nur mit Vereins-PIN möglich).
2. **Per Kommandozeile** (komplette SQL-Kopie):
   ```bash
   npx wrangler d1 export platzbelegungsplan --remote --output=backup.sql
   # in eine andere/neue D1-Datenbank einspielen:
   npx wrangler d1 execute <neue-datenbank> --remote --file=backup.sql
   ```
   `backup.sql` ist normales SQLite-SQL und funktioniert auch mit jeder anderen SQLite-Datenbank (`sqlite3 platz.db < backup.sql`).
3. **Time Travel** von Cloudflare: D1 kann die Datenbank auf einen früheren Zeitpunkt zurücksetzen (`npx wrangler d1 time-travel restore platzbelegungsplan --timestamp=...`).

**Umzug in ein anderes Cloudflare-Konto:** Backup (JSON) herunterladen → Repo im neuen Konto deployen → Vereins-PIN setzen → Backup mit „Alles ersetzen“ einspielen.

> Tipp: Ab und zu (z. B. einmal im Monat) ein JSON-Backup herunterladen und ablegen.

## Lokal starten

```bash
npm install
npm run dev        # http://localhost:8788
```
