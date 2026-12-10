# Schichtbuch Web (installierbare PWA, nur Basics)

Die schlanke Web-Version der Schichtbuch-App: ohne Build-Schritt, offline
fähig, auf dem Home-Bildschirm installierbar. Daten bleiben lokal im Browser
(`localStorage`) – kein Server, kein Konto, kein Tracking.

## Starten

```sh
cd web
python3 -m http.server 8791
# dann http://localhost:8791 öffnen
```

Für echte Installation/offline auf dem Handy die Dateien über **HTTPS**
ausliefern (z. B. jeder statische Hoster) oder lokal testen – Service Worker
und Installation brauchen einen sicheren Kontext (`localhost` zählt).

## Installieren

- **Android/Chrome & Desktop:** Button „Zum Home-Bildschirm hinzufügen“ in
  den Einstellungen (erscheint, wenn der Browser das anbietet).
- **iPhone/iPad (Safari):** Teilen → „Zum Home-Bildschirm“. Die App startet
  dann eigenständig mit eigenem Icon (kein Browser-Chrome).

## Was sie kann (Basics)

- Schicht erfassen/bearbeiten: Datum, Beginn, Ende (Folgetag automatisch),
  Pause, Trinkgeld gesamt, optional Stundenlohn/Ort/Notiz. Live-Vorschau.
- Übersicht: aktueller Monat (Gesamt, Trinkgeld, Stunden, Schichten),
  Mini-Balken der letzten 6 Monate, letzte Schichten.
- Schichten: Liste nach Monat, Tippen zum Bearbeiten, im Sheet löschen
  (Zwei-Tap-Bestätigung).
- Einstellungen: Standard-Stundenlohn/-Pause/-Ort, CSV-Export (wie native
  Spec: `;`, Komma, BOM), JSON-Backup exportieren/importieren (zusammenführen
  nach `id`/`updatedAt`, kompatibel zum nativen Format), alle Daten löschen.
- Automatisch offline (Service Worker, network-first mit Cache-Reserve).

Bewusst **nicht** enthalten (V2/native App): Kalenderansicht, getrennte
Bar/Karte-Erfassung (wird als `tipCard = 0` gespeichert), ausführliche
Charts/Aggregate, Vormonatsvergleiche, Ersetzen-Import-Modus.

## Design

Apple-/iOS-Designsprache: SF-Systemschrift, große Titel mit Material-Blur,
Inset-Grouped-Karten auf `#F2F2F7`, Tab-Leiste unten (Blur + Safe-Area),
Bottom-Sheet mit Federkurve, 44-pt-Tapflächen, Dark Mode folgt dem System,
`tabular-nums` für Beträge. Primärfarbe bleibt das Spec-Königsblau `#1F3FA8`,
Trinkgeld in Gold.

Geplant (V2: Dashboard-Upgrade, Analytics-Seite mit Monatsanalyse, Charts):
[`docs/V2-PLAN.md`](docs/V2-PLAN.md).

## Dateien

| Datei | Zweck |
|---|---|
| `index.html` | App-Shell, iOS-/PWA-Metadaten, Sheet |
| `styles.css` | Designsystem (Light/Dark, Safe-Area, Material) |
| `app.js` | Reine Logik (oben, per Node testbar) + UI (unten) |
| `sw.js` | Service Worker (Cache-Version bei Änderungen erhöhen) |
| `manifest.webmanifest`, `icons/` | Installation, Home-Screen-Icons 180/192/512 |

Logik-Prüfung ohne Browser (Berechnungen T2/T16/T20/T21, CSV, Backup):

```sh
TZ=Europe/Berlin node -e "const m=require('./app.js'); console.log(m.calcShift({start:m.localDateTime('2026-03-15','20:00',0).toISOString(), end:m.localDateTime('2026-03-15','03:00',1).toISOString(), breakMinutes:30, hourlyWage:'12.00', tipCash:'40.00', tipCard:'10.00'}))"
```
