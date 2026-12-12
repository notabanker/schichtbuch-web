# TipsyLedger Web (PWA · LocalStorage oder PostgreSQL)

Offline-fähige, installierbare TipsyLedger-App, kein Build und keine Framework-
Abhängigkeiten. Liquid-Glass-Design in Pflaume + Kupfer (Pearl-Papier bzw.
tiefes Pflaumen-Schwarz, Aurora-Glows, transluzente Glas-Karten,
schwebende Tab-Pille), Hero „TG-Anteil“ (Donut-Chart Lohn/TG), eigenes Logo
(`web/icons/logo.svg` → PWA-Icons).

## Zwei Betriebsarten

### A · einfach & nur auf einem Gerät

```sh
cd web
python3 -m http.server 8791
# http://localhost:8791
```

Ohne TipsyLedger-Server werden Daten lokal im Browser (`localStorage`)
gespeichert. Die veröffentlichte GitHub-Pages-Version arbeitet in diesem
LocalStorage-only-Modus. Kein Server, kein Konto, kein Tracking.

### B · gemeinsam auf iMac + iPhone · PostgreSQL

```sh
cd Schichtbuch
node server/server.js
```

Dann **die vom Server gelieferte URL** verwenden, nicht GitHub Pages:

- iMac: `http://localhost:8791`
- iPhone im gleichen WLAN: `http://<iMac>.local:8791` oder LAN-IP
- PostgreSQL-Datenbank `schichtbuch`; `psql`, `PG*`, `PORT`, `HOST`

Server automatisch `server/schema.sql`. Vollständige Anleitung inkl. Firewall,
HTTPS/installierbare PWA, Migration und Sicherheit:
[`server/README.md`](../server/README.md).

Die App erkennt `/api/health`. Servermodus speichert in **PostgreSQL**;
`localStorage` ist nicht die maßgebliche Datenbank. Änderungen werden pro
Schicht/Ausgabe synchronisiert; gemeinsame Einstellungen; alle 5 Sekunden
Refresh für Schichten und Ausgaben, wenn kein Sheet offen ist. **HTTP kann die
App im LAN anzeigen; iOS-Installation/offline + Service Worker brauchen
HTTPS.** Für Zugriff außerhalb des privaten Netzes HTTPS + Token + CORS-
Anpassung erforderlich.

## Umfang V2

**Übersicht** – Monat blättern; Gesamtverdienst, Trinkgeld, Stunden,
Schichten, Ausgaben, Cash in Tasch' mit Vormonats-Vergleichen;
**Monatsziel** – TG- oder Gesamtziel pro Monat (`tipGoalCents`/`goalKind` in
den Settings) mit Fortschrittsbalken, Restbetrag und Erreicht-Zustand,
direkt in der Karte setzbar. **Umsatz pro Schicht** (optional) schaltet die
TG-Quote auf Umsatz frei (Richtwert 10 %) in Insights, Analyse, Wrapped
und CSV (letzte zwei Spalten).

**Prognose nächster Monat** (Verdienst + Cash in Tasch', Trend + Monatsbasis über bis
zu 24 abgeschlossene Monate, Spanne ±RMSE, Ausgaben-Ø 3 Monate,
bereits eingetragene Schichten zählen fest) als Karte + goldene
Prognose-Zeile im Verlauf-Chart („Verlauf & Prognose“);
effektiver Stundenlohn inkl. Trinkgeld; Ø-Werte; Trinkgeldquote;
Arbeitstage; letzte Schichten.

**Analyse – eigene Monatsseite** – Monat `‹ ›` + Heute; Arbeitsort-Filter
(Alle/Laden A/B/Ohne Ort) für alle Kennzahlen/Charts/Kalender plus
Vergleichskarte pro Arbeitsort (Summe, Ø €/h, TG-Quote); Kalender (TG pro Tag,
🔥 = bester Tag, Tippen öffnet die Schicht bzw. neue Schicht mit Datum); Aufschlüsselung
Gesamtverdienst, Grundlohn, Trinkgeld bar/Karte/gesamt, Schichten,
Arbeitstage, Stunden, effektiver Stundenlohn, Trinkgeldquote,
Ø Trinkgeld/Schicht, Ø Gesamt/Schicht (je Δ); Charts **C1–C4**;
**C3 pro Woche/pro Monat**; **nach Wochentag**; **nach Ort**; **Highlights**;
Schichtenliste; **Monat als CSV**.

**Start-Seite** – eigene Standard-Ansicht nach dem Öffnen: runder
Stempelknopf + Startzeit-Presets nebeneinander (Vorlagen-Kacheln oder
Jetzt/−1 Std./−2 Std.), Bestätigung = der Knopf selbst; Heute-Zeile mit
TG + Serie.

**Stempeluhr** – Dashboard-Karte: „Einstempeln“ startet blind (ein Tippen),
Live-Timer läuft, „Ausstempeln“ öffnet den Quick Entry mit gestempelten
Zeiten vorbefüllt und fragt den Rest ab (Singleton `active_shift`,
geräteübergreifend synchronisiert; Abbrechen lässt die Uhr weiterlaufen).

**Tip-Out** – Abgabe an Barback/Runner/Kollegen pro Schicht (Betrag oder
%-Chips vom Umsatz im Wizard); das Netto-TG (Brutto-TG minus Tip-Out) zählt
für Quote, Rekorde, Ziel und Prognose – der „echte“ Verdienst.

**Quick Entry** – der + -Button startet einen geführten Flow (Vorlage →
Anfangszeit → Endzeit mit „Jetzt beendet“ + Pausen-Chips → Laden →
Stundenlohn/Trinkgeld → Prüfen → Speichern mit Erfolgs-Screen);
„Ausführlich erfassen …“ öffnet das klassische Sheet. Nach dem Speichern fragt der Flow „Noch Ausgaben gehabt?“ – Ja öffnet das Ausgaben-Sheet mit der Schicht vorausgewählt. Vorlagen erscheinen
als Buttons unter der Stempelkarte und werden im Flow nach Uhrzeit
vorgeschlagen. **Trinkgeld-Rekorde** – eigene Dashboard-Karte mit 🔥:
bester Tag, beste Schicht, bestes €/h, Serie (aktuelle/längste), bester
Monat; neue Rekorde werden beim Speichern gefeiert (Banner + Konfetti im
Quick Entry, Toast im Editor).

**Schichten erfassen** – Datum, Beginn, Ende (Folgetag automatisch), Pause,
Trinkgeld **gesamt** oder **bar/Karte getrennt**, optional
Stundenlohn/Ort/Notiz, Live-Vorschau; Bearbeiten/Löschen; Liste nach Monat.
**Trinkgeld unbekannt** (z. B. beim Nachtragen alter Schichten): TG zählt
0 €, fließt aber nicht in Trinkgeldquote und Ø Trinkgeld ein (dort zählt nur
der Nenner bekannter Schichten; Insights zeigen „Davon TG unbekannt“).
Schnappschuss: eigener Stundenlohn → sonst Standard → sonst `nil`.

**Ausgaben** – eigene Monatsseite für direkte Ausgaben:
**Weed, Koks, Zigaretten, Essen, Sonstiges**; Datum, Betrag, Notiz;
Monatssumme, Summe je Kategorie, Verdienst und Cash in Tasch'; Bearbeiten/Löschen;
Monat als CSV. Das Dashboard zeigt zusätzlich **Ausgaben** und **Cash in Tasch'**.
Jede Ausgabe kann optional an eine Schicht verlinkt werden (Auswahl im
Ausgaben-Sheet, vom Schicht-Editor aus vorausgewählt): Die Schicht zeigt die
verlinkten Ausgaben als Abzug („Ausgaben zu dieser Schicht“, Vorschau
„Nach Ausgaben …“), die Schichten-Liste markiert „−X Ausgaben“.

**Onboarding** – einmalig beim ersten Start (serverweit über
`onboarded_at`, Bestandsdaten werden automatisch als eingerichtet
markiert): Name, Arbeitsort + Lohn, Standard-Schicht, Privacy-„***“-Startwert;
endet mit dem Quick Entry (Vorlage vorausgewählt). Wiederholbar über
Einstellungen.

**Profil** – Dein Name (für den Rückblick), Arbeitsorte (Läden) mit
Standard-Stundenlohn und Farbe, feste Schicht-Vorlagen (Zeiten, Pause,
Arbeitsort, Lohn) für den Quick Entry; **Jahres-Rückblick (Wrapped)** pro
Kalenderjahr: Gesamtsumme, Gehalt/TG-Split, Quote, Arbeitstage, aus der
Kasse genommen sowie Superlative (bester Monat/Tag, längste Schicht,
stärkster Wochentag, Top-Arbeitsort).

**Tabs** – Geliehenes als eigener Reiter: geführter Flow (Person →
Richtung „Ich verleihe“/„Ich leihe“ → Betrag → Prüfen), Detail-Sheet mit
Fortschrittsbalken, Teilrückzahlungen (auch per Rest/Hälfte-Chip oder
„Komplett erledigt“), Verlauf und Löschen; Summen „Sie schulden mir“ /
„Ich schulde“ oben, Erledigtes separat. Server: `loans` +
`loan_repayments` (Überzahlung wird abgelehnt).

**Einstellungen** – Standard-Stundenlohn/-Pause/-Ort; CSV-Export;
JSON-Backup (Schichten **und** Ausgaben); Import Zusammenführen nach
`id`/`updatedAt`, alles-oder-nichts für kaputte/fehlerhafte Backups; alle
Daten löschen.

**CSV** – `;`, Komma, UTF-8-BOM, RFC-4180. **JSON** kompatibel zum nativen
Schichtbuch (`formatVersion:1`, Decimal als String, ISO-8601).

Nicht enthalten: Kalenderansicht, Heatmap-Kalender, Printansicht, Ersetzen-
Import, Prognosen. Siehe [`docs/V2-PLAN.md`](docs/V2-PLAN.md).

## Reine Logik + Tests

```sh
TZ=Europe/Berlin node tests.js
node --check app.js
node --check sw.js
```

V1-Regression + V2 A1–A9 + Randfälle. PostgreSQL-Server-Tests sind separat;
siehe Server-README. Browser-Smoke-Test erfordert Chromium/Playwright oder
Safari-Browser-Freigabe.

## Dateien

| Datei | Zweck |
|---|---|
| `index.html`, `styles.css`, `app.js` | App + Analytics |
| `sw.js` | Network-first + Offline-Cache, API niemals cachen, Cache `tipsyledger-web-v39-onboardingbtn` |
| `manifest.webmanifest`, `icons/` | Installation + Icons |
| `tests.js` | Node-Regressionstests |
| `docs/V2-PLAN.md` | V2-Plan / Nicht-Ziele |
