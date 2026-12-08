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

- 📅 **Kalender** mit Tag-, Wochen- und **Listenansicht** (wischen zum Blättern); zeigt standardmäßig 16–21 Uhr und erweitert sich automatisch, wenn früher/später gebucht ist
- ⚽ **Vordefinierte Mannschaften** – antippen statt tippen
- 🎨 **Farbige Buchungsarten**
  | Farbe | Art |
  |---|---|
  | 🟦 Blau | Training |
  | 🟩 Grün | Fördertraining |
  | 🟧 Orange | Freundschaftsspiel |
  | 🟥 Rot | Leistungsvergleich |
- 🕓 **Buchbare Zeiten**: jeden Tag 8–22 Uhr im 15‑Minuten-Takt (anpassbar in `config.js`)
- 👥 **Doppelbuchungen erlaubt** – eine Nummer (①②③) zeigt, **wer zuerst gebucht hat**. Vor dem Buchen gibt es einen Hinweis, wenn schon jemand da ist.
- 🔁 **Wöchentlich wiederholen** mit Pflicht-Enddatum („bis wann“, max. 52 Wochen); Serie kann ab einem Termin gelöscht werden
- ⚙️ **Admin-Bereich** (Passwort): Mannschaften anlegen, umbenennen, löschen und Backups einspielen
- 🔒 **Optionaler Vereins-PIN** zum Buchen/Löschen
- 💾 **Backup** im Admin-Bereich: als JSON (zum Wiederherstellen) oder CSV (für Excel) herunterladen und wieder einspielen
- ☁️ **Für alle gleich**: Buchungen liegen in einer Cloudflare-D1-Datenbank
- 📱 Lässt sich als App auf den Startbildschirm legen

## Admin-Bereich

Unten in der App auf **„⚙️ Admin“** tippen und mit dem Admin-Passwort anmelden. Dort kannst du:

- Mannschaften **hinzufügen**, **umbenennen** (bestehende Buchungen werden mit umbenannt) und **löschen** (bereits gebuchte Termine bleiben stehen)
- **Backups herunterladen** (JSON/CSV) und **einspielen**
- jede Buchung ohne Vereins-PIN löschen

**Passwort einrichten:** Das Passwort steht aus Sicherheitsgründen *nicht* im Code (das Repo ist öffentlich). Du legst es in Cloudflare als Secret an:
Cloudflare Dashboard → **Workers & Pages → platzbelegungsplan-easy → Settings → Variables and Secrets → Add** → Typ **Secret**, Name **`ADMIN_PASSWORD`**, Wert = dein Passwort → **Deploy**.

## Anpassen (Zeiten, Farben)

In **[`public/config.js`](public/config.js)** stehen Öffnungszeiten, Buchungsarten/Farben und der Name oben in der App.
Die Liste `TEAMS` dort wird nur beim allerersten Start in die Datenbank übernommen; danach werden Mannschaften im Admin-Bereich gepflegt.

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
- `GET /api/export` (Admin; JSON) bzw. `GET /api/export?format=csv`
- `POST /api/import` (Admin; JSON-Backup, `?mode=replace` ersetzt alles)
- `GET /api/teams`, `POST /api/teams`, `PUT /api/teams/:id`, `DELETE /api/teams/:id` (Schreiben nur als Admin, Header `x-admin`)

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

1. **In der App** (am einfachsten): unten auf **„⚙️ Admin“** tippen und anmelden (Admin-Passwort).
   - *Backup (JSON)*: komplette Kopie inkl. Buchungszeitpunkt, damit die Reihenfolge „wer zuerst gebucht hat“ erhalten bleibt.
   - *Tabelle (CSV)*: zum Anschauen in Excel.
   - *Backup einspielen*: JSON-Datei hochladen, entweder **hinzufügen** (Doppelte werden erkannt) oder **alles ersetzen**.
2. **Per Kommandozeile** (komplette SQL-Kopie):
   ```bash
   npx wrangler d1 export platzbelegungsplan --remote --output=backup.sql
   # in eine andere/neue D1-Datenbank einspielen:
   npx wrangler d1 execute <neue-datenbank> --remote --file=backup.sql
   ```
   `backup.sql` ist normales SQLite-SQL und funktioniert auch mit jeder anderen SQLite-Datenbank (`sqlite3 platz.db < backup.sql`).
3. **Time Travel** von Cloudflare: D1 kann die Datenbank auf einen früheren Zeitpunkt zurücksetzen (`npx wrangler d1 time-travel restore platzbelegungsplan --timestamp=...`).

**Umzug in ein anderes Cloudflare-Konto:** Backup (JSON) herunterladen → Repo im neuen Konto deployen → `ADMIN_PASSWORD` setzen → im Admin-Bereich das Backup mit „Alles ersetzen“ einspielen. (Mannschaften werden beim Einspielen nicht übertragen – ggf. im Admin-Bereich anlegen.)

> Tipp: Ab und zu (z. B. einmal im Monat) ein JSON-Backup herunterladen und ablegen.

## Lokal starten

```bash
npm install
npm run dev        # http://localhost:8788
```
