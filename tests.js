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
ok('T22 CSV-Zeile', csv.includes('15.03.2026;20:00;03:00;ja;30;6,50;12,00;78,00;40,00;10,00;50,00;128,00;19,69;Bar;'));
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
eq('Monatssumme leer',m.breakdownMonth([],2026,2), {count:0,workDays:0,netMinutes:0,baseCents:0,tipCashCents:0,tipCardCents:0,tipCents:0,totalCents:0,effectiveHourlyCents:null,tipQuotaPercent:null,avgTipPerShiftCents:null,avgTotalPerShiftCents:null});
/* Schicht am Monatsübergang zählt nach start */
const overnightValid = shift({start:m.localDateTime('2026-03-31','22:00',0).toISOString(),end:m.localDateTime('2026-04-01','04:00',0).toISOString()});
eq('Monatsübergang nach Start',m.breakdownMonth([overnightValid],2026,2).count,1);
eq('Monatsübergang nicht in Folgemonat',m.breakdownMonth([overnightValid],2026,3).count,0);

console.log('---');
console.log(`${checks-failures}/${checks} bestanden`);
if (failures) process.exit(1);
void month2;
