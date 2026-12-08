<p align="center">
  <img src="public/logo.svg" width="110" alt="Platzbelegungsplan Logo" />
</p>

<h1 align="center">Platzbelegungsplan</h1>

<p align="center">Kleine Web-App fürs Smartphone, um den <b>Kunstrasenplatz</b> zu buchen.<br/>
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
| API (Cloudflare Pages Functions) | `functions/api/` |
| Datenbank-Schema (Cloudflare D1 / SQLite) | `migrations/` |
| Cloudflare-Konfiguration | `wrangler.toml` |

API:
- `GET /api/bookings?from=YYYY-MM-DD&to=YYYY-MM-DD`
- `POST /api/bookings` `{ date, start, end, team, type, note?, repeatWeeks? }`
- `DELETE /api/bookings/:id` (mit `?series=1` alle folgenden Termine der Serie)

## Lokal starten

```bash
npm install
npm run dev        # http://localhost:8788
```

## Auf Cloudflare veröffentlichen

Du brauchst einen (kostenlosen) Cloudflare-Account. Die kostenlosen Limits reichen für einen Verein locker.

### 1. Datenbank einmalig anlegen

```bash
npm install
npx wrangler login                 # öffnet den Browser zum Anmelden
npm run db:create                  # gibt eine database_id aus
```

Die ausgegebene `database_id` in **`wrangler.toml`** eintragen, dann:

```bash
npm run db:migrate                 # legt die Tabelle an
```

### 2a. Automatisch bei jedem Push (empfohlen)

In GitHub unter **Settings → Secrets and variables → Actions** zwei Secrets anlegen:

| Secret | Woher |
|---|---|
| `CLOUDFLARE_API_TOKEN` | Cloudflare Dashboard → *My Profile → API Tokens → Create Token* → Vorlage **„Edit Cloudflare Workers“** und zusätzlich die Rechte **Account · Cloudflare Pages · Edit** und **Account · D1 · Edit** |
| `CLOUDFLARE_ACCOUNT_ID` | Cloudflare Dashboard → rechte Seite bei *Workers & Pages* („Account ID“) |

Danach deployt die GitHub Action (`.github/workflows/deploy.yml`) bei jedem Push auf `main`.
Die App ist dann unter **https://platzbelegungsplan.pages.dev** erreichbar.

### 2b. Oder einmalig von Hand

```bash
npm run deploy
```

### Optional: Vereins-PIN

Damit nicht jeder buchen/löschen kann:

```bash
npx wrangler pages secret put BUCHUNGS_PIN --project-name platzbelegungsplan
```

Die App fragt dann beim Buchen nach dem PIN (wird auf dem Handy gemerkt).
