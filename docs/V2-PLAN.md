# Schichtbuch Web – V2-Plan: Dashboard-Upgrade, Analytics & Monatsanalyse

Status: **V2.0–V2.3 umgesetzt**. Grundlage war Web-Basics V1
(Übersicht, Schichten, Einstellungen; reine Logik in `app.js`, per Node testbar).
Die Phasen sind per Node-Regression (V1 + A1–A9) geprüft; ein Browser-/iPhone-
Smoke-Test im Veröffentlichen steht noch aus. P2 bleibt offen.

## 1. Ziele & Prinzipien

- V1 bleibt unangetastet bedienbar: V2 ergänzt, ändert keine Datenstruktur.
- **Keine neuen Abhängigkeiten** (kein Chart-Lib, kein Framework): Charts werden
  aus Divs/SVG handgebaut – Ergebnisse sind offline + installierbar wie bisher.
- Jede neue Kennzahl ist eine **reine Funktion** in `app.js` (oberer Logik-Teil)
  und wird per Node-Test abgesichert (wie die 17 V1-Prüfungen).
- Apple-Design wie V1: Inset-Grouped-Karten, Tab-Leiste, `tabular-nums`,
  Dark Mode, VoiceOver-Zusammenfassungen pro Chart, 44-pt-Tapflächen.
- Navigation wächst auf **4 Tabs**: Übersicht · Schichten · **Analyse** · Einstellungen.

## 2. Kleine Daten-Voraussetzung (V2.0)

Bisher erfasst das Sheet nur „Trinkgeld gesamt“ (`tipCard` bleibt `0.00`,
Alt-Schichten bleiben gültig – keine Migration nötig). Für die sinnvolle
Bar/Karte-Aufschlüsselung kommt der Umschalter aus der nativen Spec zurück:

- Toggle „Bar/Karte getrennt“ im Erfassungs-Sheet (aus = ein Feld, Betrag → `tipCash`)
- Live-Vorschau unverändert (Summe)
- Empfehlung: **ja, mit V2.0 einführen**, sonst sind Breakdown „bar/Karte“ und
  der gestapelte Chart C2 nur halb aussagekräftig.

## 3. Dashboard V2 (Seite „Übersicht“)

Die bestehende Seite wird zur kompakten Kommandozentrale, weiterhin
monatsbezogen auf den aktuellen Monat:

```
┌──────────────────────────────────────────────┐
│ Übersicht                                    │
│ März 2026                       ‹ ›          │
│ ┌──────────────────┐ ┌──────────────────┐    │
│ │ GESAMTVERDIENST  │ │ TRINKGELD        │    │
│ │ 1.240,00 €       │ │ 412,00 €         │    │
│ │ ▲ +84,00 (+7,3%) │ │ ▼ −12,00 (−2,8%) │    │
│ └──────────────────┘ └──────────────────┘    │
│ ┌──────────────────┐ ┌──────────────────┐    │
│ │ STUNDEN 62:30 h  │ │ SCHICHTEN 18     │    │
│ │ ▲ +2:30 h        │ │ ± 0 (Vormonat)   │    │
│ └──────────────────┘ └──────────────────┘    │
│ Eff. Stundenlohn (inkl. Trinkgeld): 19,84 €  │
│  ▲ +0,82 € zum Vormonat                      │
│ Verdienst letzte 6 Monate     [Balken, neu: │
│   Wert über Balken, Tippen öffnet Analyse]  │
│ Kennzahlen des Monats (Liste, siehe unten)   │
│ Letzte Schichten (wie V1)                    │
└──────────────────────────────────────────────┘
```

Konkret:

1. **Monatskopf mit Blättern** `‹ März 2026 ›` + Heute (Ansicht folgt dem Monat;
   Default = aktueller Monat). Ersetzt die reine Untertitel-Anzeige aus V1.
2. **4 KPI-Kacheln mit Vergleichszeile** (absolut + %, grün/rot; Basis 0 →
   „kein Vergleich“, graue ±-Zeile bei 0). Werte: Gesamtverdienst, Trinkgeld,
   Stunden, Schichten.
3. **Effektiver Stundenlohn** als eigene Zeile unter den Kacheln inkl. Delta
   (Summenquotient, kein Mittelwert der Einzelwerte).
4. **6-Monats-Balken mit Werten** (Betrag über dem Balken in 11-pt, aktueller
   Monat voll blau, übrige 42 %); Balken ist tappbar → öffnet die Analyse-Seite
   mit genau diesem Monat vorbelegt.
5. **Kennzahlen-Liste** (ein Grouped-Block, Zeilen antippen → Analyse):
   Ø Gesamtverdienst/Schicht · Ø Trinkgeld/Schicht · Trinkgeldquote ·
   Arbeitstage · Ø Stunden/Arbeitstag · bester Tag (Datum + Betrag).
6. Letzte 3 Schichten wie in V1 (Tippen = Bearbeiten).

Leere Zustände: gar keine Schichten → V1-Leeransicht; Monat ohne Schichten →
Kacheln mit 0, Vergleich „kein Vergleich“, Balken flach mit 0-Beschriftung.

## 4. Monatsanalyse – eigene Seite „Analyse“

### 4.1 Kopf & Kernzahlen

- **Monatskopf** `‹ › Monatname Jahr` + „Heute“ (unabhängig vom Dashboard-Monat;
  Dashboard-Balken setzen beim Tippen von dort aus den Monat).
- **Aufschlüsselung** als Grouped-Liste (wie native Spec §4.4), alle Werte mit
  Vormonatsvergleich, wo sinnvoll:
  Schichten · Arbeitstage · Stunden · Grundlohn · Trinkgeld bar · Trinkgeld Karte ·
  Trinkgeld gesamt · **Gesamtverdienst** · Ø Gesamt/Schicht · Ø Trinkgeld/Schicht ·
  Effektiver Stundenlohn · Trinkgeldquote (%)
- Darunter die **Schichtenliste des Monats** (bestehende Zeilen-Komponente,
  Tippen = Bearbeiten).

### 4.2 Charts (alle handgebaut, Karten mit Titel + Legende)

| Chart | Inhalt | Detail |
|---|---|---|
| **C1 Monatsverdienst** | Balken, 12 Monate (bis zum gewählten Monat) | gewählter Monat blau, Rest 42 %; Betrag auf Tippen (Titelzeile zeigt Monat + Wert) |
| **C2 Grundlohn + Trinkgeld** | gestapelte Balken/Monat | Blau = Grundlohn, Gold = Trinkgeld; Legende |
| **C3 Stunden** | Umschalter „pro Woche / pro Monat“ (Segmented) | Woche = Wochen-Slices (Montag-Start) **innerhalb** des gewählten Monats; Monat = 12-Monats-Reihe |
| **C4 Trinkgeldquote** | Linienchart, % über 12 Monate | Punkte nur wo Gesamtverdienst > 0 (Lücke bei 0); Achse 0–max |

Achsen: deutsche Monats-Kurzformen (Mär, Apr …), `tabular-nums`, jeden Chart
als `role="img"` mit zusammenfassender VoiceOver-Beschreibung (V1-Muster).
Null-Monate erscheinen mit 0 (keine Lücken), außer C4 (bewusst ohne Punkt).

### 4.3 Aufschlüsselungen (Group-Listen unter den Charts)

- **Nach Wochentag** (Mo–So): Schichten, Stunden, Trinkgeld, Ø Gesamt – als
  Liste mit Mini-Balken je Zeile. Beantwortet „lohnt sich der Sonntag?“.
- **Nach Ort**: Schichten, Stunden, Trinkgeld, Gesamt je Ort, absteigend nach
  Gesamt; Sammelzeile „Ohne Ort“. Nur anzeigen, wenn Orte gepflegt werden.
- **Highlights**: bester Tag (höchster Tagesgesamtverdienst inkl. Datum),
  längste Schicht (netto, inkl. Datum). Je eine Zeile, kein Chart.

### 4.4 Heatmap (Phase P2, optional)

Kalenderraster des gewählten Monats (Montagsspalten), Zellfärbung nach
Tages-Gesamtverdienst (Blau-Stufen; 0 = Track-Grau), Zahl im Tag, Tippen auf
einen Tag filtert die darunterliegende Schichteliste auf diesen Tag
(erneuter Tipp = zurück auf Monat). Netter Android-/GitHub-Effekt, aber
größter Bauaufwand – daher P2.

### 4.5 Aktionen

- „Monat als CSV“ (Button in der Analyse): CSV wie Global-Export, aber nur
  Schichten des gewählten Monats. (P1, 5 Zeilen mit vorhandenem `csvExport`.)
- Drucken/PDF über Browser-Drucken: P2 optional (Print-Stylesheet nur für
  die Analyse-Seite) – Entscheidung offen.

## 5. Neue Berechnungen (reine Funktionen in `app.js`)

```
breakdownMonth(shifts, year, monthIndex)
  → { count, workDays, netMinutes, baseCents, tipCashCents, tipCardCents,
      tipCents, totalCents, effectiveHourlyCents, tipQuotaPercent|null,
      avgTipPerShiftCents|null, avgTotalPerShiftCents|null }
compareValues(current, previous)  → { absolute, percent|null }   // Basis 0 → null
monthlySeries(shifts, endingYear, endingMonthIndex, count=12)
  → [{ key, label, totalCents, baseCents, tipCents, netMinutes, quotaPercent|null }]
weeksInMonth(shifts, year, monthIndex)
  → [{ weekStartKey, label (z. B. „23.03.“), netMinutes, totalCents }]   // Montag-Slices
weekdayBreakdown(shifts, year, monthIndex)  → 7 × { weekday(Mo=0), count, netMinutes, tipCents, totalCents }
locationBreakdown(shifts, year, monthIndex) → [{ location, count, netMinutes, tipCents, totalCents }]
dailyTotals(shifts, year, monthIndex)       → { "JJJJ-MM-TT": totalCents }  (Heatmap P2)
highlights(shifts, year, monthIndex)        → { bestDay, longestShift }     // je mit Datum
```

Alle Beträge weiter in Cent (ganzzahlig), Quoten als Prozentwert mit 1
Nachkommastelle (deutsches Format wie `20,0 %`), Zuordnung zum Monat immer
über `start` (Spec A6), Bruttodauer echt (Zeitumstellung, T20/T21).

### Neue Node-Testfälle (Auswahl, neben den 17 V1-Tests)

| Nr. | Fall | Erwartet |
|---|---|---|
| A1 | Wochen-Slices: Schicht So 29.03.2026 | zählt zur Woche ab Mo 23.03. (kein Monats-Slice-Fehler an Monatsgrenzen) |
| A2 | breakdownMonth mit T2-Schicht | bar 40,00 / Karte 10,00 / Quote 39,1 %, Arbeitstage = 1 |
| A3 | monthlySeries über Jahresgrenze (Jan 2027, 3 Monate) | Nov/Dez 2026 + Jan 2027 lückenlos, Null = 0 |
| A4 | Quote-Reihe ohne Verdienst | `null`-Lücke statt 0 % |
| A5 | compareValues Basis 0 | `percent = null`, absolut korrekt |
| A6 | weekdayBreakdown | Sonntags-Schicht in Zeile So (Index 6), Summen = Monatssummen |
| A7 | locationBreakdown | leere location → „Ohne Ort“, Summen = Monatssummen |
| A8 | highlights | bester Tag = Tag mit höchstem Tages-Gesamt (mehrere Schichten addiert) |
| A9 | Monats-CSV-Filter | nur Schichten des Monats, Format unverändert |

## 6. Bau-Phasen (jede Phase einzeln: Node-Tests + `node --check` + Push auf
GitHub Pages + iPhone-Gegenprobe)

| Phase | Inhalt | Fertig wenn |
|---|---|---|
| **V2.0** | Bar/Karte-Toggle im Sheet; reine Analytics-Funktionen + Tests A1–A9 | Tests grün, alte Daten unverändert lesbar |
| **V2.1** | Tab „Analyse“ mit Monatskopf, Aufschlüsselung inkl. Vergleiche, Monats-Schichtenliste, C1 + C2 | Seite nutzbar, Werte gegen Breakdown-Tests geprüft |
| **V2.2** | Dashboard-Upgrade (§3: Delta-Kacheln, blätterbarer Monat, Kennzahlen-Liste, tappbare Balken) + C3/C4 | Dashboard und Analyse teilen sich Monats-State sauber |
| **V2.3** | Wochentag- & Ort-Aufschlüsselung, Highlights, Monats-CSV-Button | Aufschlüsselungs-Summen in Tests = Monatssummen |
| **P2** (optional) | Heatmap-Kalender, Print-Ansicht der Analyse | — |

Service-Worker-Cacheversion je Phase erhöhen (`schichtbuch-web-vN`) und im
Push auf `main` veröffentlichen (GitHub Pages baut automatisch, ~1 Min.).

## 7. Nicht-Ziele (V2)

Keine Chart-/Framework-Dependencies, kein Backend/Konto/Cloud, keine
Steuer- oder Netto-Berechnung, keine Jahres-Heatmap, keine Prognosen
(„nächster Monat“-Schätzungen), keine Widgets/Watch – bleibt bei „Basics plus
Analyse“, installierbar und offline wie V1.

## 8. Offene Entscheidungen (meine Empfehlung in Klammern)

1. **Bar/Karte-Toggle** in V2.0 mit einführen? (Ja – sonst ist die
   bar/Karte-Aufschlüsselung wertlos.)
2. **Heatmap** in V2.3 schon mitbauen oder erst P2? (P2 – Kern ist die
   Monatsanalyse, Heatmap ist Kür.)
3. **Monats-CSV** als eigener Button, oder reicht der globale Export?
   (Monats-Button ist billig und nützlich → P1.)

## 9. Akzeptanzkriterien V2

- [ ] 4 Tabs; Analyse-Seite mit eigenem Monat-State, `‹ ›` + Heute funktioniert
- [ ] Dashboard zeigt alle 5 KPIs mit korrekten Δ zum Vormonat (Basis 0 → „kein Vergleich“)
- [ ] C1–C4 vorhanden, Null-Monate = 0, C4-Lücken bei 0 €, Achsen deutsch
- [ ] Aufschlüsselungssummen (Wochentag/Ort) = Monatssummen (Tests A6/A7)
- [ ] Alle neuen reinen Funktionen per Node getestet (A1–A9), V1-Tests weiterhin grün
- [ ] Dark Mode, Dynamic-Type-Verhalten, VoiceOver-Labels der Charts wie V1
- [ ] Offline/installierbar unverändert; keine neuen Abhängigkeiten
