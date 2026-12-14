"use strict";
/* Node-Regressionstests V1 + V2; im Browser nicht geladen.
   Ausführen: TZ=Europe/Berlin node tests.js */
const m = require('./app.js');
let failures = 0, checks = 0;
function eq(name, actual, expected) {
  checks++;
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok ? '' : `\n  ist: ${JSON.stringify(actual)}\n  erwartet: ${JSON.stringify(expected)}`));
  if (!ok) failures++;
}
function ok(name, condition, detail) { eq(name, condition, true); if (!condition && detail) console.log(detail); }
function shift(overrides) {
  return Object.assign({
    id: 'x', start: m.localDateTime('2026-03-15', '10:00', 0).toISOString(),
    end: m.localDateTime('2026-03-15', '12:00', 0).toISOString(),
    breakMinutes: 0, hourlyWage: '12.00', tipCash: '0.00', tipCard: '0.00',
    location: null, note: null, createdAt: '2026-03-15T10:00:00.000Z', updatedAt: '2026-03-15T10:00:00.000Z'
  }, overrides || {});
}

/* V1 regression */
eq('Parser 12,50', m.parseMoneyStrict('12,50').cents, 1250);
eq('Parser 1.234,56', m.parseMoneyStrict('1.234,56').cents, 123456);
eq('Parser 12,3,4 ungültig', m.parseMoneyStrict('12,3,4').invalid, true);
const t2 = shift({
  id: 't2', start: m.localDateTime('2026-03-15', '20:00', 0).toISOString(),
  end: m.localDateTime('2026-03-15', '03:00', 1).toISOString(), breakMinutes: 30,
  hourlyWage: '12.00', tipCash: '40.00', tipCard: '10.00', location: 'Bar'
});
const c2 = m.calcShift(t2);
eq('T2 netto', c2.netMinutes, 390);
eq('T2 Grundlohn Cent', c2.baseCents, 7800);
eq('T2 Gesamt Cent', c2.totalCents, 12800);
eq('T2 Folgetag', c2.isNextDay, true);
eq('T20 Sommerzeit 5h', m.grossMinutesBetween(m.localDateTime('2026-03-28','22:00',0), m.localDateTime('2026-03-29','04:00',0)), 300);
eq('T21 Winterzeit 7h', m.grossMinutesBetween(m.localDateTime('2026-10-24','22:00',0), m.localDateTime('2026-10-25','04:00',0)), 420);
const t16a = shift({id:'a', start:m.localDateTime('2026-03-10','10:00',0).toISOString(), end:m.localDateTime('2026-03-10','12:00',0).toISOString(), hourlyWage:'20.00'});
const t16b = shift({id:'b', start:m.localDateTime('2026-03-11','10:00',0).toISOString(), end:m.localDateTime('2026-03-11','18:00',0).toISOString(), hourlyWage:'10.00'});
eq('T16 Gesamt Cent', m.aggregateMonth([t16a,t16b],2026,2).totalCents,12000);
const csv = m.csvExport([t2]);
eq('CSV BOM', csv.charCodeAt(0), 0xFEFF);
ok('T22 CSV-Zeile', csv.includes('15.03.2026;20:00;03:00;ja;30;6,50;12,00;78,00;40,00;10,00;50,00;128,00;19,69;Bar;;;;'));
const backupSettings = {defaultHourlyWage:'12.00',defaultBreakMinutes:30,defaultLocation:'Bar',lastStart:'20:00',lastEnd:'03:00'};
const round = m.parseBackup(JSON.stringify(m.makeBackup([t2], backupSettings)));
eq('Backup Round-Trip IDs', round.shifts.map(s=>s.id), ['t2']);
let threw=false; try {m.parseBackup('kaputt');} catch(e) {threw=true;} eq('Kaputtes Backup wirft',threw,true);

/* V2 A1–A9 */
const sunday = shift({id:'sun', start:m.localDateTime('2026-03-29','10:00',0).toISOString(), end:m.localDateTime('2026-03-29','14:00',0).toISOString()});
const weeks = m.weeksInMonth([sunday],2026,2);
ok('A1 Woche ab Montag + Mittwoch-Slice', weeks.some(w=>w.weekStartKey==='2026-03-23' && w.count===1));
ok('A1 Sonntag nicht aus Woche verloren', weeks.some(w=>w.weekStartKey==='2026-03-23' && w.netMinutes===240));
const month2 = m.breakdownMonth([t2],2026,2);
eq('A2 bar', month2.tipCashCents,4000);
eq('A2 karte', month2.tipCardCents,1000);
eq('A2 total', month2.totalCents,12800);
eq('A2 Quote 1NK', Number(month2.tipQuotaPercent.toFixed(1)),39.1);
eq('A2 Arbeitstage', month2.workDays,1);
eq('A2 Basis', month2.baseCents,7800);
const seriesA3 = m.monthlySeries([sunday],2027,0,3);
eq('A3 Jahresgrenze Monate', seriesA3.map(p=>p.key),['2026-11','2026-12','2027-01']);
ok('A3 Nullwerte lückenlos', seriesA3.slice(0,2).every(p=>p.totalCents===0 && p.netMinutes===0));
const seriesA4 = m.monthlySeries([],2026,2,3);
ok('A4 Quote-Lücke statt 0%', seriesA4.every(p=>p.quotaPercent===null));
eq('A5 absolut', m.compareValues(500,0), {absolute:500,percent:null});
eq('A5 Basis positiv', m.compareValues(120,100), {absolute:20,percent:20});
const weekday = m.weekdayBreakdown([sunday],2026,2);
eq('A6 Sonntag Index + Summe', [weekday[6].count,weekday.reduce((n,r)=>n+r.totalCents,0)], [1,m.calcShift(sunday).totalCents]);
const bar = shift({id:'bar', location:'Bar', tipCash:'10.00', hourlyWage:'10.00'});
const bar2 = shift({id:'bar2', location:'Bar', tipCash:'20.00', hourlyWage:'10.00'});
const eventShift = shift({id:'event', location:'Event', tipCash:'5.00'});
const noLocation = shift({id:'none', location:'', tipCash:'1.00'});
const locations = m.locationBreakdown([bar,bar2,eventShift,noLocation],2026,2);
const locSum = locations.reduce((n,r)=>n+r.totalCents,0);
eq('A7 Summe Ort = Monatssumme',locSum,m.breakdownMonth([bar,bar2,eventShift,noLocation],2026,2).totalCents);
ok('A7 Ohne Ort + Sammelzeile Bar', locations.some(r=>r.location==='Ohne Ort') && locations.some(r=>r.location==='Bar' && r.count===2));
const day1 = shift({id:'day1', start:m.localDateTime('2026-03-15','10:00',0).toISOString(),end:m.localDateTime('2026-03-15','12:00',0).toISOString(),tipCash:'10.00',hourlyWage:'10.00'});
const day1b = shift({id:'day1b',start:m.localDateTime('2026-03-15','14:00',0).toISOString(),end:m.localDateTime('2026-03-15','16:00',0).toISOString(),tipCash:'10.00',hourlyWage:'10.00'});
const day2 = shift({id:'day2',start:m.localDateTime('2026-03-16','10:00',0).toISOString(),end:m.localDateTime('2026-03-16','11:00',0).toISOString(),tipCash:'1.00'});
const high = m.highlights([day1,day1b,day2],2026,2);
eq('A8 bester Tag addiert Schichten',high.bestDay.date,'2026-03-15');
eq('A8 Betrag bester Tag',high.bestDay.totalCents,m.calcShift(day1).totalCents + m.calcShift(day1b).totalCents);
eq('A8 längste Schicht',high.longestShift.netMinutes,120);
/* A9 filter + format */
const january = shift({id:'jan',start:m.localDateTime('2027-01-02','10:00',0).toISOString(),end:m.localDateTime('2027-01-02','12:00',0).toISOString()});
const monthCsv = m.csvExportMonth([t2,january],2026,2);
ok('A9 nur Monat', !monthCsv.includes('02.01.2027') && monthCsv.includes('15.03.2026'));
eq('A9 Format bleibt', monthCsv.charCodeAt(0),0xFEFF);
/* Null-Monate und aktueller Monat */
eq('Monatssumme leer',m.breakdownMonth([],2026,2), {count:0,workDays:0,netMinutes:0,baseCents:0,tipCashCents:0,tipCardCents:0,tipCents:0,totalCents:0,effectiveHourlyCents:null,tipQuotaPercent:null,avgTipPerShiftCents:null,avgTotalPerShiftCents:null,tipKnownCount:0,tipUnknownCount:0,knownTotalCents:0,knownBaseCents:0,knownNetMinutes:0,salesCents:0,salesTipCents:0,salesTipPercent:null,shiftsWithSales:0,tipOutCents:0,tipGrossCents:0});
/* Schicht am Monatsübergang zählt nach start */
const overnightValid = shift({start:m.localDateTime('2026-03-31','22:00',0).toISOString(),end:m.localDateTime('2026-04-01','04:00',0).toISOString()});
eq('Monatsübergang nach Start',m.breakdownMonth([overnightValid],2026,2).count,1);
eq('Monatsübergang nicht in Folgemonat',m.breakdownMonth([overnightValid],2026,3).count,0);

/* Ausgaben (A10–A14) */
function expense(overrides) {
  return Object.assign({
    id: 'e1', date: '2026-03-15', category: 'weed', amount: '12.50',
    note: null, createdAt: '2026-03-15T10:00:00.000Z', updatedAt: '2026-03-15T10:00:00.000Z'
  }, overrides || {});
}
eq('A10 Ausgabe gültig', m.validateExpense(expense()), null);
eq('A10 Datum ungültig', m.validateExpense(expense({date:'2026-02-30'})), 'Das Datum ist ungültig.');
eq('A10 Kategorie unbekannt', m.validateExpense(expense({category:'kaffee'})), 'Unbekannte Kategorie.');
eq('A10 Betrag null', m.validateExpense(expense({amount:'0,00'})), 'Der Betrag muss größer als 0 sein.');
eq('A10 Betrag negativ', m.validateExpense(expense({amount:'-5,00'})), 'Der Betrag muss größer als 0 sein.');
eq('A10 Betrag ungültig', m.validateExpense(expense({amount:'abc'})), 'Bitte einen gültigen Betrag eingeben.');

const expenseList = [
  expense({id:'e1', date:'2026-03-15', category:'weed', amount:'12.50'}),
  expense({id:'e2', date:'2026-03-02', category:'essen', amount:'7.30'}),
  expense({id:'e3', date:'2026-03-20', category:'weed', amount:'5.00'}),
  expense({id:'e4', date:'2026-04-01', category:'koks', amount:'50.00'}),
  expense({id:'e5', date:'2026-03-31', category:'zigaretten', amount:'9.00', note:'Schachtel'})
];
const totals3 = m.expenseTotals(expenseList, 2026, 2);
eq('A11 Monatssumme', totals3.totalCents, 3380);
eq('A11 Anzahl', totals3.count, 4);
eq('A11 Weed summiert', totals3.byCategory.find(r=>r.key==='weed'), {key:'weed',label:'Weed',cents:1750,count:2});
eq('A11 April getrennt', m.expenseTotals(expenseList, 2026, 3).totalCents, 5000);
eq('A11 unbekannte Kategorie ignoriert', m.expenseTotals([expense({category:'kaffee', amount:'3.00'})], 2026, 2).totalCents, 0);
eq('A12 Monatsschlüssel', m.expenseMonthKey('2026-03-15'), '2026-03');
eq('A12 Liste absteigend', m.expensesInMonth(expenseList, 2026, 2).map(e=>e.date), ['2026-03-31','2026-03-20','2026-03-15','2026-03-02']);

const ausgabenCsv = m.csvExpenses(m.expensesInMonth(expenseList, 2026, 2));
eq('A13 CSV BOM', ausgabenCsv.charCodeAt(0), 0xFEFF);
ok('A13 CSV Kopf + Betrag', ausgabenCsv.includes('Datum;Kategorie;Betrag;Notiz') && ausgabenCsv.includes('15.03.2026;Weed;12,50;'));
ok('A13 CSV Notiz', ausgabenCsv.includes('31.03.2026;Zigaretten;9,00;Schachtel'));

const backupWithExpenses = m.makeBackup([t2], backupSettings, expenseList);
eq('A14 Backup enthält Ausgaben', backupWithExpenses.expenses.length, 5);
const roundExpenses = m.parseBackup(JSON.stringify(backupWithExpenses));
eq('A14 Round-Trip Ausgaben', roundExpenses.expenses.map(e=>e.id), ['e2','e1','e3','e5','e4']);
ok('A14 Round-Trip Betrag', roundExpenses.expenses.some(e=>e.id==='e2' && e.amount==='7.30'));
const oldBackup = m.parseBackup(JSON.stringify({formatVersion:1, shifts:[t2]}));
eq('A14 altes Backup ohne Ausgaben', oldBackup.expenses, []);
let brokeExpense = false;
try { m.parseBackup(JSON.stringify(m.makeBackup([t2], backupSettings, [expense({amount:'0'})]))); } catch (e) { brokeExpense = true; }
eq('A14 kaputte Ausgabe wirft', brokeExpense, true);

/* Privacy-Modus (P1–P3): fmtEUR maskiert nur die Anzeige, Daten bleiben gleich. */
eq('P1 fmtEUR normal', m.fmtEUR(1250), '12,50\u00A0€');
m.setAmountsHidden(true);
eq('P2 fmtEUR maskiert', m.fmtEUR(1250), '***');
eq('P2 fmtEUR maskiert 0', m.fmtEUR(0), '***');
eq('P2 CSV unverändert', m.csvExport([t2]).includes('128,00'), true);
m.setAmountsHidden(false);
eq('P3 fmtEUR wieder sichtbar', m.fmtEUR(1250), '12,50\u00A0€');

/* Schicht-Verknüpfung von Ausgaben (L1–L2) */
eq('L1 Ausgabe mit Schicht gültig', m.validateExpense(expense({shiftId:'shift-9'})), null);
eq('L1 SchichtId Zahl ungültig', m.validateExpense(expense({shiftId:42})), 'Ungültige Schicht.');
eq('L1 SchichtId leer ok', m.validateExpense(expense({shiftId:''})), null);
const linkedBackup = m.makeBackup([], backupSettings, [expense({shiftId:'shift-9'})]);
eq('L2 Roundtrip SchichtId', m.parseBackup(JSON.stringify(linkedBackup)).expenses[0].shiftId, 'shift-9');
eq('L2 Ausgabe ohne SchichtId wird null', m.parseBackup(JSON.stringify(m.makeBackup([], backupSettings, [expense()]))).expenses[0].shiftId, null);


/* Prognose nächster Monat (F1–F6): Trend + Monatsbasis, Band, Zukunftsschichten */
function wageShift(id, dateStr, tipEuro) {
  return shift({ id: id, start: m.localDateTime(dateStr, '18:00', 0).toISOString(),
    end: m.localDateTime(dateStr, '20:00', 0).toISOString(), breakMinutes: 0,
    hourlyWage: '0.00', tipCash: tipEuro + '.00', tipCard: '0.00' });
}
const fcNow = new Date(2026, 4, 15);
const constShifts = [wageShift('f1','2026-01-10',100), wageShift('f2','2026-02-10',100),
  wageShift('f3','2026-03-10',100), wageShift('f4','2026-04-10',100)];
const fc0 = m.forecastNextMonth(constShifts, [], 2026, 3, fcNow);
eq('F1 konstant Verdienst', fc0.earningsCents, 10000);
eq('F1 konstant Band 0', fc0.earningsBandCents, 0);
eq('F1 Zielmonat Mai', fc0.targetKey, '2026-05');
const trendShifts = [wageShift('t1','2026-01-10',100), wageShift('t2','2026-02-10',110),
  wageShift('t3','2026-03-10',120), wageShift('t4','2026-04-10',130)];
eq('F2 Trend +10/Monat → 140', m.forecastNextMonth(trendShifts, [], 2026, 3, fcNow).earningsCents, 14000);
const fcExp = [expense({id:'fx1', date:'2026-02-05', amount:'10.00'}),
  expense({id:'fx2', date:'2026-03-05', amount:'20.00'}), expense({id:'fx3', date:'2026-04-05', amount:'30.00'})];
eq('F3 Übrig = 140 − Ø20', m.forecastNextMonth(trendShifts, fcExp, 2026, 3, fcNow).remainingCents, 12000);
const fcFuture = m.forecastNextMonth(trendShifts.concat([wageShift('f9','2026-05-10',50)]), [], 2026, 3, fcNow);
eq('F4 Zukunftsschicht fest drin', fcFuture.earningsCents, 18548);
eq('F4 knownShiftCount', fcFuture.knownShiftCount, 1);
eq('F5 laufender Monat außen vor → Juni 150', m.forecastNextMonth(trendShifts, [], 2026, 4, fcNow).earningsCents, 15000);
const volatileShifts = [wageShift('v1','2026-01-10',100), wageShift('v2','2026-02-10',200),
  wageShift('v3','2026-03-10',100), wageShift('v4','2026-04-10',200)];
ok('F6 volatiles Band > 0', m.forecastNextMonth(volatileShifts, [], 2026, 3, fcNow).earningsBandCents > 0);
eq('F6 keine Historie → null', m.forecastNextMonth([], [], 2026, 3, fcNow), null);


/* Trinkgeld unbekannt (U1–U5): TG zählt 0 €, bleibt aus TG-Statistiken heraus */
const uKnown = shift({ id: 'u1', hourlyWage: '10.00', tipCash: '50.00', tipCard: '0.00' });
const uUnknown = shift({ id: 'u2', hourlyWage: '10.00', tipCash: '99.00', tipCard: '0.00', tipUnknown: true });
eq('U1 calc TG unbekannt = 0', m.calcShift(uUnknown).tipCents, 0);
eq('U1 calc Gesamt nur Grundlohn', m.calcShift(uUnknown).totalCents, 2000);
const uMonth = m.breakdownMonth([uKnown, uUnknown], 2026, 2);
eq('U2 Monat Gesamt inkl. Grundlohn', uMonth.totalCents, 9000);
eq('U2 TG-Summe nur bekannte', uMonth.tipCents, 5000);
eq('U2 Zähler bekannt/unbekannt', [uMonth.tipKnownCount, uMonth.tipUnknownCount], [1, 1]);
ok('U3 Quote nur über bekannte (71,43%)', Math.abs(uMonth.tipQuotaPercent - 71.428571) < 0.01, String(uMonth.tipQuotaPercent));
eq('U3 Ø TG nur bekannte', uMonth.avgTipPerShiftCents, 5000);
eq('U3 Ø Gesamt alle Schichten', uMonth.avgTotalPerShiftCents, 4500);
const uAll = m.breakdownMonth([uUnknown], 2026, 2);
eq('U4 nur unbekannt: Quote null', uAll.tipQuotaPercent, null);
eq('U4 nur unbekannt: Ø TG null', uAll.avgTipPerShiftCents, null);
eq('U5 validateRecord tipUnknown String', m.validateRecord(shift({ tipUnknown: 'ja' })), 'Trinkgeld unbekannt ist ungültig.');
eq('U5 validateRecord tipUnknown true ok', m.validateRecord(shift({ tipUnknown: true })), null);


/* Eigene Kategorien (K1–K4) + knownBaseCents für den Gehalt/TG-Split */
const customCats = [
  { id: 'c1', key: 'kaffee', label: 'Kaffee', color: '#C2703D' },
  { id: 'c2', key: 'essen', label: 'Essen', color: '#C9432E' }
];
const customList = [expense({ id: 'k1', date: '2026-03-03', category: 'kaffee', amount: '3.50' }),
  expense({ id: 'k2', date: '2026-03-04', category: 'kaffee', amount: '2.50' }),
  expense({ id: 'k3', date: '2026-03-05', category: 'essen', amount: '10.00' })];
const customTotals = m.expenseTotals(customList, 2026, 2, customCats);
eq('K1 eigene Kategorie summiert', customTotals.byCategory.find(r => r.key === 'kaffee'),
  { key: 'kaffee', label: 'Kaffee', cents: 600, count: 2, color: '#C2703D' });
eq('K1 unbekannte Kategorie ignoriert', m.expenseTotals(customList, 2026, 2).totalCents, 1000);
eq('K2 validate mit eigener Liste ok', m.validateExpense(expense({ category: 'kaffee' }), customCats), null);
eq('K2 validate ohne Liste abgelehnt', m.validateExpense(expense({ category: 'kaffee' })), 'Unbekannte Kategorie.');
const catBackup = m.makeBackup([], backupSettings, customList, customCats);
const catRound = m.parseBackup(JSON.stringify(catBackup));
eq('K3 Backup-Kategorien Roundtrip', catRound.categories.map(c => c.key), ['kaffee', 'essen']);
eq('K3 Backup-Ausgaben mit eigener Kategorie ok', catRound.expenses.length, 3);
eq('K4 knownBaseCents nur bekannte', m.breakdownMonth([uKnown, uUnknown], 2026, 2).knownBaseCents, 2000);


/* Jahres-Rückblick (Y1–Y3) */
const yr = m.yearReview([uKnown, uUnknown], [expense({})], 2026);
eq('Y1 Anzahl', yr.shiftCount, 2);
eq('Y1 Gesamtsumme', yr.totalCents, 9000);
ok('Y1 Quote nur bekannte', Math.abs(yr.tipQuotaPercent - 71.428571) < 0.01, String(yr.tipQuotaPercent));
eq('Y2 Ausgaben Jahr', yr.expensesTotalCents, 1250);
eq('Y2 bester Monat', yr.bestMonth && yr.bestMonth.key, '2026-03');
eq('Y3 Leerjahr', m.yearReview([], [], 1999).shiftCount, 0);


/* Onboarding-Bedingung (O1–O3) */
eq('O1 frisch -> anzeigen', m.shouldShowOnboarding({ onboardedAt: null, hasShifts: false, hasVenues: false, hasTemplates: false }), true);
eq('O2 erledigt -> nicht anzeigen', m.shouldShowOnboarding({ onboardedAt: '2026-01-01T00:00:00.000Z', hasShifts: false, hasVenues: false, hasTemplates: false }), false);
eq('O3 Bestand -> nicht anzeigen', m.shouldShowOnboarding({ onboardedAt: null, hasShifts: true, hasVenues: false, hasTemplates: false }), false);


/* Trinkgeld-Rekorde + Streaks (R1–R4) */
function tipShift(id, dateStr, tipEuro) {
  return shift({ id: id, start: m.localDateTime(dateStr, '18:00', 0).toISOString(),
    end: m.localDateTime(dateStr, '20:00', 0).toISOString(), breakMinutes: 0,
    hourlyWage: '0.00', tipCash: tipEuro + '.00', tipCard: '0.00' });
}
const trShifts = [tipShift('r1', '2026-03-10', 30), tipShift('r2', '2026-03-11', 50), tipShift('r3', '2026-03-12', 20)];
const trNow = new Date(2026, 2, 12, 21, 0);
const tr = m.tipRecords(trShifts, trNow);
eq('R1 beste Schicht', tr.bestShift && tr.bestShift.tipCents, 5000);
eq('R1 bester Tag', tr.bestDay && tr.bestDay.date, '2026-03-11');
eq('R1 bestes €/h', tr.bestHourly && tr.bestHourly.centsPerHour, 2500);
eq('R1 bester Monat', tr.bestMonth && tr.bestMonth.key, '2026-03');
eq('R2 aktuelle Serie 3', tr.currentStreakDays, 3);
eq('R2 längste Serie 3', tr.longestStreakDays, 3);
const rCandidate = tipShift('r4', '2026-03-13', 80);
eq('R3 Rekord gebrochen (alle drei)', m.brokenTipRecords(rCandidate, trShifts), ['shift', 'day', 'hourly']);
eq('R3 unbekannt bricht nie', m.brokenTipRecords(Object.assign({}, rCandidate, { tipUnknown: true }), trShifts), []);
eq('R3 schwache Schicht bricht nichts', m.brokenTipRecords(tipShift('r5', '2026-03-13', 5), trShifts), []);
eq('R4 Serie gerissen (2 Tage später)', m.tipRecords(trShifts, new Date(2026, 2, 15, 12, 0)).currentStreakDays, 0);


/* Monatsziel-Fortschritt (G1–G3) */
eq('G1 TG-Fortschritt 50%', m.goalProgress({ tipCents: 5000, totalCents: 9000 }, 10000, "tip").percent, 50);
eq('G1 Restbetrag', m.goalProgress({ tipCents: 5000, totalCents: 9000 }, 10000, "tip").remainingCents, 5000);
eq('G1 Gesamt-Art', m.goalProgress({ tipCents: 5000, totalCents: 9000 }, 10000, "total").currentCents, 9000);
eq('G2 erreicht', m.goalProgress({ tipCents: 10000, totalCents: 10000 }, 10000, "tip").reached, true);
eq('G2 kein Ziel -> null', m.goalProgress({ tipCents: 5, totalCents: 5 }, 0, "tip"), null);


/* Umsatz / TG-Quote auf Umsatz (S1–S3) */
const sKnown = Object.assign(tipShift('s1', '2026-03-10', 50), { sales: '500.00' });
const sUnknown = Object.assign(tipShift('s2', '2026-03-11', 10), { sales: '1000.00', tipUnknown: true });
const sMonth = m.breakdownMonth([sKnown, sUnknown], 2026, 2);
eq('S1 Umsatz nur bekannte TG-Schichten', sMonth.salesCents, 50000);
eq('S1 Schichten mit Umsatz', sMonth.shiftsWithSales, 1);
ok('S1 TG-Quote auf Umsatz 10%', Math.abs(sMonth.salesTipPercent - 10) < 0.001, String(sMonth.salesTipPercent));
eq('S2 Umsatz negativ ungültig', m.validateRecord(shift({ sales: '-5,00' })), 'Bitte einen gültigen Umsatz eingeben.');
ok('S3 CSV hat Umsatz-Spalten', m.csvExport([Object.assign({}, t2, { sales: '450.00' })]).includes('Umsatz;TG-Quote auf Umsatz (%)') && m.csvExport([Object.assign({}, t2, { sales: '450.00' })]).includes('450,00;11,1'));


/* Stempel-Rundung (Z1–Z3): x:45 bis x:15 -> volle Stunde */
eq('Z1 17:44 unverändert', m.roundClockTime(new Date(2026, 0, 1, 17, 44, 30)).getMinutes(), 44);
eq('Z1 17:45 -> 18:00', m.roundClockTime(new Date(2026, 0, 1, 17, 45)).getHours(), 18);
eq('Z2 18:15 -> 18:00', m.roundClockTime(new Date(2026, 0, 1, 18, 15)).getMinutes(), 0);
eq('Z2 18:16 unverändert', m.roundClockTime(new Date(2026, 0, 1, 18, 16)).getMinutes(), 16);
const zRoll = m.roundClockTime(new Date(2026, 0, 1, 23, 47));
eq('Z3 Tageswechsel 23:47 -> 00:00 Folgetag', [zRoll.getDate(), zRoll.getHours(), zRoll.getMinutes()], [2, 0, 0]);


/* Tip-Out (T1–T3): Netto-TG, Kappung, Validierung */
const toCalc = m.calcShift(shift({ id: 'to1', hourlyWage: '0.00', tipCash: '50.00', tipCard: '0.00', tipOut: '15.00' }));
eq('T1 Netto-TG nach Tip-Out', toCalc.tipCents, 3500);
eq('T1 Tip-Out ausgewiesen', toCalc.tipOutCents, 1500);
eq('T1 TG brutto', toCalc.tipGrossCents, 5000);
eq('T2 Tip-Out bei TG gekappt', m.calcShift(shift({ hourlyWage: '0.00', tipCash: '10.00', tipOut: '99.00' })).tipCents, 0);
eq('T3 validate Tip-Out negativ', m.validateRecord(shift({ tipOut: '-5,00' })), 'Bitte einen gültigen Tip-Out eingeben.');


/* Kalender-Matrix (C1–C3) */
const calJan = m.calendarMonth([], 2026, 0);
eq('C1 Vorspann Mo-Offset (Do=3)', calJan.slice(0, 3), [null, null, null]);
eq('C1 erster Tag ist der 1.', calJan[3].day, 1);
eq('C1 31 Tage im Januar', calJan.filter(Boolean).length, 31);
const calShifts = [Object.assign(tipShift('c9', '2026-01-05', 40), { hourlyWage: '10.00' })];
const calDay = m.calendarMonth(calShifts, 2026, 0).find((c) => c && c.date === '2026-01-05');
eq('C2 Tag mit Schicht summiert TG', [calDay.count, calDay.tipCents], [1, 4000]);
eq('C2 Tag ohne Schicht leer', m.calendarMonth(calShifts, 2026, 0).find((c) => c && c.date === '2026-01-06').count, 0);


/* Pro-Arbeitsort-Statistiken (V1–V2) */
const vsShifts = [
  Object.assign(tipShift('v1', '2026-03-10', 40), { hourlyWage: '10.00', location: 'Theke Nord' }),
  Object.assign(tipShift('v2', '2026-03-11', 100), { hourlyWage: '0.00', location: 'Café' }),
  Object.assign(tipShift('v3', '2026-03-12', 10), { hourlyWage: '0.00', location: null })
];
const vs = m.venueStats(vsShifts, 2026, 2);
eq('V1 Sortierung nach Summe', vs.map((r) => r.location), ['Café', 'Theke Nord', 'Ohne Ort']);
eq('V1 Café Summe + Quote', [vs[0].totalCents, vs[0].quotePercent], [10000, 100]);
eq('V1 Nord Ø pro Stunde', vs[1].perHourCents, 3000);
eq('V2 leerer Monat', m.venueStats([], 2026, 0), []);


/* CSV-Formel-Schutz (H1) */
ok('H1 CSV-Formel neutralisiert', m.csvExport([Object.assign({}, t2, { location: '=1+1', note: '@SUM(A1:B2)' })]).includes("'=1+1;'@SUM(A1:B2)"));


/* Startzeit-Presets als Uhrzeiten (U4–U5) */
eq('U4 Halbstunden um 15:12', m.clockPresetDates(new Date(2026, 0, 1, 15, 12)).map((d) => d.getHours() * 60 + d.getMinutes()), [900, 930, 960]);
eq('U4 Halbstunden um 15:47', m.clockPresetDates(new Date(2026, 0, 1, 15, 47)).map((d) => d.getHours() * 60 + d.getMinutes()), [930, 960, 990]);
const uRoll = m.clockPresetDates(new Date(2026, 0, 1, 23, 50));
eq('U5 Tageswechsel in Vorschau', [uRoll[2].getDate(), uRoll[2].getHours(), uRoll[2].getMinutes()], [2, 0, 30]);


/* €/h-Anzeige-Grundlagen (H2) */
eq('H2 knownNetMinutes nur bekannte', m.breakdownMonth([uKnown, uUnknown], 2026, 2).knownNetMinutes, 120);
eq('H2 beste Schicht €/h', tr.bestShift.perHourCents, 2500);


/* Tabs (Geliehenes) (L1–L3) */
const loanA = { id: 'l1', person: 'Marco', direction: 'out', amount: '50.00' };
const loanReps = [{ id: 'r1', loanId: 'l1', amount: '20.00' }];
eq('L1 Restbetrag', m.loanRemainingCents(loanA, loanReps), 3000);
eq('L1 Summen je Richtung', m.openLoansTotals([loanA, { id: 'l2', direction: 'in', amount: '30.00' }], loanReps), { outCents: 3000, inCents: 3000 });
eq('L2 validate leerer Name', m.validateLoan({ person: ' ', direction: 'out', amount: '10.00' }), 'Bitte einen Namen eingeben.');
eq('L2 validate ok', m.validateLoan({ person: 'Marco', direction: 'in', amount: '10,00' }), null);
eq('L3 Restbetrag nie negativ', m.loanRemainingCents(loanA, [{ id: 'r2', loanId: 'l1', amount: '99.00' }]), 0);

/* L4 Sparplan: Fälligkeit + Betrag pro Schicht (3 Schichten/Woche) */
const planToday = new Date(2026, 11, 14);
const debtLoan = { id: 'l9', person: 'Sven', direction: 'in', amount: '90.00', dueDate: '2026-12-28' };
eq('L4 parseDueDate ok', m.parseDueDate('2026-12-28').getDate(), 28);
eq('L4 parseDueDate ungültiger Tag', m.parseDueDate('2026-02-30'), null);
eq('L4 parseDueDate falsches Format', m.parseDueDate('28.12.2026'), null);
eq('L4 parseDueDate null', m.parseDueDate(null), null);
let plan14 = m.loanDuePlan(debtLoan, [], planToday, 3);
eq('L4 14 Tage: shiftsLeft', plan14.shiftsLeft, 6);
eq('L4 14 Tage: perShift', plan14.perShiftCents, 1500);
eq('L4 14 Tage: perWeek', plan14.perWeekCents, 4500);
eq('L4 14 Tage: daysLeft', plan14.daysLeft, 14);
eq('L4 14 Tage: nicht überfällig', plan14.overdue, false);
let plan7 = m.loanDuePlan({ ...debtLoan, dueDate: '2026-12-21' }, [], planToday, 3);
eq('L4 7 Tage: shiftsLeft', plan7.shiftsLeft, 3);
eq('L4 7 Tage: perShift', plan7.perShiftCents, 3000);
let plan6 = m.loanDuePlan({ ...debtLoan, dueDate: '2026-12-20' }, [], planToday, 3);
eq('L4 6 Tage: shiftsLeft aufgerundet', plan6.shiftsLeft, 3);
let plan1 = m.loanDuePlan({ ...debtLoan, dueDate: '2026-12-15' }, [], planToday, 3);
eq('L4 1 Tag: shiftsLeft mind. 1', plan1.shiftsLeft, 1);
eq('L4 1 Tag: perShift = Rest', plan1.perShiftCents, 9000);
eq('L4 1 Tag: perWeek gedeckelt', plan1.perWeekCents, 9000);
let plan0 = m.loanDuePlan({ ...debtLoan, dueDate: '2026-12-14' }, [], planToday, 3);
eq('L4 heute fällig: daysLeft 0', plan0.daysLeft, 0);
eq('L4 heute fällig: perShift = Rest', plan0.perShiftCents, 9000);
let planOver = m.loanDuePlan({ ...debtLoan, dueDate: '2026-12-11' }, [], planToday, 3);
eq('L4 überfällig flag', planOver.overdue, true);
eq('L4 überfällig daysLeft', planOver.daysLeft, -3);
eq('L4 überfällig perShift = Rest', planOver.perShiftCents, 9000);
let planNone = m.loanDuePlan({ id: 'l10', direction: 'in', amount: '90.00' }, [], planToday, 3);
eq('L4 ohne Fälligkeit: hasDue false', planNone.hasDue, false);
eq('L4 ohne Fälligkeit: perShift null', planNone.perShiftCents, null);
let planAfter = m.loanDuePlan(debtLoan, [{ id: 'rx', loanId: 'l9', amount: '30.00' }], planToday, 3);
eq('L4 nach Teilzahlung: Rest', planAfter.remainingCents, 6000);
eq('L4 nach Teilzahlung: perShift', planAfter.perShiftCents, 1000);
let planRound = m.loanDuePlan({ ...debtLoan, amount: '100.00' }, [], planToday, 3);
eq('L4 Rundung pro Schicht aufgerundet', planRound.perShiftCents, 1667);
let plan2pw = m.loanDuePlan(debtLoan, [], planToday, 2);
eq('L4 2 Schichten/Woche: shiftsLeft', plan2pw.shiftsLeft, 4);
eq('L4 2 Schichten/Woche: perShift', plan2pw.perShiftCents, 2250);
eq('L4 validate ungültige Fälligkeit', m.validateLoan({ person: 'Sven', direction: 'in', amount: '10.00', dueDate: '2026-13-01' }), 'Fälligkeitsdatum ist ungültig.');
eq('L4 validate gültige Fälligkeit', m.validateLoan({ person: 'Sven', direction: 'in', amount: '10.00', dueDate: '2026-12-28' }), null);

console.log('---');
console.log(`${checks-failures}/${checks} bestanden`);
if (failures) process.exit(1);
void month2;
