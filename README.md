# Schichtbuch Web (installierbare PWA)

Schichtbuch V2: offline-fähig, auf dem Home-Bildschirm installierbar,
kein Build, kein Framework. Daten bleiben lokal im Browser (`localStorage`) –
kein Server, kein Konto, kein Tracking. Apple-/iOS-Designsprache.

## Starten

```sh
cd web
python3 -m http.server 8791
# dann http://localhost:8791 öffnen
```

Für Installation + offline auf dem Handy per **HTTPS** hosten (oder lokal
testen); Service Worker und Installation brauchen einen sicheren Kontext.
Die veröffentlichte Version liegt auf GitHub Pages.

## Installieren

- **iPhone/iPad (Safari):** Teilen → „Zum Home-Bildschirm“
- **Android/Chrome & Desktop:** Button „Zum Home-Bildschirm hinzufügen“ /
  „App installieren“, wenn der Browser das anbietet

## Umfang V2

**Übersicht** – Monat blättern; Gesamtverdienst, Trinkgeld, Stunden,
Schichten mit Δ zum Vormonat; effektiver Stundenlohn inkl. Trinkgeld;
Ø-Werte; Trinkgeldquote; Arbeitstage; letzte 6 Monate + letzte Schichten.

**Analyse – eigene Monatsseite** – Monat `‹ ›` + Heute; Aufschlüsselung
Gesamtverdienst, Grundlohn, Trinkgeld bar/Karte/gesamt, Schichten,
Arbeitstage, Stunden, effektiver Stundenlohn, Trinkgeldquote,
Ø Trinkgeld/Schicht, Ø Gesamt/Schicht (je Δ); Charts **C1–C4**;
**C3 pro Woche/pro Monat**; **nach Wochentag**; **nach Ort**; **Highlights**
(bester Tag, längste Schicht); Schichtenliste; **Monat als CSV**.

**Schichten erfassen** – Datum, Beginn, Ende (Folgetag automatisch), Pause,
Trinkgeld **gesamt** oder **bar + Karte getrennt**, optional
Stundenlohn/Ort/Notiz, Live-Vorschau; Bearbeiten/Löschen; Liste nach Monat.
Schnappschuss-Regel: eigener Stundenlohn → sonst Standard → sonst `nil`.

**Einstellungen** – Standard-Stundenlohn/-Pause/-Ort; CSV-Export;
JSON-Backup; Import Zusammenführen nach `id`/`updatedAt`, alles-oder-nichts;
alle Daten löschen.

**CSV** – `;`, Komma, UTF-8-BOM, RFC-4180, vollständiger Monats- oder
Gesamt-Export. **JSON** kompatibel zum nativen Schichtbuch (`formatVersion:1`,
Decimal als String, ISO-8601).

Bewusst noch nicht: Kalenderansicht, Heatmap-Kalender, Druckansicht,
Ersetzen-Import, Prognosen. Siehe [`docs/V2-PLAN.md`](docs/V2-PLAN.md).

## Design

SF-Systemschrift, große Titel + Material-Blur, Inset-Grouped-Karten,
Tab-Leiste mit Blur + Safe-Area, Bottom-Sheet mit Federkurve,
44-pt-Tapflächen, Dark Mode, `tabular-nums`, reduzierte Bewegung.
Primärfarbe `#1F3FA8`, Trinkgeld `#B08A2E`, Grün/Rot nur für Δ.

## Reine Logik + Tests

Alle Berechnungen sind DOM-freie Funktionen im oberen Teil von `app.js`.
Charts rendern intern als HTML/SVG; keine Dependencies.

```sh
TZ=Europe/Berlin node tests.js
node --check app.js
node --check sw.js
```

Regression V1 + V2-Fälle A1–A9 + Randfälle. Automatisierte Browser-Smoke-Tests
erfordern lokal Chromium/Playwright oder Browser-Dev-Tools.

## Dateien

| Datei | Zweck |
|---|---|
| `index.html`, `styles.css`, `app.js` | App + Analytics |
| `sw.js` | Service Worker, Network-first + Cache, Cache `schichtbuch-web-v2` |
| `manifest.webmanifest`, `icons/` | Installation, App-Icons |
| `tests.js` | Node-Regressionstests |
| `docs/V2-PLAN.md` | Architektur-Plan / Nicht-Ziele |
