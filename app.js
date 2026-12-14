/* Schichtbuch Web – V2: installierbare PWA, Analytics & Monatsanalyse, offline.
   Oben: reine Logik (ohne DOM, per Node testbar). Unten: UI.
   Datenmodell kompatibel zur nativen App (Beträge als String, JSON-Backup). */
"use strict";

/* ================= Reine Logik ================= */

var eurFormatter = (typeof Intl !== "undefined")
  ? new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" })
  : null;

function pad2(n) { return String(n).padStart(2, "0"); }

/* Deutsche Betragseingabe → Cent. Leer = null. Ungültig = invalid. */
function parseMoneyStrict(text) {
  if (text === null || text === undefined) return { cents: null, invalid: false };
  var t = String(text).trim();
  if (!t) return { cents: null, invalid: false };
  var negative = false;
  if (t[0] === "-") { negative = true; t = t.slice(1); }
  else if (t[0] === "+") { t = t.slice(1); }
  if (!t || !/^[0-9.,]+$/.test(t)) return { cents: null, invalid: true };
  var norm;
  if (t.indexOf(",") >= 0) {
    var parts = t.split(",");
    if (parts.length !== 2) return { cents: null, invalid: true }; /* z. B. 12,3,4 */
    var intPart = parts[0].replace(/\./g, "");
    var fracPart = parts[1].replace(/\./g, "");
    if (!intPart && !fracPart) return { cents: null, invalid: true };
    norm = (intPart || "0") + "." + fracPart;
  } else if (t.indexOf(".") >= 0) {
    if (t.split(".").length !== 2) return { cents: null, invalid: true };
    norm = t;
  } else {
    norm = t;
  }
  var value = parseFloat(norm);
  if (!isFinite(value)) return { cents: null, invalid: true };
  var cents = Math.round(value * 100);
  return { cents: negative ? -cents : cents, invalid: false };
}

function centsOf(text) {
  var parsed = parseMoneyStrict(text);
  return parsed.cents === null ? 0 : parsed.cents;
}

/* Cent → Punkt-String für Speicherung/JSON: 1250 → "12.50" */
function moneyString(cents) { return (cents / 100).toFixed(2); }
/* Cent → Komma-String für Eingabe/CSV: 1250 → "12,50" */
function comma2String(cents) { return moneyString(cents).replace(".", ","); }

/* Privacy-Modus: Beträge als *** anzeigen (z. B. Schicht auf der Arbeit erfassen,
   ohne dass Umstehende Trinkgeld/Verdienst sehen). Nur Anzeige, Daten unverändert.
   Geräte-lokal (localStorage), wird nicht synchronisiert. */
var amountsHidden = false;
function setAmountsHidden(on) { amountsHidden = !!on; }

function fmtEUR(cents) {
  if (amountsHidden) return "***";
  if (eurFormatter) return eurFormatter.format(cents / 100);
  return comma2String(cents) + " €";
}

function fmtHours(netMinutes) {
  var sign = netMinutes < 0 ? "-" : "";
  var abs = Math.abs(netMinutes);
  return sign + Math.floor(abs / 60) + ":" + pad2(abs % 60) + " h";
}

function fmtDecimalHours(netMinutes) {
  return (netMinutes / 60).toFixed(2).replace(".", ",");
}

/* "HH:MM" <-> Minuten seit 00:00 */
function timeToMinutes(hhmm) {
  if (!hhmm) return null;
  var p = String(hhmm).split(":");
  return Number(p[0]) * 60 + Number(p[1] || 0);
}
function minutesToTime(minutes) {
  return pad2(Math.floor(minutes / 60)) + ":" + pad2(minutes % 60);
}

/* Lokal (Geräte-Zeitzone = Europe/Berlin beim Zielpublikum) */
function localDateTime(dateStr, timeStr, plusDays) {
  var d = String(dateStr).split("-").map(Number);
  var t = String(timeStr).split(":").map(Number);
  var date = new Date(d[0], d[1] - 1, d[2], t[0] || 0, t[1] || 0, 0, 0);
  if (plusDays) date.setDate(date.getDate() + plusDays);
  return date;
}
function dateInputValue(date) {
  return date.getFullYear() + "-" + pad2(date.getMonth() + 1) + "-" + pad2(date.getDate());
}
function timeInputValue(date) {
  return pad2(date.getHours()) + ":" + pad2(date.getMinutes());
}
function fmtDateDE(date) {
  return pad2(date.getDate()) + "." + pad2(date.getMonth() + 1) + "." + date.getFullYear();
}
function fmtDateShortDE(date) {
  var weekday = new Intl.DateTimeFormat("de-DE", { weekday: "short" }).format(date);
  return weekday + ", " + pad2(date.getDate()) + "." + pad2(date.getMonth() + 1) + ".";
}
function fmtTimeDE(date) { return pad2(date.getHours()) + ":" + pad2(date.getMinutes()); }
function monthKeyOf(date) { return date.getFullYear() + "-" + pad2(date.getMonth() + 1); }
function monthLabel(key) {
  var p = key.split("-").map(Number);
  return new Intl.DateTimeFormat("de-DE", { month: "long", year: "numeric" })
    .format(new Date(p[0], p[1] - 1, 1));
}
function monthShortLabel(year, monthIndex) {
  return new Intl.DateTimeFormat("de-DE", { month: "short" })
    .format(new Date(year, monthIndex, 1)).replace(".", "");
}
function lastSixMonths(fromDate) {
  var out = [];
  for (var i = 5; i >= 0; i--) {
    var d = new Date(fromDate.getFullYear(), fromDate.getMonth() - i, 1);
    out.push({ year: d.getFullYear(), month: d.getMonth(), key: monthKeyOf(d), isCurrent: i === 0 });
  }
  return out;
}

/* Tatsächlich verstrichene Minuten (Zeitumstellung zählt echt). */
function grossMinutesBetween(start, end) {
  return Math.round((end - start) / 60000);
}

/* Eine Schicht durchrechnen. Beträge in Cent (ganzzahlig, kein Float-Geld). */
function calcShift(shift) {
  var start = new Date(shift.start);
  var end = new Date(shift.end);
  var gross = grossMinutesBetween(start, end);
  var netMinutes = gross - (shift.breakMinutes || 0);
  var wageCents = shift.hourlyWage === null || shift.hourlyWage === undefined
    ? 0 : centsOf(shift.hourlyWage);
  var baseCents = Math.round(netMinutes * wageCents / 60);
  var tipGrossCents = shift.tipUnknown ? 0 : centsOf(shift.tipCash) + centsOf(shift.tipCard || "0.00");
  var tipOutCents = shift.tipUnknown ? 0 : centsOf(shift.tipOut || "0.00");
  var tipCents = Math.max(0, tipGrossCents - tipOutCents);
  return {
    grossMinutes: gross,
    netMinutes: netMinutes,
    baseCents: baseCents,
    tipCents: tipCents,
    tipGrossCents: tipGrossCents,
    tipOutCents: tipOutCents,
    totalCents: baseCents + tipCents,
    effectiveHourlyCents: netMinutes > 0 ? Math.round((baseCents + tipCents) * 60 / netMinutes) : null,
    isNextDay: dateInputValue(start) !== dateInputValue(end)
  };
}

/* Monat zählt nach Beginn der Schicht (Spec A6). monthIndex: 0–11 */
function shiftsInMonth(shifts, year, monthIndex) {
  return shifts.filter(function (shift) {
    var start = new Date(shift.start);
    return start.getFullYear() === year && start.getMonth() === monthIndex;
  });
}

/* Vollständige Monatsanalyse, reine Funktion. */
function breakdownMonth(shifts, year, monthIndex) {
  var selected = shiftsInMonth(shifts, year, monthIndex);
  var result = {
    count: 0, workDays: 0, netMinutes: 0,
    baseCents: 0, tipCashCents: 0, tipCardCents: 0, tipCents: 0, totalCents: 0,
    effectiveHourlyCents: null, tipQuotaPercent: null,
    avgTipPerShiftCents: null, avgTotalPerShiftCents: null,
    tipKnownCount: 0, tipUnknownCount: 0, knownTotalCents: 0, knownBaseCents: 0, knownNetMinutes: 0,
    salesCents: 0, salesTipCents: 0, salesTipPercent: null, shiftsWithSales: 0,
    tipOutCents: 0, tipGrossCents: 0
  };
  var workDays = {};
  selected.forEach(function (shift) {
    var calc = calcShift(shift);
    var start = new Date(shift.start);
    result.count += 1;
    workDays[dateInputValue(start)] = true;
    result.netMinutes += calc.netMinutes;
    result.baseCents += calc.baseCents;
    result.tipCashCents += centsOf(shift.tipCash);
    result.tipCardCents += centsOf(shift.tipCard || "0.00");
    result.tipCents += calc.tipCents;
    result.totalCents += calc.totalCents;
    if (shift.tipUnknown) result.tipUnknownCount += 1;
    else { result.tipKnownCount += 1; result.knownTotalCents += calc.totalCents; result.knownBaseCents += calc.baseCents; result.knownNetMinutes += calc.netMinutes; }
    if (!shift.tipUnknown && shift.sales !== null && shift.sales !== undefined && shift.sales !== "") {
      result.salesCents += centsOf(shift.sales);
      result.salesTipCents += calc.tipCents;
      result.shiftsWithSales += 1;
    }
    result.tipOutCents += calc.tipOutCents;
    result.tipGrossCents += calc.tipGrossCents;
  });
  result.workDays = Object.keys(workDays).length;
  if (result.netMinutes > 0) result.effectiveHourlyCents = Math.round(result.totalCents * 60 / result.netMinutes);
  if (result.knownTotalCents > 0) result.tipQuotaPercent = result.tipCents * 100 / result.knownTotalCents;
  if (result.salesCents > 0) result.salesTipPercent = result.salesTipCents * 100 / result.salesCents;
  if (result.count > 0) {
    result.avgTotalPerShiftCents = Math.round(result.totalCents / result.count);
  }
  if (result.tipKnownCount > 0) {
    result.avgTipPerShiftCents = Math.round(result.tipCents / result.tipKnownCount);
  }
  return result;
}

/* Rückwärtskompatible kompakte Monatssumme aus V1. */
function aggregateMonth(shifts, year, monthIndex) {
  var full = breakdownMonth(shifts, year, monthIndex);
  return { count: full.count, totalCents: full.totalCents, tipCents: full.tipCents, baseCents: full.baseCents, netMinutes: full.netMinutes };
}

/* absolut + prozentual; Prozentwert ist null, wenn die Basis 0 ist. */
function compareValues(current, previous) {
  var base = previous || 0;
  var currentValue = current || 0;
  return {
    absolute: currentValue - base,
    percent: base > 0 ? (currentValue - base) * 100 / base : null
  };
}

function monthShiftKey(year, monthIndex) { return year + "-" + pad2(monthIndex + 1); }
function monthFromKey(key) {
  var p = key.split("-").map(Number);
  return new Date(p[0], p[1] - 1, 1);
}
function addMonths(date, count) {
  var d = new Date(date.getFullYear(), date.getMonth() + count, 1);
  return d;
}
function monthStart(date) { return new Date(date.getFullYear(), date.getMonth(), 1); }

/* Letzte N Monate, lückenlos, endend mit endingMonthIndex (Jan 2027 sicher). */
function monthlySeries(shifts, endingYear, endingMonthIndex, count) {
  var total = count === undefined ? 12 : count;
  if (total <= 0) return [];
  var last = new Date(endingYear, endingMonthIndex, 1);
  var out = [];
  for (var offset = total - 1; offset >= 0; offset--) {
    var d = addMonths(last, -offset);
    var year = d.getFullYear();
    var monthIndex = d.getMonth();
    var kpi = breakdownMonth(shifts, year, monthIndex);
    var key = monthShiftKey(year, monthIndex);
    out.push({
      key: key, label: monthShortLabel(year, monthIndex), year: year, monthIndex: monthIndex,
      totalCents: kpi.totalCents, baseCents: kpi.baseCents, tipCents: kpi.tipCents,
      netMinutes: kpi.netMinutes, quotaPercent: kpi.tipQuotaPercent, count: kpi.count
    });
  }
  return out;
}

/* Prognose nächster Monat (Trend + Monatsbasis, klein und erklärbar):
   - Training: bis zu 24 abgeschlossene Monate ab der ersten aktiven Schicht;
     der laufende Monat zählt nicht mit (unvollständig).
   - Linearer Trend (Regression) + saisonaler Zuschlag je Kalendermonat,
     geschrumpft mit k/(k+1), damit Einzelmonate nicht übersteuern.
   - Band: ± RMSE der Trainingsresiduen (bei <4 Monaten: ±25% des Modells).
   - Bereits eingetragene Schichten im Zielmonat zählen fest; der Modellteil
     deckt nur die noch nicht abgedeckten Tage ab (keine Doppelzählung).
   - Cash in Tasch' = Verdienst-Prognose − Ø Ausgaben der letzten 3 Trainingsmonate.
   Gibt null zurück, wenn es noch keine aktive Schicht-Historie gibt. */
function forecastNextMonth(shifts, expenses, baseYear, baseMonthIndex, now) {
  var nowDate = now || new Date();
  function ym(idx) { return { year: Math.floor(idx / 12), month: ((idx % 12) + 12) % 12 }; }
  var baseIdx = baseYear * 12 + baseMonthIndex;
  var currentIdx = nowDate.getFullYear() * 12 + nowDate.getMonth();
  var trainingEndIdx = baseIdx >= currentIdx ? currentIdx - 1 : baseIdx;
  var targetIdx = baseIdx + 1;
  var firstIdx = -1, back, cand;
  for (back = 0; back < 36; back++) {
    cand = ym(trainingEndIdx - back);
    if (breakdownMonth(shifts, cand.year, cand.month).count > 0) firstIdx = trainingEndIdx - back;
  }
  if (firstIdx === -1) return null;
  var windowStartIdx = Math.max(firstIdx, trainingEndIdx - 23);
  var ys = [], calMonths = [], activeMonths = 0, idx;
  for (idx = windowStartIdx; idx <= trainingEndIdx; idx++) {
    var m = ym(idx);
    var bm = breakdownMonth(shifts, m.year, m.month);
    ys.push(bm.totalCents);
    calMonths.push(m.month);
    if (bm.count > 0) activeMonths += 1;
  }
  var n = ys.length;
  var meanY = ys.reduce(function (a, b) { return a + b; }, 0) / n;
  var slope = 0, intercept = meanY;
  if (n >= 3) {
    var meanX = (n - 1) / 2, sxy = 0, sxx = 0;
    for (var i = 0; i < n; i++) { sxy += (i - meanX) * (ys[i] - meanY); sxx += (i - meanX) * (i - meanX); }
    slope = sxx > 0 ? sxy / sxx : 0;
    intercept = meanY - slope * meanX;
  }
  var seasonalSum = [0,0,0,0,0,0,0,0,0,0,0,0], seasonalCount = [0,0,0,0,0,0,0,0,0,0,0,0];
  for (var j = 0; j < n; j++) {
    seasonalSum[calMonths[j]] += ys[j] - (intercept + slope * j);
    seasonalCount[calMonths[j]] += 1;
  }
  var seasonal = seasonalSum.map(function (sum, monthIndex) {
    var k = seasonalCount[monthIndex];
    return k > 0 ? (sum / k) * (k / (k + 1)) : 0;
  });
  var sq = 0;
  for (var r = 0; r < n; r++) {
    var fit = intercept + slope * r + seasonal[calMonths[r]];
    sq += Math.pow(ys[r] - fit, 2);
  }
  var rmse = n > 0 ? Math.sqrt(sq / n) : 0;
  var targetYM = ym(targetIdx);
  var targetX = targetIdx - windowStartIdx;
  var modelForecast = Math.max(0, intercept + slope * targetX + seasonal[targetYM.month]);
  var knownShifts = shiftsInMonth(shifts, targetYM.year, targetYM.month);
  var knownCents = knownShifts.reduce(function (sum, shift) { return sum + calcShift(shift).totalCents; }, 0);
  var coveredDays = {};
  knownShifts.forEach(function (shift) { coveredDays[dateInputValue(new Date(shift.start))] = true; });
  var daysInMonth = new Date(targetYM.year, targetYM.month + 1, 0).getDate();
  var coveredFrac = Math.min(1, Object.keys(coveredDays).length / daysInMonth);
  var earnings = knownCents + modelForecast * (1 - coveredFrac);
  var band = n >= 4 ? rmse * (1 - coveredFrac) : Math.abs(modelForecast) * 0.25 * (1 - coveredFrac);
  var expenseSum = 0;
  for (var e = 2; e >= 0; e--) {
    var em = ym(trainingEndIdx - e);
    expenseSum += expenseTotals(expenses, em.year, em.month).totalCents;
  }
  var expensesAvg = expenseSum / 3;
  return {
    targetYear: targetYM.year, targetMonthIndex: targetYM.month,
    targetKey: monthShiftKey(targetYM.year, targetYM.month),
    earningsCents: Math.round(earnings),
    earningsBandCents: Math.round(band),
    expensesAvgCents: Math.round(expensesAvg),
    remainingCents: Math.round(earnings - expensesAvg),
    knownShiftCents: knownCents, knownShiftCount: knownShifts.length,
    trainingMonths: n, activeMonths: activeMonths
  };
}

/* Jahres-Rückblick (Wrapped): reine Aggregation über ein Kalenderjahr.
   TG-Quoten nur über bekannte TG-Schichten, wie in breakdownMonth. */
function yearReview(shifts, expenses, year) {
  var selected = shifts.filter(function (shift) { return new Date(shift.start).getFullYear() === year; });
  var result = {
    year: year, shiftCount: 0, totalCents: 0, baseCents: 0, tipCents: 0,
    knownTotalCents: 0, knownBaseCents: 0, tipKnownCount: 0, tipUnknownCount: 0,
    tipQuotaPercent: null, netMinutes: 0, workDays: 0, avgTotalPerShiftCents: null,
    bestMonth: null, bestDay: null, longestShift: null, topVenue: null, topWeekday: null,
    expensesTotalCents: 0, expensesByCategory: {}, topExpenseCategory: null,
    salesCents: 0, salesTipCents: 0, salesTipPercent: null, shiftsWithSales: 0, tipOutCents: 0, knownNetMinutes: 0
  };
  var daySet = {}, dayTotals = {}, venueMap = {}, weekdayMap = {};
  selected.forEach(function (shift) {
    var calc = calcShift(shift);
    var start = new Date(shift.start);
    var dateKey = dateInputValue(start);
    result.shiftCount += 1;
    result.totalCents += calc.totalCents;
    result.baseCents += calc.baseCents;
    result.tipCents += calc.tipCents;
    result.netMinutes += calc.netMinutes;
    if (shift.tipUnknown) result.tipUnknownCount += 1;
    else { result.tipKnownCount += 1; result.knownTotalCents += calc.totalCents; result.knownBaseCents += calc.baseCents; result.knownNetMinutes += calc.netMinutes; }
    if (!shift.tipUnknown && shift.sales !== null && shift.sales !== undefined && shift.sales !== "") {
      result.salesCents += centsOf(shift.sales);
      result.salesTipCents += calc.tipCents;
      result.shiftsWithSales += 1;
    }
    result.tipOutCents += calc.tipOutCents;
    daySet[dateKey] = true;
    dayTotals[dateKey] = (dayTotals[dateKey] || 0) + calc.totalCents;
    var location = shift.location && shift.location.trim() ? shift.location.trim() : "Ohne Ort";
    if (!venueMap[location]) venueMap[location] = { location: location, count: 0, totalCents: 0 };
    venueMap[location].count += 1;
    venueMap[location].totalCents += calc.totalCents;
    var weekday = (start.getDay() + 6) % 7;
    weekdayMap[weekday] = (weekdayMap[weekday] || 0) + calc.totalCents;
    if (!result.longestShift || calc.netMinutes > result.longestShift.netMinutes) {
      result.longestShift = { date: dateKey, netMinutes: calc.netMinutes, start: shift.start };
    }
  });
  result.workDays = Object.keys(daySet).length;
  if (result.knownTotalCents > 0) result.tipQuotaPercent = result.tipCents * 100 / result.knownTotalCents;
  if (result.salesCents > 0) result.salesTipPercent = result.salesTipCents * 100 / result.salesCents;
  if (result.shiftCount > 0) result.avgTotalPerShiftCents = Math.round(result.totalCents / result.shiftCount);
  for (var monthIndex = 0; monthIndex < 12; monthIndex++) {
    var bm = breakdownMonth(shifts, year, monthIndex);
    if (bm.count > 0 && (!result.bestMonth || bm.totalCents > result.bestMonth.totalCents)) {
      result.bestMonth = { key: monthShiftKey(year, monthIndex), monthIndex: monthIndex, totalCents: bm.totalCents, count: bm.count };
    }
  }
  Object.keys(dayTotals).sort().forEach(function (key) {
    if (!result.bestDay || dayTotals[key] > result.bestDay.totalCents) result.bestDay = { date: key, totalCents: dayTotals[key] };
  });
  Object.keys(venueMap).forEach(function (key) {
    if (!result.topVenue || venueMap[key].totalCents > result.topVenue.totalCents) result.topVenue = venueMap[key];
  });
  Object.keys(weekdayMap).forEach(function (key) {
    if (!result.topWeekday || weekdayMap[key] > result.topWeekday.totalCents) {
      result.topWeekday = { weekday: Number(key), totalCents: weekdayMap[key] };
    }
  });
  (expenses || []).forEach(function (expense) {
    if (String(expense.date || "").slice(0, 4) === String(year)) {
      var cents = centsOf(expense.amount);
      result.expensesTotalCents += cents;
      result.expensesByCategory[expense.category] = (result.expensesByCategory[expense.category] || 0) + cents;
    }
  });
  var topCat = null;
  Object.keys(result.expensesByCategory).forEach(function (key) {
    if (!topCat || result.expensesByCategory[key] > result.expensesByCategory[topCat]) topCat = key;
  });
  if (topCat) result.topExpenseCategory = { key: topCat, cents: result.expensesByCategory[topCat] };
  return result;
}

function shouldShowOnboarding(state) {
  return !state.onboardedAt && !state.hasShifts && !state.hasVenues && !state.hasTemplates && !state.hasLoans;
}

/* Trinkgeld-Rekorde + Streaks (rein). TG-Metriken nur über bekannte Schichten. */
function tipRecords(shifts, now) {
  var nowDate = now || new Date();
  var known = shifts.filter(function (shift) { return !shift.tipUnknown; });
  var result = {
    bestDay: null, bestShift: null, bestHourly: null, bestMonth: null,
    currentStreakDays: 0, longestStreakDays: 0, knownShiftCount: known.length
  };
  var dayTips = {}, monthTips = {};
  known.forEach(function (shift) {
    var calc = calcShift(shift);
    var start = new Date(shift.start);
    var dateKey = dateInputValue(start);
    dayTips[dateKey] = (dayTips[dateKey] || 0) + calc.tipCents;
    var mk = monthShiftKey(start.getFullYear(), start.getMonth());
    monthTips[mk] = (monthTips[mk] || 0) + calc.tipCents;
    if (!result.bestShift || calc.tipCents > result.bestShift.tipCents) {
      result.bestShift = {
        id: shift.id || null, date: dateKey, tipCents: calc.tipCents,
        netMinutes: calc.netMinutes,
        perHourCents: calc.netMinutes > 0 ? Math.round(calc.tipCents * 60 / calc.netMinutes) : null
      };
    }
    if (calc.netMinutes > 0) {
      var perHour = Math.round(calc.tipCents * 60 / calc.netMinutes);
      if (!result.bestHourly || perHour > result.bestHourly.centsPerHour) {
        result.bestHourly = { id: shift.id || null, date: dateKey, centsPerHour: perHour, tipCents: calc.tipCents, netMinutes: calc.netMinutes };
      }
    }
  });
  Object.keys(dayTips).sort().forEach(function (key) {
    if (!result.bestDay || dayTips[key] > result.bestDay.tipCents) result.bestDay = { date: key, tipCents: dayTips[key] };
  });
  Object.keys(monthTips).sort().forEach(function (key) {
    if (!result.bestMonth || monthTips[key] > result.bestMonth.tipCents) result.bestMonth = { key: key, tipCents: monthTips[key] };
  });
  var days = {};
  shifts.forEach(function (shift) { days[dateInputValue(new Date(shift.start))] = true; });
  var sorted = Object.keys(days).sort();
  var longest = 0, run = 0, prevTime = null;
  sorted.forEach(function (key) {
    var t = new Date(key + "T12:00:00").getTime();
    run = (prevTime !== null && Math.round((t - prevTime) / 86400000) === 1) ? run + 1 : 1;
    if (run > longest) longest = run;
    prevTime = t;
  });
  result.longestStreakDays = longest;
  var todayKey = dateInputValue(nowDate);
  var yesterday = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate() - 1);
  var yesterdayKey = dateInputValue(yesterday);
  var endKey = days[todayKey] ? todayKey : (days[yesterdayKey] ? yesterdayKey : null);
  if (endKey) {
    var current = 0;
    var cursor = new Date(endKey + "T12:00:00");
    while (days[dateInputValue(cursor)]) {
      current += 1;
      cursor = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate() - 1);
    }
    result.currentStreakDays = current;
  }
  return result;
}

function brokenTipRecords(candidate, existingShifts) {
  if (!candidate || candidate.tipUnknown) return [];
  var when = new Date(candidate.start);
  var before = tipRecords(existingShifts, when);
  var after = tipRecords(existingShifts.concat([candidate]), when);
  var candidateDate = dateInputValue(when);
  var broken = [];
  if (before.bestShift && after.bestShift && after.bestShift.id === candidate.id &&
      after.bestShift.tipCents > before.bestShift.tipCents) broken.push("shift");
  if (before.bestDay && after.bestDay && after.bestDay.date === candidateDate &&
      after.bestDay.tipCents > before.bestDay.tipCents) broken.push("day");
  if (before.bestHourly && after.bestHourly && after.bestHourly.id === candidate.id &&
      after.bestHourly.centsPerHour > before.bestHourly.centsPerHour) broken.push("hourly");
  return broken;
}

function goalProgress(breakdown, goalCents, kind) {
  if (!goalCents || goalCents <= 0) return null;
  var current = kind === "total" ? breakdown.totalCents : breakdown.tipCents;
  var percent = current * 100 / goalCents;
  return {
    kind: kind === "total" ? "total" : "tip",
    goalCents: goalCents, currentCents: current,
    percent: Math.round(percent * 10) / 10,
    remainingCents: Math.max(0, goalCents - current),
    reached: current >= goalCents
  };
}

/* Stempel-Rundung: Zeiten von x:45 bis x:15 auf die volle Stunde x:00 runden
   (nur Clock-In/Out, nicht manuelle Eingaben). */
function roundClockTime(date) {
  var d = new Date(date.getTime());
  var minutes = d.getMinutes();
  if (minutes >= 45) {
    d.setMinutes(0, 0, 0);
    d.setHours(d.getHours() + 1);
  } else if (minutes <= 15) {
    d.setMinutes(0, 0, 0);
  }
  return d;
}

/* Kalender-Matrix eines Monats: null = Füllzelle vor dem 1. (Montag-Start). */
function calendarMonth(shifts, year, monthIndex) {
  var first = new Date(year, monthIndex, 1);
  var offset = (first.getDay() + 6) % 7;
  var daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  var byDay = {};
  shiftsInMonth(shifts, year, monthIndex).forEach(function (shift) {
    var key = dateInputValue(new Date(shift.start));
    var calc = calcShift(shift);
    if (!byDay[key]) byDay[key] = { tipCents: 0, totalCents: 0, count: 0, shiftId: shift.id || null };
    byDay[key].tipCents += calc.tipCents;
    byDay[key].totalCents += calc.totalCents;
    byDay[key].count += 1;
  });
  var cells = [];
  for (var i = 0; i < offset; i++) cells.push(null);
  for (var day = 1; day <= daysInMonth; day++) {
    var dateStr = year + "-" + pad2(monthIndex + 1) + "-" + pad2(day);
    cells.push(Object.assign({ date: dateStr, day: day, tipCents: 0, totalCents: 0, count: 0, shiftId: null }, byDay[dateStr] || {}));
  }
  return cells;
}

function venueStats(shifts, year, monthIndex) {
  var groups = {};
  shiftsInMonth(shifts, year, monthIndex).forEach(function (shift) {
    var location = shift.location && shift.location.trim() ? shift.location.trim() : "Ohne Ort";
    if (!groups[location]) groups[location] = { location: location, count: 0, totalCents: 0, tipCents: 0, netMinutes: 0 };
    var calc = calcShift(shift);
    var group = groups[location];
    group.count += 1;
    group.totalCents += calc.totalCents;
    group.tipCents += calc.tipCents;
    group.netMinutes += calc.netMinutes;
  });
  return Object.keys(groups).map(function (key) {
    var group = groups[key];
    group.quotePercent = group.totalCents > 0 ? group.tipCents * 100 / group.totalCents : null;
    group.perHourCents = group.netMinutes > 0 ? Math.round(group.totalCents * 60 / group.netMinutes) : null;
    return group;
  }).sort(function (a, b) { return b.totalCents - a.totalCents; });
}

/* Drei Startzeit-Marken im Halbstunden-Raster rund um jetzt (fuer die Startseite ohne Vorlagen). */
function clockPresetDates(now) {
  var base = new Date(now.getFullYear(), now.getMonth(), now.getDate(), now.getHours(), now.getMinutes() >= 30 ? 30 : 0, 0, 0);
  return [0, 30, 60].map(function (addMinutes) { return new Date(base.getTime() + addMinutes * 60000); });
}

/* Tabs (Geliehenes): Restbetrag + Summen je Richtung (rein). */
function loanRepaidCents(loanId, repayments) {
  return (repayments || []).filter(function (r) { return r.loanId === loanId; })
    .reduce(function (sum, r) { return sum + centsOf(r.amount); }, 0);
}
function loanRemainingCents(loan, repayments) {
  return Math.max(0, centsOf(loan.amount) - loanRepaidCents(loan.id, repayments));
}
function openLoansTotals(loans, repayments) {
  var out = 0, inn = 0;
  (loans || []).forEach(function (loan) {
    var remaining = loanRemainingCents(loan, repayments);
    if (loan.direction === "out") out += remaining;
    else inn += remaining;
  });
  return { outCents: out, inCents: inn };
}
function validateLoan(loan) {
  if (!loan || typeof loan !== "object") return "Der Tab fehlt.";
  if (!String(loan.person || "").trim()) return "Bitte einen Namen eingeben.";
  if (loan.direction !== "out" && loan.direction !== "in") return "Bitte wählen: verleihen oder leihen?";
  var amount = parseMoneyStrict(loan.amount);
  if (amount.invalid || amount.cents === null) return "Bitte einen gültigen Betrag eingeben.";
  if (amount.cents <= 0) return "Der Betrag muss größer als 0 sein.";
  if (loan.dueDate !== null && loan.dueDate !== undefined && loan.dueDate !== "" && !parseDueDate(loan.dueDate)) {
    return "Fälligkeitsdatum ist ungültig.";
  }
  return null;
}
/* Fälligkeitsdatum "YYYY-MM-DD" als lokale Date (Tag-Start), sonst null. */
function parseDueDate(value) {
  if (!value || typeof value !== "string") return null;
  var match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return null;
  var date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  if (isNaN(date.getTime()) || date.getFullYear() !== Number(match[1]) ||
      date.getMonth() !== Number(match[2]) - 1 || date.getDate() !== Number(match[3])) return null;
  return date;
}
/* Sparplan für Schulden (Richtung "in"): Wie viel pro Schicht zurücklegen,
   um die Fälligkeit zu treffen. Annahme: shiftsPerWeek Schichten (Standard 3).
   shiftsLeft = aufgerundete Schichten bis zum Termin (mind. 1, wenn offen & fällig).
   perShiftCents = Restbetrag / shiftsLeft (aufgerundet, damit es reicht). */
function loanDuePlan(loan, repayments, today, shiftsPerWeek) {
  var remaining = loan ? loanRemainingCents(loan, repayments) : 0;
  var perWeekCount = (typeof shiftsPerWeek === "number" && shiftsPerWeek > 0) ? shiftsPerWeek : 3;
  var due = loan ? parseDueDate(loan.dueDate) : null;
  var ref = today ? new Date(today.getFullYear(), today.getMonth(), today.getDate()) : new Date();
  ref = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate());
  var plan = {
    remainingCents: remaining, dueDate: due, hasDue: due !== null, settled: remaining <= 0,
    daysLeft: null, shiftsLeft: null, perShiftCents: null, perWeekCents: null,
    overdue: false, shiftsPerWeek: perWeekCount
  };
  if (!due) return plan;
  plan.daysLeft = Math.round((due - ref) / 86400000);
  if (plan.settled) { plan.shiftsLeft = 0; plan.perShiftCents = 0; plan.perWeekCents = 0; return plan; }
  if (plan.daysLeft < 0) {
    plan.overdue = true;
    plan.shiftsLeft = 0;
    plan.perShiftCents = remaining;
    plan.perWeekCents = remaining;
    return plan;
  }
  plan.shiftsLeft = Math.max(1, Math.ceil(plan.daysLeft / 7 * perWeekCount));
  plan.perShiftCents = Math.ceil(remaining / plan.shiftsLeft);
  plan.perWeekCents = Math.min(remaining, plan.perShiftCents * perWeekCount);
  return plan;
}

function mondayStart(date) {
  var day = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  var daysSinceMonday = (day.getDay() + 6) % 7;
  day.setDate(day.getDate() - daysSinceMonday);
  return day;
}

/* Wochen-Slices mit Montag-Start, überschneiden den gewählten Monat; Null-Wochen inklusive. */
function weeksInMonth(shifts, year, monthIndex) {
  var first = new Date(year, monthIndex, 1);
  var nextMonth = new Date(year, monthIndex + 1, 1);
  var starts = [];
  var monday = mondayStart(first);
  while (monday < nextMonth) {
    starts.push(new Date(monday));
    monday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 7);
  }
  var selected = shiftsInMonth(shifts, year, monthIndex);
  var groups = {};
  selected.forEach(function (shift) {
    var weekStart = mondayStart(new Date(shift.start));
    var key = dateInputValue(weekStart);
    if (!groups[key]) groups[key] = { count: 0, netMinutes: 0, tipCents: 0, totalCents: 0 };
    var calc = calcShift(shift);
    groups[key].count += 1;
    groups[key].netMinutes += calc.netMinutes;
    groups[key].tipCents += calc.tipCents;
    groups[key].totalCents += calc.totalCents;
  });
  return starts.map(function (weekStart) {
    var key = dateInputValue(weekStart);
    var values = groups[key] || { count: 0, netMinutes: 0, tipCents: 0, totalCents: 0 };
    return {
      weekStartKey: key,
      label: pad2(weekStart.getDate()) + "." + pad2(weekStart.getMonth() + 1) + ".",
      count: values.count, netMinutes: values.netMinutes, tipCents: values.tipCents, totalCents: values.totalCents
    };
  });
}

function weekdayBreakdown(shifts, year, monthIndex) {
  var rows = [];
  for (var i = 0; i < 7; i++) rows.push({ weekday: i, count: 0, netMinutes: 0, tipCents: 0, totalCents: 0 });
  shiftsInMonth(shifts, year, monthIndex).forEach(function (shift) {
    var start = new Date(shift.start);
    var weekday = (start.getDay() + 6) % 7; /* Mo = 0, So = 6 */
    var calc = calcShift(shift);
    rows[weekday].count += 1;
    rows[weekday].netMinutes += calc.netMinutes;
    rows[weekday].tipCents += calc.tipCents;
    rows[weekday].totalCents += calc.totalCents;
  });
  return rows;
}

function locationBreakdown(shifts, year, monthIndex) {
  var groups = {};
  shiftsInMonth(shifts, year, monthIndex).forEach(function (shift) {
    var location = shift.location && shift.location.trim() ? shift.location.trim() : "Ohne Ort";
    if (!groups[location]) groups[location] = { location: location, count: 0, netMinutes: 0, tipCents: 0, totalCents: 0 };
    var calc = calcShift(shift);
    groups[location].count += 1;
    groups[location].netMinutes += calc.netMinutes;
    groups[location].tipCents += calc.tipCents;
    groups[location].totalCents += calc.totalCents;
  });
  return Object.keys(groups).map(function (key) { return groups[key]; })
    .sort(function (a, b) { return b.totalCents - a.totalCents || a.location.localeCompare(b.location, "de-DE"); });
}

function dailyTotals(shifts, year, monthIndex) {
  var totals = {};
  shiftsInMonth(shifts, year, monthIndex).forEach(function (shift) {
    var key = dateInputValue(new Date(shift.start));
    totals[key] = (totals[key] || 0) + calcShift(shift).totalCents;
  });
  return totals;
}

function highlights(shifts, year, monthIndex) {
  var selected = shiftsInMonth(shifts, year, monthIndex);
  var totals = dailyTotals(shifts, year, monthIndex);
  var bestDayKey = null;
  Object.keys(totals).sort().forEach(function (key) {
    if (bestDayKey === null || totals[key] > totals[bestDayKey]) bestDayKey = key;
  });
  var longest = null;
  selected.forEach(function (shift) {
    var calc = calcShift(shift);
    if (!longest || calc.netMinutes > longest.netMinutes) {
      longest = {
        id: shift.id || null,
        date: dateInputValue(new Date(shift.start)),
        start: shift.start,
        netMinutes: calc.netMinutes
      };
    }
  });
  return {
    bestDay: bestDayKey === null ? null : { date: bestDayKey, totalCents: totals[bestDayKey] },
    longestShift: longest
  };
}

function csvExportMonth(shifts, year, monthIndex) {
  return csvExport(shiftsInMonth(shifts, year, monthIndex));
}

/* ---------- Ausgaben (reine Logik) ---------- */
var EXPENSE_CATEGORIES = [
  { key: "weed", label: "Weed" },
  { key: "koks", label: "Koks" },
  { key: "zigaretten", label: "Zigaretten" },
  { key: "essen", label: "Essen" },
  { key: "sonstiges", label: "Sonstiges" }
];
var EXPENSE_CATEGORY_KEYS = EXPENSE_CATEGORIES.map(function (cat) { return cat.key; });
var EXPENSE_CATEGORY_COLORS = { weed: "#5F8F4E", koks: "#8E6FB8", zigaretten: "#C2703D", essen: "#C9432E", sonstiges: "#8A8D93" };
var EXPENSE_COLOR_PRESETS = ["#5F8F4E", "#8E6FB8", "#C2703D", "#C9432E", "#3E7CB1", "#B98A2E", "#4E9A8F", "#A65A7C", "#8A8D93"];
function validCategoryColor(color) {
  return /^#[0-9a-f]{6}$/i.test(color || "") ? color : "#8A8D93";
}

function expenseCategoryLabel(key, categories) {
  var lists = categories && categories.length ? [categories, EXPENSE_CATEGORIES] : [EXPENSE_CATEGORIES];
  for (var l = 0; l < lists.length; l++) {
    for (var i = 0; i < lists[l].length; i++) {
      if (lists[l][i].key === key) return lists[l][i].label;
    }
  }
  return categories && categories.length ? String(key) : "Sonstiges";
}

function validateExpense(expense, categories) {
  if (!expense || typeof expense !== "object") return "Die Ausgabe fehlt.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(expense.date || "")) return "Das Datum ist ungültig.";
  var parsed = new Date(expense.date + "T12:00:00");
  if (isNaN(parsed.getTime()) || dateInputValue(parsed) !== expense.date) return "Das Datum ist ungültig.";
  var knownKeys = categories && categories.length ? categories.map(function (c) { return c.key; }) : EXPENSE_CATEGORY_KEYS;
  if (knownKeys.indexOf(expense.category) === -1) return "Unbekannte Kategorie.";
  var amount = parseMoneyStrict(expense.amount);
  if (amount.invalid || amount.cents === null) return "Bitte einen gültigen Betrag eingeben.";
  if (amount.cents <= 0) return "Der Betrag muss größer als 0 sein.";
  if (expense.shiftId !== null && expense.shiftId !== undefined && expense.shiftId !== "") {
    if (typeof expense.shiftId !== "string" || !expense.shiftId.trim()) return "Ungültige Schicht.";
  }
  return null;
}

function expenseMonthKey(dateString) {
  return /^\d{4}-\d{2}-\d{2}$/.test(dateString || "") ? dateString.slice(0, 7) : "";
}

function expensesInMonth(expenses, year, monthIndex) {
  var key = year + "-" + pad2(monthIndex + 1);
  return expenses.filter(function (expense) { return expenseMonthKey(expense.date) === key; })
    .sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; });
}

function expenseTotals(expenses, year, monthIndex, categories) {
  var rows = expensesInMonth(expenses, year, monthIndex);
  var catList = categories && categories.length ? categories : EXPENSE_CATEGORIES;
  var byCategory = catList.map(function (cat) {
    var row = { key: cat.key, label: cat.label, cents: 0, count: 0 };
    if (cat.color) row.color = cat.color;
    return row;
  });
  var byKey = {};
  byCategory.forEach(function (row) { byKey[row.key] = row; });
  var totalCents = 0;
  var count = 0;
  rows.forEach(function (expense) {
    var row = byKey[expense.category];
    if (!row) return;
    var cents = centsOf(expense.amount);
    totalCents += cents;
    row.cents += cents;
    row.count += 1;
    count += 1;
  });
  return { totalCents: totalCents, count: count, byCategory: byCategory };
}

function csvExpenses(expenses, categories) {
  var rows = expenses.slice().sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
  var lines = [["Datum", "Kategorie", "Betrag", "Notiz"]];
  rows.forEach(function (expense) {
    var displayDate = fmtDateDE(localDateTime(expense.date, "12:00", 0));
    lines.push([displayDate, expenseCategoryLabel(expense.category, categories), comma2String(centsOf(expense.amount)), expense.note || ""]);
  });
  return "\uFEFF" + lines.map(function (fields) {
    return fields.map(csvEscape).join(";");
  }).join("\n") + "\n";
}

function validateRecord(shift) {
  var start = new Date(shift.start);
  var end = new Date(shift.end);
  if (isNaN(start.getTime()) || isNaN(end.getTime())) return "Ein Datum ist ungültig.";
  if (end <= start) return "Ende muss nach dem Beginn liegen.";
  var gross = grossMinutesBetween(start, end);
  if (gross > 24 * 60) return "Die Schicht ist länger als 24 Stunden.";
  if (!(shift.breakMinutes >= 0)) return "Pause darf nicht negativ sein.";
  if (shift.breakMinutes >= gross) return "Die Pause ist länger als die Schicht oder gleich lang.";
  var amounts = [shift.tipCash, shift.tipCard || "0.00"];
  if (shift.hourlyWage !== null && shift.hourlyWage !== undefined) amounts.push(shift.hourlyWage);
  for (var i = 0; i < amounts.length; i++) {
    var parsed = parseMoneyStrict(amounts[i]);
    if (parsed.invalid) return "Bitte einen gültigen Betrag eingeben.";
    if (parsed.cents !== null && parsed.cents < 0) return "Betrag darf nicht negativ sein.";
  }
  if (shift.sales !== null && shift.sales !== undefined && shift.sales !== "") {
    var salesParsed = parseMoneyStrict(shift.sales);
    if (salesParsed.invalid || (salesParsed.cents !== null && salesParsed.cents < 0)) return "Bitte einen gültigen Umsatz eingeben.";
  }
  if (shift.tipOut !== null && shift.tipOut !== undefined && shift.tipOut !== "") {
    var tipOutParsed = parseMoneyStrict(shift.tipOut);
    if (tipOutParsed.invalid || (tipOutParsed.cents !== null && tipOutParsed.cents < 0)) return "Bitte einen gültigen Tip-Out eingeben.";
  }
  if (shift.tipUnknown !== undefined && typeof shift.tipUnknown !== "boolean") return "Trinkgeld unbekannt ist ungültig.";
  return null;
}

/* CSV wie in der nativen Spec (§5.1): Semikolon, Komma, BOM, RFC-4180. */
function csvEscape(field) {
  var s = String(field);
  if (/^[=+\-@|%]/.test(s)) s = "'" + s; /* Formel-Injektion in Excel verhindern */
  if (/[";\n\r]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
  return s;
}
function csvExport(shifts) {
  var header = "Datum;Beginn;Ende;Ende am Folgetag;Pause (Min.);Stunden netto;Stundenlohn;Grundlohn;Trinkgeld bar;Trinkgeld Karte;Trinkgeld gesamt;Gesamtverdienst;Eff. Stundenlohn;Ort;Notiz;Umsatz;TG-Quote auf Umsatz (%);Tip-Out";
  var sorted = shifts.slice().sort(function (a, b) { return new Date(a.start) - new Date(b.start); });
  var lines = [header];
  sorted.forEach(function (shift) {
    var calc = calcShift(shift);
    var start = new Date(shift.start);
    var end = new Date(shift.end);
    var fields = [
      fmtDateDE(start),
      fmtTimeDE(start),
      fmtTimeDE(end),
      calc.isNextDay ? "ja" : "nein",
      String(shift.breakMinutes || 0),
      fmtDecimalHours(calc.netMinutes),
      (shift.hourlyWage === null || shift.hourlyWage === undefined) ? "" : comma2String(centsOf(shift.hourlyWage)),
      comma2String(calc.baseCents),
      comma2String(centsOf(shift.tipCash)),
      comma2String(centsOf(shift.tipCard || "0.00")),
      comma2String(calc.tipCents),
      comma2String(calc.totalCents),
      calc.effectiveHourlyCents === null ? "" : comma2String(calc.effectiveHourlyCents),
      shift.location || "",
      shift.note || "",
      shift.sales ? comma2String(centsOf(shift.sales)) : "",
      (!shift.tipUnknown && shift.sales && centsOf(shift.sales) > 0)
        ? (Math.round(calc.tipCents * 1000 / centsOf(shift.sales)) / 10).toFixed(1).replace(".", ",") : "",
      comma2String(calc.tipOutCents)
    ];
    lines.push(fields.map(csvEscape).join(";"));
  });
  return "\uFEFF" + lines.join("\n") + "\n";
}

function makeBackup(shifts, settings, expenses, categories) {
  var sorted = shifts.slice().sort(function (a, b) { return new Date(a.start) - new Date(b.start); });
  var sortedExpenses = (expenses || []).slice().sort(function (a, b) {
    return a.date < b.date ? -1 : a.date > b.date ? 1 : 0;
  });
  var backup = {
    formatVersion: 1,
    app: "TipsyLedger",
    exportedAt: new Date().toISOString(),
    settings: {
      defaultHourlyWage: settings.defaultHourlyWage || null,
      defaultBreakMinutes: settings.defaultBreakMinutes || 0,
      defaultLocation: settings.defaultLocation || null,
      lastStartMinutes: timeToMinutes(settings.lastStart),
      lastEndMinutes: timeToMinutes(settings.lastEnd)
    },
    shifts: sorted,
    expenses: sortedExpenses
  };
  if (categories) backup.categories = categories;
  return backup;
}

function parseBackup(text) {
  var data;
  try { data = JSON.parse(text); }
  catch (e) { throw new Error("Die Datei konnte nicht als Backup gelesen werden."); }
  if (!data || data.formatVersion !== 1) {
    throw new Error("Dieses Backup wird nicht unterstützt (erwartet Format Version 1).");
  }
  if (!Array.isArray(data.shifts)) throw new Error("Im Backup fehlen die Schichten.");
  data.shifts.forEach(function (shift, index) {
    var error = validateRecord(shift);
    if (error) throw new Error("Schicht " + (index + 1) + " ist ungültig: " + error + " Nichts wurde importiert.");
    if (!shift.id) shift.id = newId();
  });
  if (data.categories === undefined) data.categories = [];
  if (!Array.isArray(data.categories)) throw new Error("Im Backup sind die Kategorien ungültig.");
  data.categories.forEach(function (category, index) {
    if (!category || typeof category !== "object" ||
        !/^[a-z0-9][a-z0-9_-]{0,39}$/.test(category.key || "") ||
        !String(category.label || "").trim()) {
      throw new Error("Kategorie " + (index + 1) + " ist ungültig. Nichts wurde importiert.");
    }
    if (!category.id) category.id = newId();
    category.color = validCategoryColor(category.color);
  });
  if (data.expenses === undefined) data.expenses = [];
  if (!Array.isArray(data.expenses)) throw new Error("Im Backup sind die Ausgaben ungültig.");
  data.expenses.forEach(function (expense, index) {
    var error = validateExpense(expense, EXPENSE_CATEGORIES.concat(data.categories));
    if (error) throw new Error("Ausgabe " + (index + 1) + " ist ungültig: " + error + " Nichts wurde importiert.");
    if (!expense.id) expense.id = newId();
    if (!expense.shiftId) expense.shiftId = null;
  });
  return data;
}

/* Zusammenführen: neuere updatedAt gewinnt, keine Duplikate. */
function mergeImport(existing, incoming) {
  var byId = {};
  incoming.forEach(function (shift) {
    var current = byId[shift.id];
    if (!current || new Date(shift.updatedAt) >= new Date(current.updatedAt)) byId[shift.id] = shift;
  });
  var existingById = {};
  existing.forEach(function (s) { existingById[s.id] = s; });
  var insert = [], replace = [], skipped = 0;
  Object.keys(byId).forEach(function (id) {
    var shift = byId[id];
    var current = existingById[id];
    if (!current) insert.push(shift);
    else if (new Date(shift.updatedAt) > new Date(current.updatedAt)) replace.push(shift);
    else skipped += 1;
  });
  return { insert: insert, replace: replace, skipped: skipped, imported: insert.length + replace.length };
}

function newId() {
  if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID();
  return "id-" + Date.now() + "-" + Math.random().toString(36).slice(2, 10);
}

/* ================= UI (nur im Browser) ================= */

var SHIFTS_KEY = "schichtbuch.shifts.v1";
var EXPENSES_KEY = "schichtbuch.expenses.v1";
var CATEGORIES_KEY = "schichtbuch.expenseCategories.v1";
var VENUES_KEY = "schichtbuch.venues.v1";
var TEMPLATES_KEY = "schichtbuch.shiftTemplates.v1";
var ACTIVE_SHIFT_KEY = "schichtbuch.activeShift.v1";
var LOANS_KEY = "schichtbuch.loans.v1";
var REPAYMENTS_KEY = "schichtbuch.loanRepayments.v1";
var SETTINGS_KEY = "schichtbuch.settings.v1";
var HIDE_AMOUNTS_KEY = "schichtbuch.hideAmounts.v1";
var VIEW_TITLES = { start: "Start", uebersicht: "Übersicht", schichten: "Schichten", ausgaben: "Ausgaben", analyse: "Analyse", einstellungen: "Einstellungen", rueckblick: "Dein Jahr", tabs: "Tabs" };
var REMOTE_SETTINGS_DEFAULTS = { defaultHourlyWage: null, defaultBreakMinutes: 0, defaultLocation: null, lastStart: "18:00", lastEnd: "02:00", displayName: null, onboardedAt: null, tipGoalCents: null, goalKind: "tip" };
var remoteMode = false;
var remoteShiftsSnapshot = [];
var remoteExpensesSnapshot = [];
var remoteSaveChain = Promise.resolve();
var remoteSyncPending = 0;
var remoteRender = null;
var remoteToken = "";

async function remoteRequest(method, path, payload) {
  var options = { method: method, cache: "no-store", headers: {} };
  if (remoteToken) options.headers.Authorization = "Bearer " + remoteToken;
  if (payload !== undefined) {
    options.headers["Content-Type"] = "application/json";
    options.body = JSON.stringify(payload);
  }
  var response = await window.fetch(path, options);
  var data = null;
  try { data = await response.json(); } catch (e) { /* leere Antworten ok */ }
  if (!response.ok) throw new Error((data && data.error) || "Serverfehler (" + response.status + ").");
  return data;
}

function consumeTokenFromLocation() {
  try { remoteToken = window.localStorage.getItem("schichtbuch.apiToken") || ""; } catch (e) { remoteToken = ""; }
  var params = new URLSearchParams(window.location.search);
  var supplied = params.get("token") || params.get("access_token");
  if (supplied) {
    remoteToken = supplied;
    try { window.localStorage.setItem("schichtbuch.apiToken", supplied); } catch (e) { /* RAM-Token */ }
    params.delete("token"); params.delete("access_token");
    var query = params.toString();
    var cleanUrl = window.location.pathname + (query ? "?" + query : "") + window.location.hash;
    if (window.history && window.history.replaceState) window.history.replaceState({}, "", cleanUrl);
  }
  if (remoteToken) {
    var manifest = document.querySelector('link[rel="manifest"]');
    if (manifest) manifest.href = "manifest.webmanifest?token=" + encodeURIComponent(remoteToken);
  }
}

function remoteReport(error) {
  var message = (error && error.message) || "Daten konnten nicht mit PostgreSQL synchronisiert werden.";
  var el = document.getElementById("settingsSuccess");
  if (el) { el.textContent = message; el.hidden = !message; }
  console.error(message);
}

async function persistRemoteShiftsNow(value) {
  var previousById = {}, nextById = {};
  remoteShiftsSnapshot.forEach(function (shift) { previousById[shift.id] = shift; });
  value.forEach(function (shift) { nextById[shift.id] = shift; });

  var removed = remoteShiftsSnapshot.filter(function (shift) { return !nextById[shift.id]; });
  var changed = value.filter(function (shift) {
    return !previousById[shift.id] || !shiftsEqual(previousById[shift.id], shift);
  });
  var operations = removed.map(function (shift) { return remoteRequest("DELETE", "api/shifts/" + shift.id); });
  changed.forEach(function (shift) { operations.push(remoteRequest("PUT", "api/shifts/" + shift.id, cloneValue(shift))); });
  await Promise.all(operations);
  remoteShiftsSnapshot = cloneValue(value);
}

function persistRemoteShifts(value) {
  var snapshot = cloneValue(value);
  remoteSyncPending += 1;
  remoteSaveChain = remoteSaveChain
    .then(function () { return persistRemoteShiftsNow(snapshot); })
    .catch(remoteReport)
    .finally(function () {
      remoteSyncPending -= 1;
      if (remoteRender) remoteRender();
    });
  return remoteSaveChain;
}

function cloneValue(value) { return JSON.parse(JSON.stringify(value)); }
function shiftsEqual(a, b) { return JSON.stringify(a) === JSON.stringify(b); }

async function persistRemoteExpensesNow(value) {
  var previousById = {}, nextById = {};
  remoteExpensesSnapshot.forEach(function (expense) { previousById[expense.id] = expense; });
  value.forEach(function (expense) { nextById[expense.id] = expense; });

  var removed = remoteExpensesSnapshot.filter(function (expense) { return !nextById[expense.id]; });
  var changed = value.filter(function (expense) {
    return !previousById[expense.id] || !shiftsEqual(previousById[expense.id], expense);
  });
  var operations = removed.map(function (expense) { return remoteRequest("DELETE", "api/expenses/" + expense.id); });
  changed.forEach(function (expense) { operations.push(remoteRequest("PUT", "api/expenses/" + expense.id, cloneValue(expense))); });
  await Promise.all(operations);
  remoteExpensesSnapshot = cloneValue(value);
}

function persistRemoteExpenses(value) {
  var snapshot = cloneValue(value);
  remoteSyncPending += 1;
  remoteSaveChain = remoteSaveChain
    .then(function () { return persistRemoteExpensesNow(snapshot); })
    .catch(remoteReport)
    .finally(function () {
      remoteSyncPending -= 1;
      if (remoteRender) remoteRender();
    });
  return remoteSaveChain;
}

function loadExpenses() {
  try {
    var raw = localStorage.getItem(EXPENSES_KEY);
    var data = raw ? JSON.parse(raw) : [];
    return Array.isArray(data) ? data : [];
  } catch (e) { return []; }
}
function saveExpenses(expenses) {
  if (remoteMode) { persistRemoteExpenses(expenses); return; }
  try { localStorage.setItem(EXPENSES_KEY, JSON.stringify(expenses)); } catch (e) { /* Quota: nur RAM */ }
}

function defaultExpenseCategories() {
  return EXPENSE_CATEGORIES.map(function (cat, i) {
    return {
      id: "00000000-0000-4000-8000-00000000000" + (i + 1),
      key: cat.key, label: cat.label,
      color: EXPENSE_CATEGORY_COLORS[cat.key] || "#8A8D93", updatedAt: null
    };
  });
}
function normalizeCategoryClient(cat) {
  if (!cat || typeof cat !== "object") return null;
  var key = String(cat.key || "").trim();
  var label = String(cat.label || "").trim();
  if (!/^[a-z0-9][a-z0-9_-]{0,39}$/.test(key) || !label) return null;
  return {
    id: cat.id || newId(), key: key, label: label,
    color: validCategoryColor(cat.color), updatedAt: cat.updatedAt || null
  };
}
function loadExpenseCategories() {
  try {
    var raw = localStorage.getItem(CATEGORIES_KEY);
    var data = raw ? JSON.parse(raw) : null;
    if (Array.isArray(data) && data.length) {
      var cleaned = data.map(normalizeCategoryClient).filter(Boolean);
      if (cleaned.length) return cleaned;
    }
  } catch (e) { /* Defaults unten */ }
  return defaultExpenseCategories();
}
function saveExpenseCategoriesLocal(list) {
  try { localStorage.setItem(CATEGORIES_KEY, JSON.stringify(list)); } catch (e) { /* nur RAM */ }
}
function loadListFromStorage(key) {
  try {
    var raw = localStorage.getItem(key);
    var data = raw ? JSON.parse(raw) : [];
    return Array.isArray(data) ? data : [];
  } catch (e) { return []; }
}
function saveListToStorage(key, list) {
  try { localStorage.setItem(key, JSON.stringify(list)); } catch (e) { /* nur RAM */ }
}
function loadActiveShiftLocal() {
  try {
    var raw = localStorage.getItem(ACTIVE_SHIFT_KEY);
    var data = raw ? JSON.parse(raw) : null;
    return data && data.startedAt ? data : null;
  } catch (e) { return null; }
}
function saveActiveShiftLocal(active) {
  try {
    if (active) localStorage.setItem(ACTIVE_SHIFT_KEY, JSON.stringify(active));
    else localStorage.removeItem(ACTIVE_SHIFT_KEY);
  } catch (e) { /* nur RAM */ }
}
function loadVenues() { return loadListFromStorage(VENUES_KEY); }
function saveVenuesLocal(list) { saveListToStorage(VENUES_KEY, list); }
function loadShiftTemplates() { return loadListFromStorage(TEMPLATES_KEY); }
function saveShiftTemplatesLocal(list) { saveListToStorage(TEMPLATES_KEY, list); }

function loadShifts() {
  try {
    var raw = localStorage.getItem(SHIFTS_KEY);
    var data = raw ? JSON.parse(raw) : [];
    return Array.isArray(data) ? data : [];
  } catch (e) { return []; }
}
function saveShifts(shifts) {
  if (remoteMode) { persistRemoteShifts(shifts); return; }
  try { localStorage.setItem(SHIFTS_KEY, JSON.stringify(shifts)); } catch (e) { /* Quota: nur RAM */ }
}

function loadSettings() {
  var defaults = { defaultHourlyWage: null, defaultBreakMinutes: 0, defaultLocation: null, lastStart: "18:00", lastEnd: "02:00" };
  try {
    var raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return defaults;
    var data = JSON.parse(raw);
    return {
      defaultHourlyWage: data.defaultHourlyWage || null,
      defaultBreakMinutes: data.defaultBreakMinutes || 0,
      defaultLocation: data.defaultLocation || null,
      lastStart: data.lastStart || "18:00",
      lastEnd: data.lastEnd || "02:00",
      displayName: data.displayName || null,
      onboardedAt: data.onboardedAt || null,
      tipGoalCents: typeof data.tipGoalCents === "number" ? data.tipGoalCents : null,
      goalKind: data.goalKind === "total" ? "total" : "tip"
    };
  } catch (e) { return defaults; }
}
function saveSettings(settings) {
  if (remoteMode) {
    remoteRequest("PUT", "api/settings", cloneValue(settings)).catch(function (error) {
      remoteReport(error);
    });
    return;
  }
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch (e) { /* Quota: nur RAM */ }
}

function loadAmountsHidden() {
  try { return window.localStorage.getItem(HIDE_AMOUNTS_KEY) === "1"; } catch (e) { return false; }
}
function saveAmountsHidden(on) {
  try { window.localStorage.setItem(HIDE_AMOUNTS_KEY, on ? "1" : "0"); } catch (e) { /* nur für diese Sitzung */ }
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    parseMoneyStrict: parseMoneyStrict, moneyString: moneyString, comma2String: comma2String,
    fmtEUR: fmtEUR, setAmountsHidden: setAmountsHidden, fmtHours: fmtHours, calcShift: calcShift, aggregateMonth: aggregateMonth,
    grossMinutesBetween: grossMinutesBetween, csvExport: csvExport, makeBackup: makeBackup,
    parseBackup: parseBackup, mergeImport: mergeImport, validateRecord: validateRecord,
    localDateTime: localDateTime, lastSixMonths: lastSixMonths,
    breakdownMonth: breakdownMonth, compareValues: compareValues, monthlySeries: monthlySeries, forecastNextMonth: forecastNextMonth, yearReview: yearReview, shouldShowOnboarding: shouldShowOnboarding, tipRecords: tipRecords, brokenTipRecords: brokenTipRecords, goalProgress: goalProgress, roundClockTime: roundClockTime, calendarMonth: calendarMonth, venueStats: venueStats, clockPresetDates: clockPresetDates, loanRemainingCents: loanRemainingCents,
    openLoansTotals: openLoansTotals, validateLoan: validateLoan, parseDueDate: parseDueDate, loanDuePlan: loanDuePlan,
    weeksInMonth: weeksInMonth, weekdayBreakdown: weekdayBreakdown, locationBreakdown: locationBreakdown,
    dailyTotals: dailyTotals, highlights: highlights, csvExportMonth: csvExportMonth,
    shiftsInMonth: shiftsInMonth, monthFromKey: monthFromKey,
    validateExpense: validateExpense, expenseTotals: expenseTotals, expensesInMonth: expensesInMonth,
    EXPENSE_COLOR_PRESETS: EXPENSE_COLOR_PRESETS, EXPENSE_CATEGORY_COLORS: EXPENSE_CATEGORY_COLORS,
    csvExpenses: csvExpenses, expenseCategoryLabel: expenseCategoryLabel,
    expenseMonthKey: expenseMonthKey, EXPENSE_CATEGORIES: EXPENSE_CATEGORIES
  };
}

if (typeof document !== "undefined") {
  document.addEventListener("DOMContentLoaded", init);
}

function init() {
  // Pinch-Zoom in der App unterbinden (iOS gesturestart/gesturechange).
  document.addEventListener("gesturestart", function (event) { event.preventDefault(); }, { passive: false });
  document.addEventListener("gesturechange", function (event) {
    if (event.scale !== 1) event.preventDefault();
  }, { passive: false });
  consumeTokenFromLocation();
  var shifts = loadShifts();
  var expenses = loadExpenses();
  var expenseCategories = loadExpenseCategories();
  var editingCategoryId = null;
  var selectedCatColor = EXPENSE_COLOR_PRESETS[0];
  var armedCategoryDeleteId = null;
  var venues = loadVenues();
  var shiftTemplates = loadShiftTemplates();
  var editingVenueId = null;
  var editingTemplateId = null;
  var selectedVenueColor = EXPENSE_COLOR_PRESETS[0];
  var armedVenueDeleteId = null;
  var armedTemplateDeleteId = null;
  var wrappedYear = new Date().getFullYear();
  var activeShift = loadActiveShiftLocal();
  var loans = loadListFromStorage(LOANS_KEY);
  var loanRepayments = loadListFromStorage(REPAYMENTS_KEY);
  var lastClockChangeAt = 0;
  var settings = loadSettings();
  setAmountsHidden(loadAmountsHidden());
  var dashboardMonth = monthStart(new Date());
  var expensesMonth = monthStart(new Date());
  var analyticsMonth = monthStart(new Date());
  var currentView = "start";
  var editingId = null;
  var deleteArmed = false;
  var editingExpenseId = null;
  var deleteExpenseArmed = false;
  var deleteAllArmed = false;
  var deferredInstallPrompt = null;

  function $(id) { return document.getElementById(id); }
  function escapeHtml(s) {
    return String(s === null || s === undefined ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function sortedDesc() {
    return shifts.slice().sort(function (a, b) { return new Date(b.start) - new Date(a.start); });
  }
  function shiftById(id) {
    return shifts.filter(function (s) { return s.id === id; })[0] || null;
  }
  function linkedExpensesFor(shiftId) {
    return expenses.filter(function (e) { return e.shiftId === shiftId; });
  }
  function linkedExpenseCents(shiftId) {
    return linkedExpensesFor(shiftId).reduce(function (sum, e) { return sum + centsOf(e.amount); }, 0);
  }
  function shiftOptionLabel(shift) {
    var st = new Date(shift.start), en = new Date(shift.end);
    return fmtDateShortDE(st) + " · " + fmtTimeDE(st) + "–" + fmtTimeDE(en) + (shift.location ? " · " + shift.location : "");
  }
  function shiftRowHtml(shift) {
    var calc = calcShift(shift);
    var start = new Date(shift.start);
    var end = new Date(shift.end);
    var timeText = fmtTimeDE(start) + "–" + fmtTimeDE(end) + (calc.isNextDay ? " +1" : "");
    var sub = timeText + " · " + fmtHours(calc.netMinutes) +
      (shift.location ? " · " + shift.location : "") +
      (shift.sales ? " · Umsatz " + fmtEUR(centsOf(shift.sales)) : "");
    var linkedCents = linkedExpenseCents(shift.id);
    var label = "Schicht " + fmtDateDE(start) + ", " + timeText + ", " + fmtHours(calc.netMinutes) +
      ", Verdienst gesamt " + fmtEUR(calc.totalCents) +
      (calc.effectiveHourlyCents === null ? "" : " (" + fmtEUR(calc.effectiveHourlyCents) + " pro Stunde)") +
      (linkedCents > 0 ? ", Ausgaben " + fmtEUR(linkedCents) + " abgezogen" : "") +
      (shift.tipUnknown ? ", Trinkgeld unbekannt" : "");
    return '<li><button type="button" class="shift-row" data-edit-id="' + escapeHtml(shift.id) +
      '" aria-label="' + escapeHtml(label) + '">' +
      '<span class="shift-row-main"><span class="shift-row-date">' + escapeHtml(fmtDateShortDE(start)) + "</span><br>" +
      '<span class="shift-row-sub">' + escapeHtml(sub) +
      (linkedCents > 0 ? ' · <span class="shift-row-expenses">−' + escapeHtml(fmtEUR(linkedCents)) + " Ausgaben</span>" : "") +
      '</span></span>' +
      '<span class="shift-row-side"><span class="shift-row-total">' + fmtEUR(calc.totalCents) +
      (calc.effectiveHourlyCents === null ? "" : ' <span class="amount-perhour">(' + escapeHtml(fmtEUR(calc.effectiveHourlyCents)) + "/h)</span>") +
      "</span><br>" +
      '<span class="shift-row-tip' + (shift.tipUnknown ? ' shift-row-tip--unknown' : '') + '">' +
      (shift.tipUnknown ? "TG unbekannt" : "davon TG " + fmtEUR(calc.tipCents) +
        (calc.tipOutCents > 0 ? " \u00b7 Tip-Out \u2212" + fmtEUR(calc.tipOutCents) : "")) + "</span></span></button></li>";
  }

  function expenseRowHtml(expense, insideShift) {
    var label = expenseCategoryLabel(expense.category, expenseCategories);
    var amount = centsOf(expense.amount);
    var date = new Date(expense.date + "T12:00:00");
    var linkedShift = expense.shiftId ? shiftById(expense.shiftId) : null;
    var aria = label + " " + fmtEUR(amount) + " am " + fmtDateDE(date) + (expense.note ? ", " + expense.note : "") +
      (linkedShift && !insideShift ? ", zur Schicht am " + fmtDateDE(new Date(linkedShift.start)) : "");
    return '<li><button type="button" class="shift-row" data-expense-id="' + escapeHtml(expense.id) +
      '" aria-label="' + escapeHtml(aria) + '">' +
      '<span class="shift-row-main"><span class="shift-row-date"><span class="cat-dot" style="background:' +
      escapeHtml(categoryColor(expense.category)) + '"></span>' + escapeHtml(label) + " · " + escapeHtml(fmtDateShortDE(date)) + "</span><br>" +
      '<span class="shift-row-sub">' + escapeHtml(expense.note || "ohne Notiz") +
      (linkedShift && !insideShift ? " · Schicht " + escapeHtml(fmtDateShortDE(new Date(linkedShift.start))) : "") +
      '</span></span>' +
      '<span class="shift-row-side"><span class="shift-row-total">' + fmtEUR(amount) + "</span></span></button></li>";
  }

  function fmtDecimal1(value) {
    return (value || 0).toLocaleString("de-DE", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  }
  function fmtPercent1(value) { return fmtDecimal1(value) + " %"; }
  function fmtSignedPercent1(value) {
    var v = value || 0;
    return (v > 0 ? "+" : v < 0 ? "−" : "") + fmtDecimal1(Math.abs(v)) + " %";
  }

  function comparisonHtml(current, previous, formatter) {
    var hasBase = previous !== null && previous !== undefined && previous > 0;
    if (!hasBase) return ""; /* kein Vergleich: nichts anzeigen statt Textwand */
    var comparison = compareValues(current || 0, previous);
    var direction = comparison.absolute > 0 ? "up" : comparison.absolute < 0 ? "down" : "zero";
    var arrow = comparison.absolute > 0 ? "▲" : comparison.absolute < 0 ? "▼" : "±";
    var percent = comparison.percent === null ? "" : " (" + fmtSignedPercent1(comparison.percent) + ")";
    return '<span class="delta delta--' + direction + '">' + arrow + " " +
      escapeHtml(formatter(Math.abs(comparison.absolute)) + percent) + "</span>";
  }

  function heroSplitHtml(month) {
    var quota = month.tipQuotaPercent;
    if (quota === null || quota === undefined) {
      return '<article class="kpi-card kpi-card--hero"><p class="kpi-label">TG-Anteil</p>' +
        '<p class="kpi-value">–</p><p class="forecast-band">Noch keine bekannten TG-Daten</p></article>';
    }
    var tipPct = Math.max(0, Math.min(100, quota));
    var basePct = 100 - tipPct;
    var circumference = 2 * Math.PI * 52;
    var gap = circumference * 0.008;
    var baseLen = Math.max(0, circumference * basePct / 100 - gap);
    var tipLen = Math.max(0, circumference * tipPct / 100 - gap);
    return '<article class="kpi-card kpi-card--hero"><p class="kpi-label">TG-Anteil</p>' +
      '<div class="hero-split-layout">' +
      '<div class="hero-donut-wrap"><svg class="hero-donut" viewBox="0 0 120 120" role="img" aria-label="Gehalt ' +
      escapeHtml(fmtPercent1(basePct)) + ", Trinkgeld " + escapeHtml(fmtPercent1(tipPct)) + '">' +
      '<circle class="donut-track" cx="60" cy="60" r="52"></circle>' +
      '<circle class="donut-base" cx="60" cy="60" r="52" stroke-dasharray="' + baseLen.toFixed(1) + " " +
      circumference.toFixed(1) + '"></circle>' +
      '<circle class="donut-tip" cx="60" cy="60" r="52" stroke-dasharray="' + tipLen.toFixed(1) + " " +
      circumference.toFixed(1) + '" stroke-dashoffset="' + (-baseLen).toFixed(1) + '"></circle></svg>' +
      '<div class="hero-donut-center" aria-hidden="true"><span class="hero-donut-value">' +
      escapeHtml(fmtPercent1(tipPct)) + '</span><span class="hero-donut-sub">TG</span></div></div>' +
      '<div class="hero-legend">' +
      '<span><span class="split-dot split-dot--base"></span>Gehalt ' + escapeHtml(fmtPercent1(basePct)) + "</span>" +
      '<span><span class="split-dot split-dot--tip"></span>TG ' + escapeHtml(fmtPercent1(tipPct)) + "</span>" +
      "</div></div></article>";
  }
  function perHourSuffix(centsPerHour) {
    return centsPerHour === null || centsPerHour === undefined ? "" :
      ' <span class="amount-perhour">(' + escapeHtml(fmtEUR(centsPerHour)) + "/h)</span>";
  }
  function kpiTile(label, value, current, previous, formatter, variant, suffixHtml) {
    var cls = "kpi-card" + (variant ? " " + variant : "");
    var comparison = comparisonHtml(current, previous, formatter);
    return '<article class="' + cls + '"><p class="kpi-label">' + escapeHtml(label) + '</p>' +
      '<p class="kpi-value">' + escapeHtml(value) + (suffixHtml || "") + '</p>' +
      '<p class="kpi-comparison">' + comparison + '</p>' +
      (comparison ? '<p class="kpi-sublabel">Vormonat</p>' : "") + "</article>";
  }

  function insightRow(label, value, deltaHtml) {
    return '<div class="insight-row"><span class="insight-label">' + escapeHtml(label) + '</span>' +
      '<strong class="insight-value">' + escapeHtml(value) + '</strong></div>' +
      (deltaHtml ? '<div class="insight-delta">' + deltaHtml + '</div>' : '');
  }

  function renderSimpleBars(containerId, points, valueFn, formatValue, ariaText, currentKey) {
    var el = document.getElementById(containerId);
    if (!el) return;
    var values = points.map(valueFn);
    var max = Math.max.apply(null, values.concat([1]));
    el.innerHTML = points.map(function (point, index) {
      var value = values[index];
      var pct = value > 0 ? Math.max(2, Math.round(value / max * 100)) : 0;
      var label = point.label || (point.key ? monthShortLabel(point.year, point.monthIndex) : point.weekStartKey || "");
      var current = currentKey && point.key === currentKey ? " hbar-row--current" : "";
      return '<div class="hbar-row' + current + '"><span class="hbar-label">' + escapeHtml(label) + '</span>' +
        '<span class="hbar-track"><span class="hbar-fill" style="width:' + pct + '%"></span></span>' +
        '<span class="hbar-value">' + escapeHtml(formatValue(value)) + '</span></div>';
    }).join("");
    el.setAttribute("aria-label", ariaText);
  }

  function renderChartC1(monthDate) {
    var year = monthDate.getFullYear(), monthIndex = monthDate.getMonth();
    var series = monthlySeries(analyseShifts(), year, monthIndex, 12);
    var aria = "Verdienst pro Monat: " + series.map(function (p) {
      return (p.label || monthShortLabel(p.year, p.monthIndex)) + " " + fmtEUR(p.totalCents);
    }).join(", ");
    renderSimpleBars("chartC1", series, function (p) { return p.totalCents; }, fmtEUR, aria, monthShiftKey(year, monthIndex));
  }

  function renderChartC2(monthDate) {
    var el = document.getElementById("chartC2");
    if (!el) return;
    var series = monthlySeries(analyseShifts(), monthDate.getFullYear(), monthDate.getMonth(), 12);
    var max = Math.max.apply(null, series.map(function (p) { return p.totalCents; }).concat([1]));
    el.innerHTML = series.map(function (point) {
      var basePct = max > 0 ? point.baseCents / max * 100 : 0;
      var tipPct = max > 0 ? point.tipCents / max * 100 : 0;
      var label = point.label || monthShortLabel(point.year, point.monthIndex);
      return '<div class="hbar-row"><span class="hbar-label">' + escapeHtml(label) + '</span>' +
        '<span class="hbar-track hbar-track--stacked"><span class="hbar-fill hbar-fill--base" style="width:' + basePct.toFixed(3) + '%"></span>' +
        '<span class="hbar-fill hbar-fill--tip" style="width:' + tipPct.toFixed(3) + '%"></span></span>' +
        '<span class="hbar-value">' + escapeHtml(fmtEUR(point.totalCents)) + '</span></div>';
    }).join("");
    el.setAttribute("aria-label", "Grundlohn und Trinkgeld pro Monat, gestapelt. " + series.map(function (p) {
      return monthShortLabel(p.year, p.monthIndex) + " Grundlohn " + fmtEUR(p.baseCents) + ", Trinkgeld " + fmtEUR(p.tipCents);
    }).join(", "));
  }

  function renderChartC3(monthDate, granularity) {
    var year = monthDate.getFullYear(), monthIndex = monthDate.getMonth();
    var series, heading;
    if (granularity === "week") {
      series = weeksInMonth(analyseShifts(), year, monthIndex);
      heading = "Stunden pro Woche, Wochenbeginn Montag";
    } else {
      series = monthlySeries(analyseShifts(), year, monthIndex, 12).map(function (point) {
        return { label: point.label, netMinutes: point.netMinutes };
      });
      heading = "Stunden pro Monat";
    }
    var aria = heading + ": " + series.map(function (p) {
      return (p.label || p.weekStartKey) + " " + fmtHours(p.netMinutes || 0);
    }).join(", ");
    renderSimpleBars("chartC3", series, function (p) { return p.netMinutes || 0; }, fmtHours, aria);
  }

  function renderChartC4(monthDate) {
    var el = document.getElementById("chartC4");
    if (!el) return;
    var series = monthlySeries(analyseShifts(), monthDate.getFullYear(), monthDate.getMonth(), 12);
    var n = series.length;
    var known = series.map(function (p, i) { return { point: p, index: i, value: p.quotaPercent }; })
      .filter(function (p) { return p.value !== null && p.value !== undefined; });
    var knownValues = known.map(function (p) { return p.value; });
    var maxValue = knownValues.length ? Math.max.apply(null, knownValues) : 0;
    var scaleMax = Math.max(10, Math.ceil(maxValue * 1.1 / 5) * 5);
    var W = 640, H = 190, padL = 44, padR = 12, padT = 12, padB = 28;
    var innerW = W - padL - padR, innerH = H - padT - padB;
    function x(i) { return padL + (n <= 1 ? innerW / 2 : i * innerW / (n - 1)); }
    function y(value) { return padT + innerH - (value / scaleMax * innerH); }
    var segments = [], currentSegment = [];
    series.forEach(function (point, i) {
      if (point.quotaPercent === null || point.quotaPercent === undefined) {
        if (currentSegment.length) { segments.push(currentSegment); currentSegment = []; }
      } else {
        currentSegment.push({ x: x(i), y: y(point.quotaPercent) });
      }
    });
    if (currentSegment.length) segments.push(currentSegment);
    var svg = '<svg class="line-chart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Trinkgeldquote in Prozent pro Monat als Linie. Monate ohne Verdienst haben keinen Punkt.">';
    [0, scaleMax / 2, scaleMax].forEach(function (tick) {
      var yy = y(tick);
      svg += '<line class="grid-line" x1="' + padL + '" x2="' + (W - padR) + '" y1="' + yy.toFixed(2) + '" y2="' + yy.toFixed(2) + '"></line>';
      svg += '<text class="axis-label" x="0" y="' + (yy + 4).toFixed(2) + '">' + escapeHtml(fmtDecimal1(tick)) + ' %</text>';
    });
    segments.forEach(function (segment) {
      if (segment.length === 1) return;
      var attr = segment.map(function (p) { return p.x.toFixed(2) + "," + p.y.toFixed(2); }).join(" ");
      svg += '<polyline class="quote-line" points="' + attr + '"></polyline>';
    });
    known.forEach(function (item) {
      var label = item.point.label || monthShortLabel(item.point.year, item.point.monthIndex);
      svg += '<circle class="quote-point" cx="' + x(item.index).toFixed(2) + '" cy="' + y(item.value).toFixed(2) + '" r="4"><title>' +
        escapeHtml(label + " " + fmtPercent1(item.value)) + '</title></circle>';
    });
    series.forEach(function (point, i) {
      var label = point.label || monthShortLabel(point.year, point.monthIndex);
      svg += '<text class="axis-label" x="' + x(i).toFixed(2) + '" y="' + (H - 5) + '" text-anchor="middle">' + escapeHtml(label) + '</text>';
    });
    svg += '</svg>';
    if (!known.length) svg = '<p class="empty-hint">Keine Quote vorhanden (kein Gesamtverdienst im Zeitraum).</p>';
    el.innerHTML = svg;
  }

  function renderBreakdown(month, previous) {
    function delta(current, previousValue, formatter) {
      if (current === null || current === undefined) return '<span class="delta delta--neutral">–</span>';
      return comparisonHtml(current, previousValue, formatter);
    }
    var html = [
      insightRow("Gesamtverdienst", fmtEUR(month.totalCents) +
        (month.effectiveHourlyCents === null ? "" : " (" + fmtEUR(month.effectiveHourlyCents) + "/h)"),
        delta(month.totalCents, previous.totalCents, fmtEUR)),
      insightRow("Grundlohn", fmtEUR(month.baseCents), delta(month.baseCents, previous.baseCents, fmtEUR)),
      insightRow("Trinkgeld bar", fmtEUR(month.tipCashCents), delta(month.tipCashCents, previous.tipCashCents, fmtEUR)),
      insightRow("Trinkgeld Karte", fmtEUR(month.tipCardCents), delta(month.tipCardCents, previous.tipCardCents, fmtEUR)),
      insightRow("Trinkgeld gesamt", fmtEUR(month.tipCents) +
        (month.knownNetMinutes > 0 ? " (" + fmtEUR(Math.round(month.tipCents * 60 / month.knownNetMinutes)) + "/h)" : ""),
        delta(month.tipCents, previous.tipCents, fmtEUR)),
      insightRow("Schichten", String(month.count), delta(month.count, previous.count, function (v) { return String(Math.round(v)); })),
      insightRow("Arbeitstage", String(month.workDays), delta(month.workDays, previous.workDays, function (v) { return String(Math.round(v)); })),
      insightRow("Stunden", fmtHours(month.netMinutes), delta(month.netMinutes, previous.netMinutes, fmtHours)),
      insightRow("Effektiver Stundenlohn", month.effectiveHourlyCents === null ? "–" : fmtEUR(month.effectiveHourlyCents),
        delta(month.effectiveHourlyCents, previous.effectiveHourlyCents, fmtEUR)),
      insightRow("TG-Quote", month.tipQuotaPercent === null ? "–" : fmtPercent1(month.tipQuotaPercent),
        delta(month.tipQuotaPercent, previous.tipQuotaPercent, fmtPercent1)),
      insightRow("Ø Trinkgeld pro Schicht", month.avgTipPerShiftCents === null ? "–" : fmtEUR(month.avgTipPerShiftCents),
        delta(month.avgTipPerShiftCents, previous.avgTipPerShiftCents, fmtEUR)),
      insightRow("Ø Gesamt pro Schicht", month.avgTotalPerShiftCents === null ? "–" : fmtEUR(month.avgTotalPerShiftCents),
        delta(month.avgTotalPerShiftCents, previous.avgTotalPerShiftCents, fmtEUR))
    ].join("") + (month.tipUnknownCount > 0 ?
      insightRow("Davon TG unbekannt", String(month.tipUnknownCount), '') : "");
    if (month.salesTipPercent !== null && month.salesTipPercent !== undefined) {
      html += insightRow("TG-Quote auf Umsatz (Ziel ~10 %)", fmtPercent1(month.salesTipPercent), "");
    }
    if (month.tipOutCents > 0) html += insightRow("Tip-Outs gesamt", "−" + fmtEUR(month.tipOutCents), "");
    if (month.count === 0) html = '<p class="inline-hint">Keine Schichten in diesem Monat.</p>' + html;
    document.getElementById("analyticsBreakdown").innerHTML = html;
  }

  function renderWeekdayBreakdown(monthDate) {
    var labels = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
    var rows = weekdayBreakdown(analyseShifts(), monthDate.getFullYear(), monthDate.getMonth());
    var max = Math.max.apply(null, rows.map(function (r) { return r.totalCents; }).concat([1]));
    document.getElementById("weekdayBreakdown").innerHTML = rows.map(function (row) {
      var pct = row.totalCents > 0 ? Math.max(2, Math.round(row.totalCents / max * 100)) : 0;
      return '<div class="data-block"><div class="data-row"><strong>' + labels[row.weekday] + '</strong>' +
        '<strong class="data-value">' + escapeHtml(fmtEUR(row.totalCents)) + '</strong></div>' +
        '<div class="mini-track"><span style="width:' + pct + '%"></span></div>' +
        '<p class="data-sub">' + row.count + ' Schichten · ' + escapeHtml(fmtHours(row.netMinutes)) + ' · TG ' + escapeHtml(fmtEUR(row.tipCents)) + '</p></div>';
    }).join("");
  }

  function renderLocationBreakdown(monthDate) {
    var rows = locationBreakdown(analyseShifts(), monthDate.getFullYear(), monthDate.getMonth());
    var el = document.getElementById("locationBreakdown");
    if (!rows.length) { el.innerHTML = '<p class="inline-hint">Keine Orte in diesem Monat.</p>'; return; }
    el.innerHTML = rows.map(function (row) {
      return '<div class="data-block"><strong>' + escapeHtml(row.location) + '</strong>' +
        '<div class="data-row"><span>' + row.count + ' Schichten · ' + escapeHtml(fmtHours(row.netMinutes)) + ' · TG ' + escapeHtml(fmtEUR(row.tipCents)) + '</span>' +
        '<strong class="data-value">' + escapeHtml(fmtEUR(row.totalCents)) + '</strong></div></div>';
    }).join("");
  }

  function renderHighlights(monthDate) {
    var result = highlights(analyseShifts(), monthDate.getFullYear(), monthDate.getMonth());
    var html = "";
    if (result.bestDay) {
      html += insightRow("Bester Tag", fmtDateDE(localDateTime(result.bestDay.date, "12:00", 0)), fmtEUR(result.bestDay.totalCents));
    } else { html += insightRow("Bester Tag", "–", ''); }
    if (result.longestShift) {
      html += insightRow("Längste Schicht", fmtDateDE(localDateTime(result.longestShift.date, "12:00", 0)), fmtHours(result.longestShift.netMinutes));
    } else { html += insightRow("Längste Schicht", "–", ''); }
    document.getElementById("monthHighlights").innerHTML = html;
  }

  function renderAnalyticsMonthShifts(monthDate) {
    var monthShifts = shiftsInMonth(analyseShifts(), monthDate.getFullYear(), monthDate.getMonth())
      .sort(function (a, b) { return new Date(a.start) - new Date(b.start); });
    var el = document.getElementById("analyticsMonthShifts");
    if (!monthShifts.length) { el.innerHTML = ""; return; }
    el.innerHTML = '<h2 class="section-title">Schichten in diesem Monat</h2>' +
      '<div class="card"><ul class="row-list">' + monthShifts.map(shiftRowHtml).join("") + '</ul></div>';
  }

  function currentHoursGranularity() {
    var hoursWeek = document.getElementById("hoursWeek");
    return hoursWeek && hoursWeek.getAttribute("aria-selected") === "true" ? "week" : "month";
  }

  function eurShort(cents) {
    if (amountsHidden) return "***";
    return new Intl.NumberFormat("de-DE", { maximumFractionDigits: 0 }).format(cents / 100) + " \u20ac";
  }
  function renderCalendar(monthDate) {
    var grid = $("calGrid");
    if (!grid) return;
    var cells = calendarMonth(analyseShifts(), monthDate.getFullYear(), monthDate.getMonth());
    var todayKey = dateInputValue(new Date());
    var bestTip = 0;
    cells.forEach(function (cell) { if (cell && cell.tipCents > bestTip) bestTip = cell.tipCents; });
    grid.innerHTML = cells.map(function (cell) {
      if (!cell) return '<span class="cal-cell cal-cell--blank" aria-hidden="true"></span>';
      var cls = "cal-cell" + (cell.count > 0 ? " has-shift" : "") +
        (cell.date === todayKey ? " is-today" : "") +
        (bestTip > 0 && cell.tipCents === bestTip ? " cal-cell--best" : "");
      var label = fmtDateDE(localDateTime(cell.date, "12:00", 0)) +
        (cell.count > 0 ? ", Trinkgeld " + fmtEUR(cell.tipCents) : ", keine Schicht") +
        (bestTip > 0 && cell.tipCents === bestTip ? ", bester Tag des Monats" : "");
      return '<button type="button" class="' + cls + '" data-cal-date="' + cell.date + '" aria-label="' + escapeHtml(label) + '">' +
        '<span class="cal-day">' + cell.day + "</span>" +
        (cell.count > 0 ? '<span class="cal-amount">' + escapeHtml(eurShort(cell.tipCents)) + "</span>" : "") +
        "</button>";
    }).join("");
  }
  $("calGrid").addEventListener("click", function (event) {
    var cell = event.target.closest("[data-cal-date]");
    if (!cell) return;
    var dateStr = cell.getAttribute("data-cal-date");
    var dayShifts = analyseShifts().filter(function (s) { return dateInputValue(new Date(s.start)) === dateStr; });
    dayShifts.sort(function (a, b) { return new Date(a.start) - new Date(b.start); });
    if (dayShifts.length) openEditor(dayShifts[0]);
    else openEditor(null, dateStr);
  });

  var analyseVenue = "";
  function analyseShifts() {
    if (!analyseVenue) return shifts.slice();
    if (analyseVenue === "__none") {
      return shifts.filter(function (s) { return !(s.location && s.location.trim()); });
    }
    return shifts.filter(function (s) { return (s.location || "").trim() === analyseVenue; });
  }
  function renderVenueFilter() {
    var wrap = $("venueFilter");
    if (!wrap) return;
    var names = [];
    venues.forEach(function (venue) {
      if (names.indexOf(venue.name) === -1) names.push(venue.name);
    });
    shifts.forEach(function (shift) {
      var loc = shift.location && shift.location.trim();
      if (loc && names.indexOf(loc) === -1) names.push(loc);
    });
    var hasNone = shifts.some(function (s) { return !(s.location && s.location.trim()); });
    function chip(val, label) {
      var sel = analyseVenue === val;
      return '<button type="button" class="chip' + (sel ? " is-selected" : "") +
        '" data-venue-filter="' + escapeHtml(val) + '" aria-pressed="' + sel + '">' + escapeHtml(label) + "</button>";
    }
    wrap.innerHTML = chip("", "Alle Läden") + names.map(function (name) { return chip(name, name); }).join("") +
      (hasNone ? chip("__none", "Ohne Ort") : "");
  }
  $("venueFilter").addEventListener("click", function (event) {
    var chipBtn = event.target.closest("[data-venue-filter]");
    if (!chipBtn) return;
    analyseVenue = chipBtn.getAttribute("data-venue-filter");
    renderAnalytics();
  });
  function renderVenueCompare() {
    var el = $("venueCompare");
    if (!el) return;
    var rows = venueStats(shifts, analyticsMonth.getFullYear(), analyticsMonth.getMonth());
    if (!rows.length) { el.innerHTML = '<p class="inline-hint">Keine Schichten in diesem Monat.</p>'; return; }
    el.innerHTML = rows.map(function (row) {
      var venue = venues.filter(function (v) { return v.name === row.location; })[0];
      var filtered = analyseVenue === row.location || (analyseVenue === "__none" && row.location === "Ohne Ort");
      var perHour = row.perHourCents === null ? "–" : fmtEUR(row.perHourCents) + "/h";
      var quote = row.quotePercent === null ? "–" : fmtPercent1(row.quotePercent);
      return '<div class="cat-row venue-compare-row' + (filtered ? " is-filtered" : "") + '">' +
        '<span class="cat-dot" style="background:' + escapeHtml(venue ? venue.color : "#8A8D93") + '"></span>' +
        '<span class="venue-compare-main"><span class="cat-row-label">' + escapeHtml(row.location) +
        " · " + row.count + "×</span>" +
        '<span class="venue-compare-sub">Ø ' + escapeHtml(perHour) + " · TG-Quote " + escapeHtml(quote) + "</span></span>" +
        '<strong class="data-value">' + escapeHtml(fmtEUR(row.totalCents)) + "</strong></div>";
    }).join("");
  }

  function renderAnalytics(granularity) {
    var monthDate = analyticsMonth;
    var year = monthDate.getFullYear(), monthIndex = monthDate.getMonth();
    var aShifts = analyseShifts();
    var month = breakdownMonth(aShifts, year, monthIndex);
    var previousDate = addMonths(monthDate, -1);
    var previous = breakdownMonth(aShifts, previousDate.getFullYear(), previousDate.getMonth());
    document.getElementById("analyticsMonthTitle").textContent = monthLabel(monthKeyOf(monthDate));
    document.getElementById("analyticsEmpty").hidden = aShifts.length > 0;
    document.getElementById("analyticsContent").hidden = aShifts.length === 0;
    renderVenueFilter();
    renderCalendar(monthDate);
    renderVenueCompare();
    renderBreakdown(month, previous);
    renderChartC1(monthDate);
    renderChartC2(monthDate);
    renderChartC3(monthDate, granularity || currentHoursGranularity());
    renderChartC4(monthDate);
    renderWeekdayBreakdown(monthDate);
    renderLocationBreakdown(monthDate);
    renderHighlights(monthDate);
    renderAnalyticsMonthShifts(monthDate);
  }

  function renderWrapped() {
    var content = $("wrappedContent");
    if (!content) return;
    $("wrappedTitle").textContent = String(wrappedYear);
    var r = yearReview(shifts, expenses, wrappedYear);
    if (!r.shiftCount && !r.expensesTotalCents) {
      content.innerHTML = '<div class="card"><p class="inline-hint">Noch keine Daten in ' + wrappedYear + ".</p></div>";
      return;
    }
    var weekdayLabels = ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"];
    var quota = r.tipQuotaPercent;
    var tipPct = quota === null ? 0 : Math.max(0, Math.min(100, quota));
    var splitHtml = quota === null ? "" :
      '<div class="split-bar"><span class="split-base" style="width:' + (100 - tipPct).toFixed(1) + '%"></span>' +
      '<span class="split-tip" style="width:' + tipPct.toFixed(1) + '%"></span></div>' +
      '<p class="split-legend"><span><span class="split-dot split-dot--base"></span>Gehalt ' +
      escapeHtml(fmtPercent1(100 - tipPct)) + '</span><span><span class="split-dot split-dot--tip"></span>TG ' +
      escapeHtml(fmtPercent1(tipPct)) + "</span></p>";
    var tiles = [
      kpiTile("Trinkgeld", fmtEUR(r.tipCents), r.tipCents, null, fmtEUR, null,
        perHourSuffix(r.knownNetMinutes > 0 ? Math.round(r.tipCents * 60 / r.knownNetMinutes) : null)),
      kpiTile("TG-Quote", quota === null ? "–" : fmtPercent1(quota), quota, null, fmtPercent1),
      kpiTile("Arbeitstage", String(r.workDays), r.workDays, null, function (v) { return String(Math.round(v)); }),
      kpiTile("Aus der Kasse genommen", fmtEUR(r.expensesTotalCents), r.expensesTotalCents, null, fmtEUR)
    ].join("");
    var rows = "";
    if (r.bestMonth) rows += insightRow("Bester Monat", monthLabel(r.bestMonth.key), fmtEUR(r.bestMonth.totalCents));
    if (r.bestDay) rows += insightRow("Bester Tag", fmtDateDE(localDateTime(r.bestDay.date, "12:00", 0)), fmtEUR(r.bestDay.totalCents));
    if (r.longestShift) rows += insightRow("Längste Schicht", fmtDateDE(localDateTime(r.longestShift.date, "12:00", 0)), fmtHours(r.longestShift.netMinutes));
    if (r.topWeekday) rows += insightRow("Stärkster Wochentag", weekdayLabels[r.topWeekday.weekday], fmtEUR(r.topWeekday.totalCents));
    if (r.topVenue) rows += insightRow("Top-Arbeitsort (" + r.topVenue.count + "×)", r.topVenue.location, fmtEUR(r.topVenue.totalCents));
    if (r.topExpenseCategory) rows += insightRow("Meiste Ausgabe-Kategorie", expenseCategoryLabel(r.topExpenseCategory.key, expenseCategories), fmtEUR(r.topExpenseCategory.cents));
    if (r.salesCents > 0) rows += insightRow("Umsatz gesamt", fmtEUR(r.salesCents), "");
    if (r.tipOutCents > 0) rows += insightRow("Tip-Outs gesamt", "−" + fmtEUR(r.tipOutCents), "");
    if (r.salesTipPercent !== null && r.salesTipPercent !== undefined) {
      rows += insightRow("TG-Quote auf Umsatz (Ziel ~10 %)", fmtPercent1(r.salesTipPercent), "");
    }
    if (r.tipUnknownCount > 0) rows += insightRow("Davon TG unbekannt", String(r.tipUnknownCount), "");
    content.innerHTML =
      '<div class="card wrapped-hero"><p class="wrapped-year">' + wrappedYear + "</p>" +
      (settings.displayName ? '<p class="wrapped-name">' + escapeHtml(settings.displayName) + "</p>" : "") +
      '<p class="wrapped-total">' + escapeHtml(fmtEUR(r.totalCents)) + "</p>" +
      '<p class="wrapped-sub">' + escapeHtml(fmtHours(r.netMinutes)) + " · " + r.shiftCount +
      (r.shiftCount === 1 ? " Schicht" : " Schichten") + " · Ø " +
      escapeHtml(r.avgTotalPerShiftCents === null ? "–" : fmtEUR(r.avgTotalPerShiftCents)) + " pro Schicht" +
      (r.netMinutes > 0 ? " \u00b7 " + escapeHtml(fmtEUR(Math.round(r.totalCents * 60 / r.netMinutes))) + "/h gesamt" : "") + "</p>" +
      splitHtml + "</div>" +
      '<div class="kpi-grid wrapped-grid">' + tiles + "</div>" +
      (rows ? '<h2 class="section-title">Superlative</h2><div class="card insights-card" style="margin-top:0">' + rows + "</div>" : "");
  }
  $("wrapPrev").addEventListener("click", function () { wrappedYear -= 1; renderWrapped(); });
  $("wrapNext").addEventListener("click", function () { wrappedYear += 1; renderWrapped(); });
  $("wrapToday").addEventListener("click", function () { wrappedYear = new Date().getFullYear(); renderWrapped(); });
  $("openWrappedBtn").addEventListener("click", function () { switchView("rueckblick"); renderWrapped(); });

  var RECORD_LABELS = { shift: "Beste Schicht", day: "Bester Tag", hourly: "Bestes €/h" };
  function recordLabelsText(broken) {
    return broken.map(function (key) { return RECORD_LABELS[key] || key; }).join(" · ");
  }
  function showRecordToast(broken) {
    var toast = $("recordToast");
    if (!toast || !broken.length) return;
    toast.textContent = "🔥 Neuer Rekord: " + recordLabelsText(broken) + "!";
    toast.hidden = false;
    requestAnimationFrame(function () { toast.classList.add("is-show"); });
    setTimeout(function () {
      toast.classList.remove("is-show");
      setTimeout(function () { toast.hidden = true; }, 350);
    }, 3400);
  }
  function spawnConfetti() {
    var box = $("quickConfetti");
    if (!box) return;
    var colors = ["#C2703D", "#5B2A4A", "#D98E5F", "#8E6FB8", "#F2EBEE"];
    var html = "";
    for (var i = 0; i < 18; i++) {
      html += '<span style="left:' + Math.round(Math.random() * 100) + "%;background:" +
        colors[i % colors.length] + ";animation-delay:" + Math.round(Math.random() * 350) + 'ms"></span>';
    }
    box.innerHTML = html;
  }
  function tipTile(label, value, sub, glow) {
    return '<div class="tip-tile' + (glow ? " tip-tile--record" : "") + '"><p class="tip-tile-label">' +
      (glow ? "🔥 " : "") + escapeHtml(label) + '</p><p class="tip-tile-value">' +
      escapeHtml(value) + '</p><p class="tip-tile-sub">' + escapeHtml(sub) + "</p></div>";
  }
  function renderTipCard() {
    var card = $("tipCard");
    if (!card) return;
    var r = tipRecords(shifts, new Date());
    if (!r.bestShift) { card.hidden = true; card.innerHTML = ""; return; }
    card.hidden = false;
    var streakText = r.currentStreakDays > 0 ? r.currentStreakDays : r.longestStreakDays;
    card.innerHTML =
      '<div class="tip-head"><h3 class="tip-title">Tip Records</h3><span class="tip-flame" aria-hidden="true">🔥</span></div>' +
      '<div class="tip-grid">' +
      tipTile("Bester Tag", fmtEUR(r.bestDay.tipCents), fmtDateShortDE(localDateTime(r.bestDay.date, "12:00", 0)), true) +
      tipTile("Beste Schicht", fmtEUR(r.bestShift.tipCents),
        fmtDateShortDE(localDateTime(r.bestShift.date, "12:00", 0)) +
        (r.bestShift.perHourCents ? " \u00b7 " + fmtEUR(r.bestShift.perHourCents) + "/h" : ""), true) +
      tipTile("Bestes €/h", fmtEUR(r.bestHourly.centsPerHour) + "/h", fmtDateShortDE(localDateTime(r.bestHourly.date, "12:00", 0)), false) +
      tipTile("Serie", "🔥 " + streakText + (streakText === 1 ? " Tag" : " Tage"),
        r.currentStreakDays > 0 ? "läuft gerade" : "längste Serie: " + r.longestStreakDays, r.currentStreakDays >= 3) +
      "</div>" +
      (r.bestMonth ? '<p class="tip-month-row">Bester Monat: <strong>' + escapeHtml(monthLabel(r.bestMonth.key)) +
        "</strong> · " + escapeHtml(fmtEUR(r.bestMonth.tipCents)) + " TG</p>" : "");
  }

  var goalEditing = false;
  var goalEditKind = "tip";
  var lastGoalMonth = null;
  function renderGoalCard(monthDate) {
    lastGoalMonth = monthDate;
    var month = breakdownMonth(shifts, monthDate.getFullYear(), monthDate.getMonth());
    var card = $("goalCard");
    if (!card) return;
    var goalCents = settings.tipGoalCents || 0;
    var kind = settings.goalKind === "total" ? "total" : "tip";
    if (goalEditing) {
      card.hidden = false;
      card.innerHTML = '<div class="goal-head"><h3 class="goal-title">Monatsziel</h3></div>' +
        '<p class="goal-edit-label">Zählt:</p><div class="goal-kinds">' +
        '<button type="button" class="chip' + (goalEditKind === "tip" ? " is-selected" : "") + '" data-goal-kind="tip" aria-pressed="' + (goalEditKind === "tip") + '">Trinkgeld</button>' +
        '<button type="button" class="chip' + (goalEditKind === "total" ? " is-selected" : "") + '" data-goal-kind="total" aria-pressed="' + (goalEditKind === "total") + '">Gesamtverdienst</button></div>' +
        '<label class="goal-amount-label" for="goalAmount">Betrag pro Monat</label>' +
        '<input class="quick-input goal-amount" id="goalAmount" type="text" inputmode="decimal" placeholder="z. B. 800,00" autocomplete="off">' +
        '<p class="form-error" id="goalError" role="alert" hidden></p>' +
        '<div class="goal-edit-btns"><button type="button" class="button button--prominent" id="goalSaveBtn">Speichern</button>' +
        '<button type="button" class="button button--ghost" id="goalCancelBtn">Abbrechen</button></div>';
      $("goalAmount").value = goalCents ? comma2String(goalCents) : "";
      return;
    }
    if (!goalCents) {
      card.hidden = false;
      card.innerHTML = '<div class="goal-head"><h3 class="goal-title">Monatsziel</h3></div>' +
        '<p class="goal-hint">Setze dir ein Trinkgeld- oder Verdienstziel für den Monat und sieh den Fortschritt.</p>' +
        '<button type="button" class="button button--prominent button--block" id="goalEditBtn">Ziel setzen</button>';
      return;
    }
    var progress = goalProgress(month, goalCents, kind);
    card.hidden = false;
    card.innerHTML =
      '<div class="goal-head"><h3 class="goal-title">Monatsziel ' + escapeHtml(monthLabel(monthKeyOf(lastGoalMonth))) + "</h3>" +
      '<span class="forecast-badge">' + (kind === "total" ? "Gesamtverdienst" : "Trinkgeld") + "</span></div>" +
      '<p class="goal-big">' + escapeHtml(fmtEUR(progress.currentCents)) +
      ' <span class="goal-of">von ' + escapeHtml(fmtEUR(progress.goalCents)) + "</span></p>" +
      '<div class="goal-bar"><span class="goal-bar-fill goal-bar-fill--' + kind +
      '" style="width:' + Math.min(100, progress.percent).toFixed(1) + '%"></span></div>' +
      '<p class="goal-row"><span>' + escapeHtml(fmtPercent1(progress.percent)) + " erreicht</span><span>" +
      (progress.reached ? "🎉 Ziel erreicht!" : "noch " + escapeHtml(fmtEUR(progress.remainingCents))) + "</span></p>" +
      '<button type="button" class="goal-edit-link" id="goalEditBtn">Ziel ändern</button>';
  }
  $("goalCard").addEventListener("click", function (event) {
    var kindBtn = event.target.closest("[data-goal-kind]");
    if (kindBtn) {
      goalEditKind = kindBtn.getAttribute("data-goal-kind");
      renderGoalCard(lastGoalMonth);
      return;
    }
    if (event.target.closest("#goalEditBtn")) {
      goalEditKind = settings.goalKind === "total" ? "total" : "tip";
      goalEditing = true;
      renderGoalCard(lastGoalMonth);
      return;
    }
    if (event.target.closest("#goalCancelBtn")) {
      goalEditing = false;
      renderGoalCard(lastGoalMonth);
      return;
    }
    if (event.target.closest("#goalSaveBtn")) {
      var parsed = parseMoneyStrict($("goalAmount").value);
      if (parsed.invalid || parsed.cents === null || parsed.cents <= 0) {
        var err = $("goalError");
        err.textContent = "Bitte einen Betrag über 0 € eingeben.";
        err.hidden = false;
        return;
      }
      settings.tipGoalCents = parsed.cents;
      settings.goalKind = goalEditKind;
      goalEditing = false;
      saveSettings(settings);
      render();
    }
  });

  function renderForecastCard(forecast) {
    var card = $("forecastCard");
    if (!card) return;
    if (!forecast) { card.hidden = true; card.innerHTML = ""; return; }
    card.hidden = false;
    var meta = ["Trend aus " + forecast.trainingMonths + (forecast.trainingMonths === 1 ? " Monat" : " Monaten")];
    if (forecast.knownShiftCount > 0) {
      meta.push("inkl. " + forecast.knownShiftCount + (forecast.knownShiftCount === 1 ? " eingetragener Schicht" : " eingetragener Schichten") +
        " (+" + fmtEUR(forecast.knownShiftCents) + " fest)");
    }
    meta.push("Ausgaben Ø (3 Mon.) " + fmtEUR(forecast.expensesAvgCents));
    card.innerHTML =
      '<div class="forecast-head"><h3 class="forecast-title">Prognose ' +
      escapeHtml(monthLabel(forecast.targetKey)) + '</h3><span class="forecast-badge">Schätzung</span></div>' +
      '<div class="forecast-grid">' +
        '<div><p class="forecast-label">Verdienst</p><p class="forecast-value">≈ ' + escapeHtml(fmtEUR(forecast.earningsCents)) + '</p>' +
        '<p class="forecast-band">Spanne ± ' + escapeHtml(fmtEUR(forecast.earningsBandCents)) + "</p></div>" +
        '<div><p class="forecast-label">Cash in Tasch\'</p><p class="forecast-value">≈ ' + escapeHtml(fmtEUR(forecast.remainingCents)) + "</p>" +
        '<p class="forecast-band">nach Ø Ausgaben</p></div>' +
      "</div>" +
      '<p class="forecast-meta">' + escapeHtml(meta.join(" · ")) + "</p>";
  }

  function renderDashboard() {
    renderClockCard();
    var monthDate = dashboardMonth;
    var year = monthDate.getFullYear(), monthIndex = monthDate.getMonth();
    var month = breakdownMonth(shifts, year, monthIndex);
    var previousDate = addMonths(monthDate, -1);
    var previous = breakdownMonth(shifts, previousDate.getFullYear(), previousDate.getMonth());
    var monthExpenses = expenseTotals(expenses, year, monthIndex);
    var previousExpenses = expenseTotals(expenses, previousDate.getFullYear(), previousDate.getMonth());
    var monthRemaining = month.totalCents - monthExpenses.totalCents;
    var previousRemaining = previous.totalCents - previousExpenses.totalCents;
    var shiftsAnywhere = shifts.length > 0;
    var anyData = shiftsAnywhere || expenses.length > 0;
    document.getElementById("dashboardMonthTitle").textContent = monthLabel(monthKeyOf(monthDate));
    document.getElementById("kpiGrid").innerHTML = [
      heroSplitHtml(month),
      kpiTile("Gesamtverdienst", fmtEUR(month.totalCents), month.totalCents, previous.totalCents, fmtEUR, null, perHourSuffix(month.effectiveHourlyCents)),
      kpiTile("Trinkgeld", fmtEUR(month.tipCents), month.tipCents, previous.tipCents, fmtEUR, null,
        perHourSuffix(month.knownNetMinutes > 0 ? Math.round(month.tipCents * 60 / month.knownNetMinutes) : null)),
      kpiTile("Ausgaben", fmtEUR(monthExpenses.totalCents), monthExpenses.totalCents, previousExpenses.totalCents, fmtEUR),
      kpiTile("Cash in Tasch'", fmtEUR(monthRemaining), monthRemaining, previousRemaining, fmtEUR, null,
        perHourSuffix(month.netMinutes > 0 ? Math.round(monthRemaining * 60 / month.netMinutes) : null)),
      kpiTile("Stunden", fmtHours(month.netMinutes), month.netMinutes, previous.netMinutes, fmtHours),
      kpiTile("Schichten", String(month.count), month.count, previous.count, function (v) { return String(Math.round(v)); })
    ].join("");
    renderTipCard();
    renderGoalCard(monthDate);
    document.getElementById("dashboardEmpty").hidden = anyData;
    document.getElementById("dashboardMonthSection").hidden = !anyData;
    var forecast = forecastNextMonth(shifts, expenses, year, monthIndex, new Date());
    renderForecastCard(forecast);

    var insights = [
      insightRow("Effektiver Stundenlohn inkl. Trinkgeld",
        month.effectiveHourlyCents === null ? "–" : fmtEUR(month.effectiveHourlyCents),
        month.effectiveHourlyCents === null ? '' : comparisonHtml(month.effectiveHourlyCents, previous.effectiveHourlyCents, fmtEUR)),
      insightRow("Ø Gesamt pro Schicht", month.avgTotalPerShiftCents === null ? "–" : fmtEUR(month.avgTotalPerShiftCents),
        month.avgTotalPerShiftCents === null ? '' : comparisonHtml(month.avgTotalPerShiftCents, previous.avgTotalPerShiftCents, fmtEUR)),
      insightRow("Ø Trinkgeld pro Schicht", month.avgTipPerShiftCents === null ? "–" : fmtEUR(month.avgTipPerShiftCents),
        month.avgTipPerShiftCents === null ? '' : comparisonHtml(month.avgTipPerShiftCents, previous.avgTipPerShiftCents, fmtEUR)),
      insightRow("TG-Quote", month.tipQuotaPercent === null ? "–" : fmtPercent1(month.tipQuotaPercent),
        month.tipQuotaPercent === null ? '' : comparisonHtml(month.tipQuotaPercent, previous.tipQuotaPercent, fmtPercent1)),
      insightRow("Arbeitstage", String(month.workDays), '')
    ];
    if (month.salesTipPercent !== null && month.salesTipPercent !== undefined) {
      insights.push(insightRow("TG-Quote auf Umsatz (Ziel ~10 %)", fmtPercent1(month.salesTipPercent), ""));
    }
    if (month.tipOutCents > 0) {
      insights.push(insightRow("Tip-Outs gesamt", "−" + fmtEUR(month.tipOutCents), ""));
    }
    if (month.tipUnknownCount > 0) insights.push(insightRow("Davon TG unbekannt", String(month.tipUnknownCount), ''));
    if (shiftsAnywhere && month.count === 0) insights.unshift('<p class="inline-hint">In diesem Monat noch keine Schichten.</p>');
    document.getElementById("monthInsights").innerHTML = insights.join("");

    var series = monthlySeries(shifts, year, monthIndex, 6);
    var max = Math.max.apply(null, series.map(function (p) { return p.totalCents; })
      .concat([(forecast ? forecast.earningsCents : 0), 1]));
    var currentKey = monthShiftKey(year, monthIndex);
    document.getElementById("monthBars").innerHTML = series.map(function (point) {
      var pct = point.totalCents > 0 ? Math.max(2, Math.round(point.totalCents / max * 100)) : 0;
      var label = point.label || monthShortLabel(point.year, point.monthIndex);
      return '<button type="button" class="hbar-row hbar-row--clickable' + (point.key === currentKey ? ' hbar-row--current' : '') +
        '" data-month-key="' + escapeHtml(point.key) + '" aria-label="Analyse ' + escapeHtml(monthLabel(point.key)) + ', ' + escapeHtml(fmtEUR(point.totalCents)) + '">' +
        '<span class="hbar-label">' + escapeHtml(label) + '</span>' +
        '<span class="hbar-track"><span class="hbar-fill" style="width:' + pct + '%"></span></span>' +
        '<span class="hbar-value">' + escapeHtml(fmtEUR(point.totalCents)) + '</span></button>';
    }).join("") + (forecast ?
      '<div class="hbar-row hbar-row--forecast"><span class="hbar-label">' +
      escapeHtml(monthShortLabel(forecast.targetYear, forecast.targetMonthIndex)) + '</span>' +
      '<span class="hbar-track hbar-track--forecast"><span class="hbar-fill hbar-fill--forecast" style="width:' +
      (forecast.earningsCents > 0 ? Math.max(2, Math.round(forecast.earningsCents / max * 100)) : 0) + '%"></span></span>' +
      '<span class="hbar-value">≈ ' + escapeHtml(fmtEUR(forecast.earningsCents)) + "</span></div>" : "");
    document.getElementById("monthBars").setAttribute("aria-label",
      "Gesamtverdienst letzte 6 Monate. Tippen öffnet die Analyse. " + series.map(function (p) {
        return monthShortLabel(p.year, p.monthIndex) + " " + fmtEUR(p.totalCents);
      }).join(", "));
    document.getElementById("barsEmpty").hidden = shiftsAnywhere;

    var recent = sortedDesc().slice(0, 3);
    document.getElementById("recentList").innerHTML = recent.map(shiftRowHtml).join("");
    document.getElementById("recentSection").hidden = recent.length === 0;
  }

  function renderShifts() {
    var ordered = sortedDesc();
    var byMonth = {};
    ordered.forEach(function (s) {
      var key = monthKeyOf(new Date(s.start));
      (byMonth[key] = byMonth[key] || []).push(s);
    });
    document.getElementById("shiftsByMonth").innerHTML = Object.keys(byMonth).sort().reverse().map(function (key) {
      return '<h2 class="month-heading">' + escapeHtml(monthLabel(key)) + '</h2>' +
        '<div class="card"><ul class="row-list">' + byMonth[key].map(shiftRowHtml).join("") + "</ul></div>";
    }).join("");
    document.getElementById("shiftsEmpty").hidden = shifts.length > 0;
  }

  function renderExpenses() {
    var monthDate = expensesMonth;
    var year = monthDate.getFullYear(), monthIndex = monthDate.getMonth();
    var totals = expenseTotals(expenses, year, monthIndex, expenseCategories);
    var previousDate = addMonths(monthDate, -1);
    var previous = expenseTotals(expenses, previousDate.getFullYear(), previousDate.getMonth(), expenseCategories);
    var income = breakdownMonth(shifts, year, monthIndex).totalCents;
    var remaining = income - totals.totalCents;
    document.getElementById("expensesMonthTitle").textContent = monthLabel(monthKeyOf(monthDate));
    document.getElementById("expenseKpis").innerHTML = [
      kpiTile("Aus der Kasse genommen", fmtEUR(totals.totalCents), totals.totalCents, previous.totalCents, fmtEUR, "kpi-card--hero"),
      kpiTile("Verdienst", fmtEUR(income), income, breakdownMonth(shifts, previousDate.getFullYear(), previousDate.getMonth()).totalCents, fmtEUR),
      kpiTile("Cash in Tasch'", fmtEUR(remaining), remaining, income - previous.totalCents, fmtEUR),
      kpiTile("Einträge", String(totals.count), totals.count, previous.count, function (v) { return String(Math.round(v)); }, "kpi-card--wide")
    ].join("");

    var max = Math.max.apply(null, totals.byCategory.map(function (row) { return row.cents; }).concat([1]));
    document.getElementById("expenseBreakdown").innerHTML = totals.byCategory.map(function (row) {
      var pct = row.cents > 0 ? Math.max(2, Math.round(row.cents / max * 100)) : 0;
      var share = totals.totalCents > 0 ? Math.round(row.cents / totals.totalCents * 100) : 0;
      var color = validCategoryColor(row.color || categoryColor(row.key));
      return '<div class="data-block"><div class="data-row"><strong><span class="cat-dot" style="background:' + color + '"></span>' +
        escapeHtml(row.label) + '</strong>' +
        '<strong class="data-value">' + escapeHtml(fmtEUR(row.cents)) + '</strong></div>' +
        '<div class="mini-track"><span style="width:' + pct + '%;background:' + color + '"></span></div>' +
        '<p class="data-sub">' + row.count + (row.count === 1 ? " Eintrag" : " Einträge") + " · " + share + " %</p></div>";
    }).join("");

    var rows = expensesInMonth(expenses, year, monthIndex);
    document.getElementById("expenseList").innerHTML = rows.map(expenseRowHtml).join("");
    document.getElementById("expenseListCard").hidden = rows.length === 0;
    document.getElementById("expensesEmpty").hidden = rows.length > 0;
    document.getElementById("exportExpensesCsvBtn").disabled = rows.length === 0;
  }

  function render(granularity) {
    var privacyFooter = $("dataPrivacyFooter");
    if (privacyFooter) {
      privacyFooter.innerHTML = remoteMode
        ? "Deine Daten liegen in <strong>PostgreSQL</strong> auf deinem verbundenen Server.<br>Kein Konto · kein Tracking"
        : "Deine Daten bleiben auf diesem Gerät.<br>Offline · kein Konto · kein Tracking";
    }
    renderDashboard();
    renderShifts();
    renderExpenses();
    renderTabs();
    renderCategorySettings();
    renderVenuesSettings();
    renderTemplatesSettings();
    renderWrapped();
    renderTemplateShortcuts();
    renderStartPresets();
    renderTodayList();
    renderAnalytics(granularity || currentHoursGranularity());
  }


  function switchView(name) {
    currentView = name;
    document.querySelectorAll(".view").forEach(function (el) {
      el.classList.toggle("is-active", el.getAttribute("data-view") === name);
    });
    document.querySelectorAll(".tab").forEach(function (el) {
      var active = el.getAttribute("data-tab") === name;
      el.classList.toggle("is-active", active);
      el.setAttribute("aria-selected", active ? "true" : "false");
    });
    $("viewTitle").textContent = VIEW_TITLES[name];
    $("addBtn").setAttribute("aria-label", name === "ausgaben" ? "Neue Ausgabe erfassen" :
      name === "tabs" ? "Neuen Tab anlegen" : "Neue Schicht erfassen");
    var mainEl = $("main");
    if (mainEl) mainEl.scrollTop = 0;
  }

  /* ----- Sheet ----- */
  function setError(id, text) {
    var el = $(id);
    el.textContent = text || "";
    el.hidden = !text;
  }
  function readFormTimes() {
    var dateStr = $("fDate").value;
    var startTime = $("fStart").value;
    var endTime = $("fEnd").value;
    if (!dateStr || !startTime || !endTime) return null;
    var plus = endTime < startTime ? 1 : 0;
    return {
      start: localDateTime(dateStr, startTime, 0),
      end: localDateTime(dateStr, endTime, plus),
      isNextDay: plus === 1,
      equal: startTime === endTime
    };
  }
  function updatePreview() {
    var times = readFormTimes();
    var hint = $("nextDayHint");
    if (times && times.isNextDay) {
      hint.textContent = "Ende am Folgetag (" + fmtDateDE(times.end) + ")";
      hint.hidden = false;
    } else {
      hint.hidden = true;
    }
    if (!times || times.equal) { $("previewLine").textContent = "–"; return; }
    var breakVal = parseInt($("fBreak").value, 10);
    var tipUnknown = $("fTipUnknown").checked;
    var separateTips = !tipUnknown && $("fTipSeparate").checked;
    var tipCash = tipUnknown ? { cents: 0, invalid: false } : parseMoneyStrict($("fTipCash").value);
    var tipCard = separateTips ? parseMoneyStrict($("fTipCard").value) : { cents: 0, invalid: false };
    var sales = parseMoneyStrict($("fSales").value);
    var tipOut = tipUnknown ? { cents: 0, invalid: false } : parseMoneyStrict($("fTipOut").value);
    var wage = parseMoneyStrict($("fWage").value);
    if (isNaN(breakVal) || breakVal < 0 || tipCash.invalid || tipCard.invalid || wage.invalid || sales.invalid || tipOut.invalid ||
        (tipOut.cents !== null && tipOut.cents < 0) ||
        (sales.cents !== null && sales.cents < 0) ||
        (tipCash.cents !== null && tipCash.cents < 0) || (tipCard.cents !== null && tipCard.cents < 0) ||
        (wage.cents !== null && wage.cents < 0)) {
      $("previewLine").textContent = "–"; return;
    }
    var wageCents = wage.cents !== null ? wage.cents : centsOf(settings.defaultHourlyWage || "0.00");
    var shift = {
      start: times.start.toISOString(), end: times.end.toISOString(),
      breakMinutes: breakVal, tipOut: moneyString(tipOut.cents || 0),
      hourlyWage: moneyString(wageCents), tipCash: moneyString(tipCash.cents || 0), tipCard: moneyString(tipCard.cents || 0)
    };
    var calc = calcShift(shift);
    if (breakVal >= calc.grossMinutes) { $("previewLine").textContent = "–"; return; }
    var previewText = fmtHours(calc.netMinutes) + " · Grundlohn " +
      fmtEUR(calc.baseCents) + (tipUnknown ? " · Trinkgeld unbekannt" : " · Trinkgeld " + fmtEUR(calc.tipCents)) +
      (calc.tipOutCents > 0 ? " · Tip-Out −" + fmtEUR(calc.tipOutCents) : "") +
      " · Verdienst gesamt " + fmtEUR(calc.totalCents) +
      (calc.effectiveHourlyCents === null ? "" : " (" + fmtEUR(calc.effectiveHourlyCents) + "/h)");
    if (sales.cents !== null && sales.cents > 0) {
      previewText += " · Umsatz " + fmtEUR(sales.cents) +
        (tipUnknown ? "" : " · TG-Quote " + fmtPercent1(calc.tipCents * 100 / sales.cents));
    }
    var linkedCents = editingId ? linkedExpenseCents(editingId) : 0;
    if (linkedCents > 0) {
      previewText += " · Ausgaben −" + fmtEUR(linkedCents) + " · Nach Ausgaben " + fmtEUR(calc.totalCents - linkedCents);
    }
    $("previewLine").textContent = previewText;
  }

  function syncTipUnknownUI() {
    var unknown = $("fTipUnknown").checked;
    $("fTipCash").disabled = unknown;
    $("fTipCard").disabled = unknown;
    $("fTipOut").disabled = unknown;
    $("fTipSeparate").disabled = unknown;
    $("fTipCash").placeholder = unknown ? "unbekannt" : "0,00";
    $("fTipCashWrap").classList.toggle("is-disabled", unknown);
    $("fTipOutWrap").classList.toggle("is-disabled", unknown);
    $("fTipCardWrap").classList.toggle("is-disabled", unknown);
    $("fTipSeparateWrap").classList.toggle("is-disabled", unknown);
  }
  function openEditor(shift, presetDateStr) {
    editingId = shift ? shift.id : null;
    deleteArmed = false;
    $("deleteShiftBtn").hidden = !shift;
    $("deleteShiftBtn").textContent = "Schicht löschen";
    $("deleteShiftBtn").classList.remove("is-armed");
    $("editorTitle").textContent = shift ? "Schicht bearbeiten" : "Neue Schicht";
    setError("timeError", ""); setError("amountError", ""); setError("wageError", "");

    if (shift) {
      var start = new Date(shift.start);
      var end = new Date(shift.end);
      $("fDate").value = dateInputValue(start);
      $("fStart").value = timeInputValue(start);
      $("fEnd").value = timeInputValue(end);
      $("fBreak").value = String(shift.breakMinutes || 0);
      var tipCashCents = centsOf(shift.tipCash);
      var tipCardCents = centsOf(shift.tipCard || "0.00");
      var separateTips = tipCardCents > 0;
      $("fTipSeparate").checked = separateTips;
      $("fTipUnknown").checked = !!shift.tipUnknown;
      $("fTipCash").value = (tipCashCents === 0 && !separateTips ? tipCashCents + tipCardCents : tipCashCents) === 0
        ? "" : comma2String(separateTips ? tipCashCents : tipCashCents + tipCardCents);
      $("fTipCard").value = separateTips ? comma2String(tipCardCents) : "";
      $("fSales").value = shift.sales ? comma2String(centsOf(shift.sales)) : "";
      $("fTipOut").value = shift.tipOut && centsOf(shift.tipOut) > 0 ? comma2String(centsOf(shift.tipOut)) : "";
      $("fTipCashLabel").textContent = separateTips ? "Bar" : "Trinkgeld";
      $("fTipCardWrap").hidden = !separateTips;
      $("fWage").value = (shift.hourlyWage === null || shift.hourlyWage === undefined)
        ? "" : comma2String(centsOf(shift.hourlyWage));
      $("fLocation").value = shift.location || "";
      $("fNote").value = shift.note || "";
    } else {
      $("fDate").value = presetDateStr || dateInputValue(new Date());
      $("fStart").value = settings.lastStart || "18:00";
      $("fEnd").value = settings.lastEnd || "02:00";
      $("fBreak").value = String(settings.defaultBreakMinutes || 0);
      $("fTipSeparate").checked = false;
      $("fTipUnknown").checked = false;
      $("fTipCash").value = "";
      $("fTipCard").value = "";
      $("fSales").value = "";
      $("fTipOut").value = "";
      $("fTipCashLabel").textContent = "Trinkgeld";
      $("fTipCardWrap").hidden = true;
      $("fWage").value = "";
      $("fLocation").value = settings.defaultLocation || "";
      $("fNote").value = "";
    }

    syncTipUnknownUI();
    var backdrop = $("sheetBackdrop");
    var sheet = $("editorSheet");
    backdrop.hidden = false;
    sheet.hidden = false;
    document.body.style.overflow = "hidden";
    requestAnimationFrame(function () {
      backdrop.classList.add("is-open");
      sheet.classList.add("is-open");
    });
    renderShiftExpenses();
    updatePreview();
  }

  function closeEditor() {
    var backdrop = $("sheetBackdrop");
    var sheet = $("editorSheet");
    backdrop.classList.remove("is-open");
    sheet.classList.remove("is-open");
    sheet.style.visibility = "visible";
    document.body.style.overflow = "";
    setTimeout(function () {
      backdrop.hidden = true;
      sheet.hidden = true;
      sheet.style.visibility = "";
    }, 430);
  }

  function saveEditor() {
    setError("timeError", ""); setError("amountError", ""); setError("wageError", "");
    var times = readFormTimes();
    if (!times) { setError("timeError", "Bitte Datum, Beginn und Ende ausfüllen."); return; }
    if (times.equal) { setError("timeError", "Ende muss nach dem Beginn liegen."); return; }

    var breakVal = parseInt($("fBreak").value, 10);
    if (isNaN(breakVal)) { setError("amountError", "Bitte eine ganze Zahl eingeben."); return; }
    if (breakVal < 0) { setError("amountError", "Pause darf nicht negativ sein."); return; }

    var tipUnknown = $("fTipUnknown").checked;
    var separateTips = !tipUnknown && $("fTipSeparate").checked;
    var tipCash = tipUnknown ? { cents: 0, invalid: false } : parseMoneyStrict($("fTipCash").value);
    var tipCard = separateTips ? parseMoneyStrict($("fTipCard").value) : { cents: 0, invalid: false };
    var sales = parseMoneyStrict($("fSales").value);
    if (sales.invalid || (sales.cents !== null && sales.cents < 0)) { setError("amountError", "Bitte einen gültigen Umsatz eingeben."); return; }
    var tipOut = tipUnknown ? { cents: 0, invalid: false } : parseMoneyStrict($("fTipOut").value);
    if (tipOut.invalid || (tipOut.cents !== null && tipOut.cents < 0)) { setError("amountError", "Bitte einen gültigen Tip-Out eingeben."); return; }
    if (tipCash.invalid || tipCard.invalid) { setError("amountError", "Bitte einen gültigen Betrag eingeben."); return; }
    if ((tipCash.cents !== null && tipCash.cents < 0) || (tipCard.cents !== null && tipCard.cents < 0)) {
      setError("amountError", "Betrag darf nicht negativ sein."); return;
    }

    var wage = parseMoneyStrict($("fWage").value);
    if (wage.invalid) { setError("wageError", "Bitte einen gültigen Betrag eingeben."); return; }
    if (wage.cents !== null && wage.cents < 0) { setError("wageError", "Betrag darf nicht negativ sein."); return; }

    var gross = grossMinutesBetween(times.start, times.end);
    if (breakVal >= gross) {
      setError("amountError", "Die Pause ist länger als die Schicht oder gleich lang.");
      return;
    }

    /* Schnappschuss: Eingabe, sonst Standard, sonst nil. */
    var wageCents = wage.cents !== null ? wage.cents : centsOf(settings.defaultHourlyWage || "0.00");
    var hasWage = wage.cents !== null || settings.defaultHourlyWage;
    var nowIso = new Date().toISOString();
    var existing = editingId ? shifts.filter(function (s) { return s.id === editingId; })[0] : null;
    var record = {
      id: existing ? existing.id : newId(),
      start: times.start.toISOString(),
      end: times.end.toISOString(),
      breakMinutes: breakVal,
      hourlyWage: hasWage ? moneyString(wageCents) : null,
      tipCash: moneyString(tipCash.cents || 0),
      tipCard: moneyString(tipCard.cents || 0),
      tipUnknown: tipUnknown,
      tipOut: moneyString(tipOut.cents || 0),
      sales: sales.cents === null ? null : moneyString(sales.cents),
      location: $("fLocation").value.trim() || null,
      note: $("fNote").value.trim() || null,
      createdAt: existing ? existing.createdAt : nowIso,
      updatedAt: nowIso
    };

    var brokenRecords = brokenTipRecords(record, shifts.filter(function (s) { return s.id !== record.id; }));
    if (existing) {
      shifts = shifts.map(function (s) { return s.id === record.id ? record : s; });
    } else {
      shifts.push(record);
    }
    settings.lastStart = $("fStart").value;
    settings.lastEnd = $("fEnd").value;
    saveSettings(settings);
    saveShifts(shifts);
    closeEditor();
    render();
    if (brokenRecords.length) showRecordToast(brokenRecords);
  }

  function renderTemplateShortcuts() {
    var wrap = $("templateShortcuts");
    if (!wrap) return;
    if (!shiftTemplates.length) { wrap.hidden = true; wrap.innerHTML = ""; return; }
    wrap.hidden = false;
    wrap.innerHTML = shiftTemplates.map(function (tpl) {
      var venue = tpl.venueId ? venueById(tpl.venueId) : null;
      return '<button type="button" class="tpl-shortcut" data-tpl-shortcut="' + escapeHtml(tpl.id) + '">' +
        '<span class="tpl-shortcut-label">' + escapeHtml(tpl.label) + "</span>" +
        '<span class="tpl-shortcut-sub">' + minutesLabel(tpl.startMinutes) + "–" + minutesLabel(tpl.endMinutes) +
        (venue ? " · " + escapeHtml(venue.name) : "") + "</span></button>";
    }).join("");
  }
  $("templateShortcuts").addEventListener("click", function (event) {
    var btn = event.target.closest("[data-tpl-shortcut]");
    if (!btn) return;
    var tpl = shiftTemplates.filter(function (t) { return t.id === btn.getAttribute("data-tpl-shortcut"); })[0];
    if (!tpl) return;
    openQuickFlow();
    applyQuickTemplate(tpl);
  });

  /* ----- Stempeluhr (Clock-In/Out) ----- */
  function formatElapsed(ms) {
    var sec = Math.max(0, Math.floor(ms / 1000));
    return pad2(Math.floor(sec / 3600)) + ":" + pad2(Math.floor((sec % 3600) / 60)) + ":" + pad2(sec % 60);
  }
  var clockPop = false;
  var selectedStartPreset = null;
  function mostRecentOccurrence(minutes) {
    var d = new Date();
    d.setHours(Math.floor(minutes / 60), minutes % 60, 0, 0);
    if (d.getTime() > Date.now() + 30 * 60000) d.setDate(d.getDate() - 1);
    return d;
  }
  function getSelectedStartDate() {
    var preset = selectedStartPreset;
    if (preset && preset.type === "clock") return new Date(preset.iso);
    var tpl = null;
    if (preset && preset.type === "template") {
      tpl = shiftTemplates.filter(function (t) { return t.id === preset.templateId; })[0] || null;
    }
    if (!tpl) tpl = suggestTemplate();
    return tpl ? mostRecentOccurrence(tpl.startMinutes) : new Date();
  }
  function presetLabelText() {
    var preset = selectedStartPreset;
    if (!preset) return null;
    var d = getSelectedStartDate();
    if (preset.type === "clock") {
      return "Start: " + fmtDateDE(d) + " \u00b7 " + fmtTimeDE(d) + " Uhr";
    }
    var tpl = shiftTemplates.filter(function (t) { return t.id === preset.templateId; })[0];
    return "Start: " + fmtDateDE(d) + " · " + fmtTimeDE(d) + " Uhr" + (tpl ? " · " + tpl.label : "");
  }
  function renderStartPresets() {
    var wrap = $("startPresets");
    if (!wrap) return;
    if (activeShift) { wrap.hidden = true; wrap.innerHTML = ""; return; }
    wrap.hidden = false;
    var hadPreset = !!selectedStartPreset;
    if (!selectedStartPreset) {
      var suggested = suggestTemplate();
      selectedStartPreset = suggested ? { type: "template", templateId: suggested.id }
        : { type: "clock", iso: clockPresetDates(new Date())[0].toISOString() };
    }
    var label = '<p class="start-presets-label">Startzeit wählen</p>';
    if (shiftTemplates.length) {
      wrap.innerHTML = label + '<div class="start-presets-row">' + shiftTemplates.map(function (tpl) {
        var venue = tpl.venueId ? venueById(tpl.venueId) : null;
        var sel = selectedStartPreset.type === "template" && selectedStartPreset.templateId === tpl.id;
        return '<button type="button" class="start-preset' + (sel ? " is-selected" : "") +
          '" data-start-tpl="' + escapeHtml(tpl.id) + '" aria-pressed="' + sel + '">' +
          '<span class="start-preset-label">' + escapeHtml(tpl.label) + "</span>" +
          '<span class="start-preset-sub">heute ' + minutesLabel(tpl.startMinutes) +
          (venue ? " · " + escapeHtml(venue.name) : "") + "</span></button>";
      }).join("") + "</div>";
    } else {
      var todayDate = new Date();
      wrap.innerHTML = label + '<div class="start-presets-row">' + clockPresetDates(todayDate).map(function (d) {
        var iso = d.toISOString();
        var sel = selectedStartPreset.type === "clock" && selectedStartPreset.iso === iso;
        var sameDay = d.getFullYear() === todayDate.getFullYear() && d.getMonth() === todayDate.getMonth() && d.getDate() === todayDate.getDate();
        return '<button type="button" class="start-preset start-preset--rel' + (sel ? " is-selected" : "") +
          '" data-start-clock="' + escapeHtml(iso) + '" aria-pressed="' + sel + '">' +
          '<span class="start-preset-label">' + fmtTimeDE(d) + "</span>" +
          '<span class="start-preset-sub">' + (sameDay ? "heute" : escapeHtml(fmtDateShortDE(d))) + "</span></button>";
      }).join("") + "</div>";
    }
    if (!hadPreset) renderClockCard();
  }
  $("startPresets").addEventListener("click", function (event) {
    var tplBtn = event.target.closest("[data-start-tpl]");
    if (tplBtn) {
      selectedStartPreset = { type: "template", templateId: tplBtn.getAttribute("data-start-tpl") };
      renderStartPresets();
      renderClockCard();
      return;
    }
    var clockBtn = event.target.closest("[data-start-clock]");
    if (clockBtn) {
      selectedStartPreset = { type: "clock", iso: clockBtn.getAttribute("data-start-clock") };
      renderStartPresets();
      renderClockCard();
    }
  });
  var clockDiscardArmed = false;
  function startClockIn(whenDate) {
    lastClockChangeAt = Date.now();
    var when = whenDate ? new Date(whenDate.getTime()) : new Date();
    activeShift = { startedAt: roundClockTime(when).toISOString(), venueId: null, templateId: null, location: null };
    saveActiveShiftLocal(activeShift);
    if (remoteMode) {
      remoteRequest("PUT", "api/active-shift", cloneValue(activeShift)).catch(function (error) { remoteReport(error); });
    }
    clockPop = true;
    renderClockCard();
  }
  function clearActiveShift() {
    lastClockChangeAt = Date.now();
    activeShift = null;
    saveActiveShiftLocal(null);
    if (remoteMode) {
      remoteRequest("DELETE", "api/active-shift").catch(function (error) { remoteReport(error); });
    }
    renderClockCard();
  }
  function clockOutToWizard() {
    if (!activeShift) return;
    var started = roundClockTime(new Date(activeShift.startedAt));
    var ended = roundClockTime(new Date());
    if (ended <= started) ended = new Date(started.getTime() + 60000);
    openQuickFlow({
      fromClock: true,
      startDateStr: dateInputValue(started),
      endDateStr: dateInputValue(ended),
      startTime: timeInputValue(started),
      endTime: timeInputValue(ended),
      location: activeShift.location || undefined
    });
    showQuickStep(3);
  }
  function renderTodayList() {
    var wrap = $("todaySection");
    if (!wrap) return;
    var todayKey = dateInputValue(new Date());
    var todays = shifts.filter(function (s) { return dateInputValue(new Date(s.start)) === todayKey; })
      .sort(function (a, b) { return new Date(a.start) - new Date(b.start); });
    if (!todays.length) {
      wrap.innerHTML = '<div class="empty-state empty-state--compact">' +
        '<p class="empty-title">Noch keine Schicht heute.</p>' +
        '<p class="empty-text">Starte mit dem Knopf oben oder erfasse sie manuell über +.</p></div>';
      return;
    }
    var todayTotal = 0, todayMinutes = 0;
    todays.forEach(function (s) {
      var c = calcShift(s);
      todayTotal += c.totalCents;
      todayMinutes += c.netMinutes;
    });
    var todayPerHour = todayMinutes > 0 ? Math.round(todayTotal * 60 / todayMinutes) : null;
    wrap.innerHTML = '<div class="today-head"><h2 class="section-title">Heute</h2>' +
      '<span class="today-total">' + escapeHtml(fmtEUR(todayTotal)) +
      (todayPerHour === null ? "" : " (" + escapeHtml(fmtEUR(todayPerHour)) + "/h)") + "</span></div>" +
      '<div class="card"><ul class="row-list">' + todays.map(shiftRowHtml).join("") + "</ul></div>";
  }

  function renderClockCard() {
    var card = $("clockCard");
    if (!card) return;
    var todayLine = $("clockTodayLine");
    if (todayLine) {
      var recordsNow = tipRecords(shifts, new Date());
      var todayKey2 = dateInputValue(new Date());
      var todayTip = shifts.filter(function (s) { return dateInputValue(new Date(s.start)) === todayKey2; })
        .reduce(function (sum, s) { return sum + calcShift(s).tipCents; }, 0);
      todayLine.textContent = "Heute: " + fmtEUR(todayTip) + " TG" +
        (recordsNow.currentStreakDays > 0 ? " · 🔥 " + recordsNow.currentStreakDays +
          (recordsNow.currentStreakDays === 1 ? " Tag" : " Tage") + " Serie" : "");
    }
    var popClass = clockPop ? " clock-pop" : "";
    clockPop = false;
    if (!activeShift) {
      card.innerHTML = '<div class="clock-center">' +
        '<button type="button" class="clock-round is-idle' + popClass + '" id="clockToggleBtn" aria-label="Einstempeln">' +
        '<svg class="clock-round-icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13l11-6.5z"/></svg>' +
        '<span class="clock-round-label">Einstempeln</span></button>' +
        '<p class="clock-hint">' + escapeHtml(presetLabelText() || "Tippen, wenn die Schicht startet – den Rest fragst du beim Ausstempeln ab.") + "</p></div>";
      return;
    }
    var started = new Date(activeShift.startedAt);
    card.innerHTML = '<div class="clock-center">' +
      '<button type="button" class="clock-round is-running' + popClass + '" id="clockToggleBtn" aria-label="Ausstempeln">' +
      '<span class="clock-timer" id="clockTimer">' + formatElapsed(Date.now() - started.getTime()) + "</span>" +
      '<span class="clock-round-label">Ausstempeln</span></button>' +
      '<p class="clock-sub">seit ' + fmtTimeDE(started) + " Uhr · " + fmtDateDE(started) + " – Tippen zum Ausstempeln</p>" +
      '<button type="button" class="clock-discard-btn' + (clockDiscardArmed ? " is-armed" : "") + '" id="clockDiscardBtn">' +
      (clockDiscardArmed ? "Wirklich verwerfen? Nochmal tippen" : "Stempelung verwerfen") + "</button></div>";
  }
  $("clockCard").addEventListener("click", function (event) {
    var discardBtn = event.target.closest("#clockDiscardBtn");
    if (discardBtn) {
      if (!clockDiscardArmed) {
        clockDiscardArmed = true;
        renderClockCard();
        setTimeout(function () { if (clockDiscardArmed) { clockDiscardArmed = false; renderClockCard(); } }, 3000);
        return;
      }
      clockDiscardArmed = false;
      clockPop = true;
      clearActiveShift();
      return;
    }
    var btn = event.target.closest("#clockToggleBtn");
    if (!btn) return;
    btn.classList.add("is-pressed");
    var wasRunning = !!activeShift;
    setTimeout(function () {
      if (wasRunning) clockOutToWizard();
      else { clockPop = true; startClockIn(getSelectedStartDate()); }
    }, 200);
  });
  setInterval(function () {
    var el = $("clockTimer");
    if (el && activeShift) el.textContent = formatElapsed(Date.now() - new Date(activeShift.startedAt).getTime());
  }, 1000);

  /* ----- Onboarding (einmalig, kompakt) ----- */
  var obStep = 0;
  var selectedObColor = EXPENSE_COLOR_PRESETS[0];
  function obState() {
    return {
      onboardedAt: settings.onboardedAt || null,
      hasShifts: shifts.length > 0,
      hasVenues: venues.length > 0,
      hasTemplates: shiftTemplates.length > 0,
      hasLoans: loans.length > 0
    };
  }
  function maybeShowOnboarding() {
    var overlay = $("onboardingOverlay");
    if (!overlay) return;
    if (shouldShowOnboarding(obState())) {
      if (overlay.hidden) openOnboarding();
      return;
    }
    overlay.hidden = true;
    if (!settings.onboardedAt && (shifts.length || venues.length || shiftTemplates.length || loans.length)) {
      settings.onboardedAt = new Date().toISOString();
      saveSettings(settings);
    }
  }
  function setObError(text) {
    var el = $("obError");
    el.textContent = text || "";
    el.hidden = !text;
  }
  function renderObColors() {
    $("obVenueColors").innerHTML = swatchButtonsHtml(selectedObColor, "data-ob-color");
  }
  function renderObSummary() {
    var lines = [];
    if ($("obName").value.trim()) lines.push(insightRow("Name", $("obName").value.trim(), ""));
    lines.push(insightRow("Arbeitsort", $("obVenueName").value.trim() || "— (später eintragbar)", ""));
    lines.push(insightRow("Standard-Schicht", $("obStart").value + "–" + $("obEnd").value + " · " + ($("obBreak").value || 0) + " Min. Pause", ""));
    lines.push(insightRow("Beträge verstecken", $("obHideAmounts").checked ? "Ja" : "Nein", ""));
    $("obSummary").innerHTML = lines.join("");
  }
  function showObStep(step) {
    obStep = step;
    document.querySelectorAll("[data-obstep]").forEach(function (el) {
      el.hidden = Number(el.getAttribute("data-obstep")) !== step;
    });
    $("obStepLabel").textContent = "Schritt " + (step + 1) + " von 6";
    $("obBarFill").style.width = ((step + 1) / 6 * 100) + "%";
    $("obBackBtn").hidden = step === 0;
    $("obNextBtn").textContent = step === 5 ? "Los geht's" : "Weiter";
    if (step === 5) renderObSummary();
  }
  function openOnboarding() {
    $("obName").value = settings.displayName || "";
    var firstVenue = venues[0] || null;
    $("obVenueName").value = firstVenue ? firstVenue.name : "";
    $("obVenueWage").value = firstVenue && firstVenue.wage ? comma2String(centsOf(firstVenue.wage)) : "";
    selectedObColor = firstVenue ? firstVenue.color : EXPENSE_COLOR_PRESETS[0];
    $("obStart").value = settings.lastStart || "18:00";
    $("obEnd").value = settings.lastEnd || "02:00";
    $("obBreak").value = String(settings.defaultBreakMinutes || 30);
    $("obWage").value = "";
    $("obHideAmounts").checked = amountsHidden;
    setObError("");
    renderObColors();
    $("onboardingOverlay").hidden = false;
    document.body.style.overflow = "hidden";
    showObStep(0);
  }
  function closeOnboarding() {
    $("onboardingOverlay").hidden = true;
    document.body.style.overflow = "";
  }
  async function finishOnboarding(openQuickAfter) {
    var nowIso = new Date().toISOString();
    var venueWage = parseMoneyStrict($("obVenueWage").value);
    var obWage = parseMoneyStrict($("obWage").value);
    if (venueWage.invalid || obWage.invalid) { setObError("Bitte einen gültigen Stundenlohn eingeben."); return false; }
    var venueName = $("obVenueName").value.trim().slice(0, 60);
    var venueRecord = null;
    if (venueName) {
      var existingVenue = venues.filter(function (v) { return v.name.toLowerCase() === venueName.toLowerCase(); })[0] || null;
      venueRecord = {
        id: existingVenue ? existingVenue.id : newId(), name: venueName,
        wage: venueWage.cents === null ? null : moneyString(venueWage.cents),
        color: selectedObColor, updatedAt: nowIso
      };
      if (existingVenue) {
        venues = venues.map(function (v) { return v.id === venueRecord.id ? venueRecord : v; });
      } else {
        venues.push(venueRecord);
      }
      await persistVenueRecord(venueRecord);
    }
    var startMinutes, endMinutes;
    try {
      startMinutes = timeToMinutes($("obStart").value, "Beginn");
      endMinutes = timeToMinutes($("obEnd").value, "Ende");
    } catch (e) { setObError(e.message || "Ungültige Uhrzeit."); return false; }
    var breakVal = parseInt($("obBreak").value, 10);
    if (isNaN(breakVal) || breakVal < 0) breakVal = 0;
    var wageCents = obWage.cents !== null ? obWage.cents : venueWage.cents;
    var templateRecord = null;
    if (startMinutes !== endMinutes) {
      var gross = endMinutes > startMinutes ? endMinutes - startMinutes : endMinutes + 1440 - startMinutes;
      if (breakVal < gross) {
        templateRecord = {
          id: newId(), label: venueName ? venueName + " Standard" : "Standard",
          venueId: venueRecord ? venueRecord.id : null,
          startMinutes: startMinutes, endMinutes: endMinutes, breakMinutes: breakVal,
          wage: wageCents === null ? null : moneyString(wageCents), updatedAt: nowIso
        };
        shiftTemplates.push(templateRecord);
        await persistTemplateRecord(templateRecord);
      }
    }
    settings.displayName = $("obName").value.trim().slice(0, 60) || settings.displayName || null;
    if (wageCents !== null) settings.defaultHourlyWage = moneyString(wageCents);
    if (venueName) settings.defaultLocation = venueName;
    settings.defaultBreakMinutes = breakVal;
    settings.lastStart = $("obStart").value;
    settings.lastEnd = $("obEnd").value;
    settings.onboardedAt = nowIso;
    saveSettings(settings);
    if ($("obHideAmounts").checked) applyAmountsHidden(true);
    closeOnboarding();
    render();
    if (openQuickAfter) {
      openQuickFlow();
      if (templateRecord) applyQuickTemplate(templateRecord);
    }
    return true;
  }
  $("obAbortBtn").addEventListener("click", function () {
    settings.onboardedAt = new Date().toISOString();
    saveSettings(settings);
    closeOnboarding();
  });
  $("obBackBtn").addEventListener("click", function () {
    if (obStep > 0) showObStep(obStep - 1);
  });
  $("obNextBtn").addEventListener("click", function () {
    setObError("");
    if (obStep === 2) {
      var wage = parseMoneyStrict($("obVenueWage").value);
      if (wage.invalid || (wage.cents !== null && wage.cents < 0)) {
        setObError("Bitte einen gültigen Stundenlohn eingeben.");
        return;
      }
    }
    if (obStep === 5) { finishOnboarding(true); return; }
    showObStep(obStep + 1);
  });
  $("obVenueColors").addEventListener("click", function (event) {
    var swatch = event.target.closest("[data-ob-color]");
    if (!swatch) return;
    selectedObColor = swatch.getAttribute("data-ob-color");
    renderObColors();
  });
  $("replayOnboardingBtn").addEventListener("click", openOnboarding);

  /* ----- Quick Entry: geführter Flow nach der Schicht ----- */
  var quickStep = 0;
  var quickSavedId = null;
  var quickBreakMinutes = 0;
  var quickStartDateStr = null;
  var quickEndDateStr = null;
  var quickFromClock = false;
  var quickSavedShiftId = null;
  var quickTemplateExplicit = false;
  var quickDiscardArmed = false;
  function setQuickError(text) {
    var el = $("quickError");
    el.textContent = text || "";
    el.hidden = !text;
  }
  function renderQuickBreakChips() {
    var values = [0, 15, 30, 45];
    if (values.indexOf(quickBreakMinutes) === -1) values.push(quickBreakMinutes);
    values.sort(function (a, b) { return a - b; });
    $("qBreakChips").innerHTML = values.map(function (v) {
      return '<button type="button" class="chip quick-chip' + (v === quickBreakMinutes ? " is-selected" : "") +
        '" data-break="' + v + '" aria-pressed="' + (v === quickBreakMinutes ? "true" : "false") + '">' +
        (v === 0 ? "Keine" : v + " Min.") + "</button>";
    }).join("");
  }
  function suggestTemplate() {
    if (!shiftTemplates.length) return null;
    var now = new Date();
    var nowMinutes = now.getHours() * 60 + now.getMinutes();
    var best = null, bestDist = Infinity;
    shiftTemplates.forEach(function (tpl) {
      var dist = Math.abs(tpl.startMinutes - nowMinutes);
      var circular = Math.min(dist, 1440 - dist);
      if (circular < bestDist) { bestDist = circular; best = tpl; }
    });
    return best;
  }
  function renderQuickTemplates() {
    var suggested = suggestTemplate();
    var html = '<button type="button" class="chip quick-chip is-selected" data-quick-free>Frei eintragen</button>';
    shiftTemplates.forEach(function (tpl) {
      var venue = tpl.venueId ? venueById(tpl.venueId) : null;
      var isSuggested = suggested && suggested.id === tpl.id;
      html += '<button type="button" class="chip quick-chip' + (isSuggested ? " is-suggested" : "") +
        '" data-tpl="' + escapeHtml(tpl.id) + '">' +
        escapeHtml(tpl.label) + " · " + minutesLabel(tpl.startMinutes) + "–" + minutesLabel(tpl.endMinutes) +
        (venue ? " · " + escapeHtml(venue.name) : "") +
        (isSuggested ? '<span class="tpl-badge">Vorschlag</span>' : "") + "</button>";
    });
    $("quickTemplates").innerHTML = html;
  }
  function renderQuickVenues() {
    var names = [];
    venues.forEach(function (venue) { names.push({ name: venue.name, venue: venue }); });
    sortedDesc().forEach(function (shift) {
      var loc = shift.location && shift.location.trim();
      if (loc && !names.some(function (n) { return n.name === loc; })) names.push({ name: loc, venue: null });
    });
    $("quickVenues").innerHTML = names.map(function (entry) {
      var selected = $("qLocation").value.trim() === entry.name;
      return '<button type="button" class="chip quick-chip' + (selected ? " is-selected" : "") +
        '" data-venue-name="' + escapeHtml(entry.name) + '"' +
        (entry.venue ? ' data-venue-id="' + escapeHtml(entry.venue.id) + '"' : "") + ">" +
        (entry.venue ? '<span class="cat-dot" style="background:' + escapeHtml(entry.venue.color) + '"></span>' : "") +
        escapeHtml(entry.name) + "</button>";
    }).join("");
  }
  function syncQuickTipUnknown() {
    var unknown = $("qTipUnknown").checked;
    $("qTip").disabled = unknown;
    $("qTipCard").disabled = unknown;
    $("qTipOut").disabled = unknown;
    $("qTipSeparate").disabled = unknown;
    $("qTipWrap").classList.toggle("is-disabled", unknown);
    $("qTipOutWrap").classList.toggle("is-disabled", unknown);
    document.querySelectorAll("#qTipOutChips .chip").forEach(function (chip) { chip.disabled = unknown; });
    $("qTipCardWrap").classList.toggle("is-disabled", unknown);
    $("qTipSeparateWrap").classList.toggle("is-disabled", unknown);
    $("qTipCardWrap").hidden = unknown ? true : !$("qTipSeparate").checked;
  }
  function updateQuickNextDayHint() {
    var hint = $("qNextDayHint");
    var start = $("qStart").value, end = $("qEnd").value;
    if (start && end && end < start) {
      hint.textContent = "Ende am Folgetag (" + fmtDateDE(localDateTime(dateInputValue(new Date()), end, 1)) + ")";
      hint.hidden = false;
    } else {
      hint.hidden = true;
    }
  }
  function showQuickStep(step) {
    quickStep = step;
    document.querySelectorAll("[data-qstep]").forEach(function (el) {
      el.hidden = Number(el.getAttribute("data-qstep")) !== step;
    });
    $("quickStepLabel").textContent = "Schritt " + (step + 1) + " von 6";
    $("quickBarFill").style.width = ((step + 1) / 6 * 100) + "%";
    $("quickBackBtn").hidden = step === 0 || !!quickSavedId;
    $("quickAbortBtn").hidden = !!quickSavedId;
    $("quickAbortBtn").textContent = quickFromClock ? (quickDiscardArmed ? "Sicher? Nochmal tippen" : "Verwerfen") : "Abbrechen";
    $("quickAbortBtn").classList.toggle("is-armed", quickFromClock && quickDiscardArmed);
    $("quickNav").hidden = !!quickSavedId;
    $("quickNextBtn").hidden = !!quickSavedId;
    $("quickDetailedBtn").style.visibility = (step === 5 || quickSavedId) ? "hidden" : "visible";
    $("quickNextBtn").textContent = step === 4 ? "Prüfen" : (step === 5 ? "Speichern" : "Weiter");
    if (step === 5 && !quickSavedId) renderQuickSummary();
  }
  function openQuickFlow(opts) {
    opts = opts || {};
    quickTemplateExplicit = false;
    quickSavedId = null;
    quickSavedShiftId = null;
    quickFromClock = !!opts.fromClock;
    quickStartDateStr = opts.startDateStr || dateInputValue(new Date());
    quickEndDateStr = opts.endDateStr || null;
    $("qStart").value = settings.lastStart || "18:00";
    $("qEnd").value = settings.lastEnd || "02:00";
    $("qLocation").value = settings.defaultLocation || "";
    $("qWage").value = settings.defaultHourlyWage ? comma2String(centsOf(settings.defaultHourlyWage)) : "";
    $("qSales").value = "";
    $("qTipOut").value = "";
    $("qTip").value = "";
    $("qTipCard").value = "";
    $("qTipSeparate").checked = false;
    $("qTipUnknown").checked = false;
    if (opts.startTime) $("qStart").value = opts.startTime;
    if (opts.endTime) $("qEnd").value = opts.endTime;
    if (opts.location !== undefined && opts.location !== null) $("qLocation").value = opts.location;
    if (opts.wage !== undefined && opts.wage !== null) $("qWage").value = opts.wage;
    $("quickDateLabel").textContent = opts.fromClock && quickEndDateStr ?
      fmtDateDE(new Date(quickStartDateStr + "T12:00:00")) + " → " + fmtDateDE(new Date(quickEndDateStr + "T12:00:00")) + " (gestempelt)" :
      fmtDateDE(new Date()) + " (heute)";
    quickBreakMinutes = settings.defaultBreakMinutes || 0;
    renderQuickBreakChips();
    renderQuickTemplates();
    syncQuickTipUnknown();
    renderQuickVenues();
    updateQuickNextDayHint();
    $("quickConfirm").hidden = false;
    $("quickDone").hidden = true;
    setQuickError("");
    $("quickFlow").hidden = false;
    document.body.style.overflow = "hidden";
    showQuickStep(0);
  }
  function closeQuickFlow() {
    quickDiscardArmed = false;
    $("quickFlow").hidden = true;
    document.body.style.overflow = "";
    quickFromClock = false;
    if (quickSavedId) render();
    else renderClockCard();
  }
  function buildQuickRecord() {
    var startDateStr = quickStartDateStr || dateInputValue(new Date());
    var startStr = $("qStart").value, endStr = $("qEnd").value;
    if (!startStr || !endStr || startStr === endStr) return null;
    var start = localDateTime(startDateStr, startStr, 0);
    var end = quickEndDateStr ? localDateTime(quickEndDateStr, endStr, 0)
      : localDateTime(startDateStr, endStr, endStr < startStr ? 1 : 0);
    var wage = parseMoneyStrict($("qWage").value);
    if (wage.invalid || (wage.cents !== null && wage.cents < 0)) return null;
    var sales = parseMoneyStrict($("qSales").value);
    if (sales.invalid || (sales.cents !== null && sales.cents < 0)) return null;
    var tipOut = $("qTipUnknown").checked ? { cents: 0, invalid: false } : parseMoneyStrict($("qTipOut").value);
    if (tipOut.invalid || (tipOut.cents !== null && tipOut.cents < 0)) return null;
    var tipUnknown = $("qTipUnknown").checked;
    var tipCash = tipUnknown ? { cents: 0, invalid: false } : parseMoneyStrict($("qTip").value);
    var tipCard = (!tipUnknown && $("qTipSeparate").checked) ? parseMoneyStrict($("qTipCard").value) : { cents: 0, invalid: false };
    if (tipCash.invalid || tipCard.invalid) return null;
    var wageCents = wage.cents !== null ? wage.cents : centsOf(settings.defaultHourlyWage || "0.00");
    var hasWage = wage.cents !== null || !!settings.defaultHourlyWage;
    var nowIso = new Date().toISOString();
    return {
      id: newId(), start: start.toISOString(), end: end.toISOString(),
      breakMinutes: quickBreakMinutes,
      hourlyWage: hasWage ? moneyString(wageCents) : null,
      tipCash: moneyString(tipCash.cents || 0), tipCard: moneyString(tipCard.cents || 0),
      tipUnknown: tipUnknown,
      tipOut: moneyString(tipOut.cents || 0),
      sales: sales.cents === null ? null : moneyString(sales.cents),
      location: $("qLocation").value.trim() || null, note: null,
      createdAt: nowIso, updatedAt: nowIso
    };
  }
  function quickSummaryHtml(record) {
    var calc = calcShift(record);
    var start = new Date(record.start), end = new Date(record.end);
    return insightRow("Zeiten", fmtTimeDE(start) + "–" + fmtTimeDE(end) + (calc.isNextDay ? " (+1 Tag)" : "") + " · " + fmtHours(calc.netMinutes), "") +
      insightRow("Laden", record.location || "—", "") +
      insightRow("Grundlohn", fmtEUR(calc.baseCents), "") +
      insightRow("Trinkgeld", record.tipUnknown ? "unbekannt" : fmtEUR(calc.tipCents), "") +
      (calc.tipOutCents > 0 ? insightRow("Tip-Out", "−" + fmtEUR(calc.tipOutCents), "") : "") +
      (record.sales ? insightRow("Umsatz", fmtEUR(centsOf(record.sales)), "") +
        (record.tipUnknown ? "" : insightRow("TG-Quote auf Umsatz", fmtPercent1(calc.tipCents * 100 / centsOf(record.sales)), "")) : "") +
      insightRow("Verdienst gesamt", fmtEUR(calc.totalCents) +
        (calc.effectiveHourlyCents === null ? "" : " (" + fmtEUR(calc.effectiveHourlyCents) + "/h)"), "");
  }
  function renderQuickSummary() {
    var record = buildQuickRecord();
    $("quickSummary").innerHTML = record ? quickSummaryHtml(record) :
      '<p class="inline-hint">Bitte Zeiten und Beträge prüfen.</p>';
  }
  function validateQuickStep(step) {
    setQuickError("");
    if (step === 1 && !$("qStart").value) { setQuickError("Bitte die Anfangszeit wählen."); return false; }
    if (step === 2) {
      if (!$("qEnd").value) { setQuickError("Bitte die Endzeit wählen."); return false; }
      if ($("qEnd").value === $("qStart").value) { setQuickError("Ende muss nach dem Beginn liegen."); return false; }
    }
    if (step === 4) {
      var wage = parseMoneyStrict($("qWage").value);
      if (wage.invalid || (wage.cents !== null && wage.cents < 0)) { setQuickError("Bitte einen gültigen Stundenlohn eingeben."); return false; }
      var sales = parseMoneyStrict($("qSales").value);
      if (sales.invalid || (sales.cents !== null && sales.cents < 0)) { setQuickError("Bitte einen gültigen Umsatz eingeben."); return false; }
      var tipOut = parseMoneyStrict($("qTipOut").value);
      if (!$("qTipUnknown").checked && (tipOut.invalid || (tipOut.cents !== null && tipOut.cents < 0))) { setQuickError("Bitte einen gültigen Tip-Out eingeben."); return false; }
      if (!$("qTipUnknown").checked) {
        var tip = parseMoneyStrict($("qTip").value);
        var tipCard = $("qTipSeparate").checked ? parseMoneyStrict($("qTipCard").value) : { cents: 0, invalid: false };
        if (tip.invalid || tipCard.invalid) { setQuickError("Bitte einen gültigen Trinkgeld-Betrag eingeben."); return false; }
        if ((tip.cents !== null && tip.cents < 0) || (tipCard.cents !== null && tipCard.cents < 0)) { setQuickError("Betrag darf nicht negativ sein."); return false; }
      }
    }
    return true;
  }
  function saveQuickShift() {
    var record = buildQuickRecord();
    if (!record) { setQuickError("Bitte Zeiten und Beträge prüfen."); return; }
    var error = validateRecord(record);
    if (error) { setQuickError(error); return; }
    var broken = brokenTipRecords(record, shifts);
    shifts.push(record);
    settings.lastStart = $("qStart").value;
    settings.lastEnd = $("qEnd").value;
    saveSettings(settings);
    saveShifts(shifts);
    if (quickFromClock) { quickFromClock = false; clearActiveShift(); }
    quickSavedId = record.id;
    quickSavedShiftId = record.id;
    render();
    $("quickConfirm").hidden = true;
    $("quickDone").hidden = false;
    $("quickDoneSummary").innerHTML = quickSummaryHtml(record);
    var banner = $("quickRecordBanner");
    if (broken.length) {
      banner.textContent = "🔥 Neuer Rekord: " + recordLabelsText(broken) + "!";
      banner.hidden = false;
      spawnConfetti();
    } else {
      banner.hidden = true;
      $("quickConfetti").innerHTML = "";
    }
    showQuickStep(5);
  }
  function applyQuickTemplate(tpl) {
    $("qStart").value = minutesLabel(tpl.startMinutes);
    $("qEnd").value = minutesLabel(tpl.endMinutes);
    quickBreakMinutes = tpl.breakMinutes || 0;
    renderQuickBreakChips();
    var venue = tpl.venueId ? venueById(tpl.venueId) : null;
    if (venue) {
      $("qLocation").value = venue.name;
      if (venue.wage) $("qWage").value = comma2String(centsOf(venue.wage));
    }
    if (tpl.wage) $("qWage").value = comma2String(centsOf(tpl.wage));
    renderQuickTemplates();
    var chip = $("quickTemplates").querySelector('[data-tpl="' + tpl.id + '"]');
    var freeChip = $("quickTemplates").querySelector("[data-quick-free]");
    if (chip) { chip.classList.add("is-selected"); chip.setAttribute("aria-pressed", "true"); }
    if (freeChip) { freeChip.classList.remove("is-selected"); freeChip.setAttribute("aria-pressed", "false"); }
    renderQuickVenues();
    updateQuickNextDayHint();
    showQuickStep(2);
  }
  $("quickAbortBtn").addEventListener("click", function () {
    if (!quickFromClock) { closeQuickFlow(); return; }
    if (!quickDiscardArmed) {
      quickDiscardArmed = true;
      showQuickStep(quickStep);
      return;
    }
    quickDiscardArmed = false;
    clearActiveShift();
    closeQuickFlow();
  });
  $("quickBackBtn").addEventListener("click", function () {
    if (quickSavedId || quickStep === 0) closeQuickFlow();
    else showQuickStep(quickStep - 1);
  });
  $("quickNextBtn").addEventListener("click", function () {
    if (quickSavedId) { closeQuickFlow(); return; }
    if (quickStep === 5) { saveQuickShift(); return; }
    if (quickStep === 0 && !quickTemplateExplicit) {
      var suggested = suggestTemplate();
      if (suggested) { applyQuickTemplate(suggested); return; }
    }
    if (!validateQuickStep(quickStep)) return;
    showQuickStep(quickStep + 1);
  });
  $("quickDetailedBtn").addEventListener("click", function () { closeQuickFlow(); openEditor(null); });
  $("quickDoneBtn").addEventListener("click", closeQuickFlow);
  $("quickAddExpenseBtn").addEventListener("click", function () {
    var shiftId = quickSavedShiftId;
    closeQuickFlow();
    openExpenseEditor(null, shiftId);
  });
  $("quickEditBtn").addEventListener("click", function () {
    var shift = quickSavedId ? shiftById(quickSavedId) : null;
    closeQuickFlow();
    if (shift) openEditor(shift);
  });
  $("qNowBtn").addEventListener("click", function () {
    $("qEnd").value = timeInputValue(new Date());
    updateQuickNextDayHint();
  });
  $("qStart").addEventListener("input", updateQuickNextDayHint);
  $("qEnd").addEventListener("input", updateQuickNextDayHint);
  $("qBreakChips").addEventListener("click", function (event) {
    var chip = event.target.closest("[data-break]");
    if (!chip) return;
    quickBreakMinutes = Number(chip.getAttribute("data-break"));
    renderQuickBreakChips();
  });
  $("quickTemplates").addEventListener("click", function (event) {
    if (event.target.closest("[data-quick-free]")) { quickTemplateExplicit = true; renderQuickTemplates(); showQuickStep(1); return; }
    var chip = event.target.closest("[data-tpl]");
    if (!chip) return;
    var tpl = shiftTemplates.filter(function (t) { return t.id === chip.getAttribute("data-tpl"); })[0];
    if (tpl) applyQuickTemplate(tpl);
  });
  $("quickVenues").addEventListener("click", function (event) {
    var chip = event.target.closest("[data-venue-name]");
    if (!chip) return;
    $("qLocation").value = chip.getAttribute("data-venue-name");
    var venue = chip.getAttribute("data-venue-id") ? venueById(chip.getAttribute("data-venue-id")) : null;
    if (venue && venue.wage) $("qWage").value = comma2String(centsOf(venue.wage));
    renderQuickVenues();
  });
  $("qTipOutChips").addEventListener("click", function (event) {
    var chip = event.target.closest("[data-tipout-pct]");
    if (!chip || chip.disabled) return;
    var sales = parseMoneyStrict($("qSales").value);
    if (sales.cents === null || sales.cents <= 0) {
      setQuickError("Erst Umsatz eintragen – dann geht die Prozent-Rechnung.");
      return;
    }
    setQuickError("");
    var pct = Number(chip.getAttribute("data-tipout-pct"));
    $("qTipOut").value = comma2String(Math.round(sales.cents * pct / 100));
  });
  $("qTipSeparate").addEventListener("change", syncQuickTipUnknown);
  $("qTipUnknown").addEventListener("change", syncQuickTipUnknown);

  /* ----- Tabs (Geliehenes) ----- */
  function loanProgressBar(pct, settled) {
    return '<span class="loan-progress"><span class="' + (settled ? "is-done" : "") +
      '" style="width:' + Math.min(100, Math.max(0, pct)) + '%"></span></span>';
  }
  /* Sparplan-Zeile für offene Schulden (Richtung "in"): Fälligkeit + Betrag/Schicht. */
  function loanPlanInfo(loan) {
    var plan = loanDuePlan(loan, loanRepayments, new Date(), 3);
    if (plan.settled) return null;
    if (!plan.hasDue) return { text: "keine Fälligkeit gesetzt", overdue: false, hasDue: false, plan: plan };
    var dueText = fmtDateShortDE(plan.dueDate);
    if (plan.overdue) {
      var late = Math.abs(plan.daysLeft);
      return { text: "überfällig seit " + late + (late === 1 ? " Tag" : " Tagen") + " · fällig " + dueText + " · " + fmtEUR(plan.perShiftCents) + " sofort zurücklegen", overdue: true, hasDue: true, plan: plan };
    }
    var daysText = plan.daysLeft === 0 ? "heute fällig" : plan.daysLeft === 1 ? "noch 1 Tag" : "noch " + plan.daysLeft + " Tage";
    var shiftsText = plan.shiftsLeft === 1 ? "1 Schicht" : plan.shiftsLeft + " Schichten";
    return { text: "fällig " + dueText + " · " + daysText + " · ≈ " + shiftsText + " → " + fmtEUR(plan.perShiftCents) + "/Schicht", overdue: false, hasDue: true, plan: plan };
  }
  function loanRowHtml(loan) {
    var remaining = loanRemainingCents(loan, loanRepayments);
    var principal = centsOf(loan.amount);
    var repaid = principal - remaining;
    var pct = principal > 0 ? Math.round(repaid * 100 / principal) : 0;
    var settled = remaining <= 0;
    var dateText = fmtDateShortDE(new Date(loan.createdAt));
    var sub = settled ? "erledigt \u00b7 " + dateText :
      (loan.note ? escapeHtml(loan.note) + " \u00b7 " : "") + "von " + fmtEUR(principal) + " \u00b7 " + pct + "% zur\u00fcck \u00b7 " + dateText;
    if (!settled && loan.direction === "in") {
      var planInfo = loanPlanInfo(loan);
      if (planInfo) {
        sub += "<br><span class=\"loan-plan-sub" + (planInfo.overdue ? " is-overdue" : "") + "\">" + escapeHtml(planInfo.text) + "</span>";
      }
    }
    var aria = loan.person + ", offen " + fmtEUR(remaining) + (settled ? ", erledigt" : "");
    return '<li><button type="button" class="shift-row" data-loan-id="' + escapeHtml(loan.id) +
      '" aria-label="' + escapeHtml(aria) + '">' +
      '<span class="shift-row-main"><span class="shift-row-date">' + escapeHtml(loan.person) + "</span><br>" +
      '<span class="shift-row-sub">' + sub + "</span>" + loanProgressBar(pct, settled) + "</span>" +
      '<span class="shift-row-side"><span class="shift-row-total">' + fmtEUR(remaining) + "</span></span></button></li>";
  }
  function renderTabs() {
    var totalsEl = $("loanTotals");
    if (!totalsEl) return;
    var totals = openLoansTotals(loans, loanRepayments);
    totalsEl.innerHTML =
      kpiTile("Sie schulden mir", fmtEUR(totals.outCents), totals.outCents, null, fmtEUR) +
      kpiTile("Ich schulde", fmtEUR(totals.inCents), totals.inCents, null, fmtEUR);
    var byCreatedDesc = loans.slice().sort(function (a, b) { return new Date(b.createdAt) - new Date(a.createdAt); });
    var openOut = byCreatedDesc.filter(function (l) { return l.direction === "out" && loanRemainingCents(l, loanRepayments) > 0; });
    var openIn = byCreatedDesc.filter(function (l) { return l.direction === "in" && loanRemainingCents(l, loanRepayments) > 0; });
    var settled = byCreatedDesc.filter(function (l) { return loanRemainingCents(l, loanRepayments) <= 0; });
    var html = "";
    if (openOut.length) html += '<h2 class="section-title">Sie schulden dir</h2><div class="card"><ul class="row-list">' + openOut.map(loanRowHtml).join("") + "</ul></div>";
    if (openIn.length) html += '<h2 class="section-title">Du schuldest</h2><div class="card"><ul class="row-list">' + openIn.map(loanRowHtml).join("") + "</ul></div>";
    if (settled.length) html += '<h2 class="section-title">Erledigt</h2><div class="card loan-settled"><ul class="row-list">' + settled.map(loanRowHtml).join("") + "</ul></div>";
    $("loanLists").innerHTML = html;
    $("loansEmpty").hidden = loans.length > 0;
  }
  $("loanLists").addEventListener("click", function (event) {
    var row = event.target.closest("[data-loan-id]");
    if (row) openLoanSheet(row.getAttribute("data-loan-id"));
  });

  /* Tabs-Flow: Wer -> Richtung -> Betrag -> Pruefen */
  var loanStep = 0;
  var loanDraftDirection = null;
  function setLoanError(text) {
    var el = $("loanError");
    el.textContent = text || "";
    el.hidden = !text;
  }
  function renderLoanPersonChips() {
    var names = [];
    loans.forEach(function (loan) {
      var key = loan.person.trim().toLowerCase();
      if (!names.some(function (n) { return n.toLowerCase() === key; })) names.push(loan.person);
    });
    $("loanPersonChips").innerHTML = names.map(function (name) {
      return '<button type="button" class="chip quick-chip" data-loan-person="' + escapeHtml(name) + '">' + escapeHtml(name) + "</button>";
    }).join("");
  }
  function showLoanStep(step) {
    loanStep = step;
    document.querySelectorAll("[data-lstep]").forEach(function (el) {
      el.hidden = Number(el.getAttribute("data-lstep")) !== step;
    });
    $("loanStepLabel").textContent = "Schritt " + (step + 1) + " von 4";
    $("loanBarFill").style.width = ((step + 1) / 4 * 100) + "%";
    $("loanBackBtn").hidden = step === 0;
    $("loanNextBtn").textContent = step === 3 ? "Speichern" : "Weiter";
    if (step === 3) renderLoanSummary();
  }
  function renderLoanSummary() {
    var amount = parseMoneyStrict($("loanAmount").value);
    $("loanSummary").innerHTML =
      insightRow("Person", $("loanPerson").value.trim() || "\u2014", "") +
      insightRow("Richtung", loanDraftDirection === "out" ? "Ich verleihe (sie schulden mir)" :
        loanDraftDirection === "in" ? "Ich leihe (ich schulde)" : "\u2014", "") +
      insightRow("Betrag", amount.cents === null ? "\u2014" : fmtEUR(amount.cents), "") +
      insightRow("Fällig bis", $("loanDue").value ? fmtDateDE(parseDueDate($("loanDue").value) || new Date()) : "—", "") +
      insightRow("Notiz", $("loanNote").value.trim() || "\u2014", "");
  }
  function openLoanFlow() {
    $("loanPerson").value = "";
    $("loanAmount").value = "";
    $("loanNote").value = "";
    $("loanDue").value = "";
    loanDraftDirection = null;
    document.querySelectorAll("[data-loan-dir]").forEach(function (btn) {
      btn.classList.remove("is-selected");
      btn.setAttribute("aria-pressed", "false");
    });
    renderLoanPersonChips();
    setLoanError("");
    $("loanFlow").hidden = false;
    document.body.style.overflow = "hidden";
    showLoanStep(0);
  }
  function closeLoanFlow() {
    $("loanFlow").hidden = true;
    document.body.style.overflow = "";
  }
  function saveLoanFlow() {
    var amountParsed = parseMoneyStrict($("loanAmount").value);
    var record = {
      id: newId(),
      person: $("loanPerson").value.trim(),
      direction: loanDraftDirection,
      amount: amountParsed.cents === null ? "" : moneyString(amountParsed.cents),
      dueDate: $("loanDue").value || null,
      note: $("loanNote").value.trim() || null,
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
    };
    var error = validateLoan(record);
    if (error) {
      setLoanError(error);
      showLoanStep(error.indexOf("Namen") !== -1 ? 0 : error.indexOf("Richtung") !== -1 ? 1 : 2);
      return;
    }
    loans.push(record);
    persistLoanRecord(record);
    closeLoanFlow();
    render();
    openLoanSheet(record.id);
  }
  $("loanAbortBtn").addEventListener("click", closeLoanFlow);
  $("loanBackBtn").addEventListener("click", function () { if (loanStep > 0) showLoanStep(loanStep - 1); });
  $("loanNextBtn").addEventListener("click", function () {
    setLoanError("");
    if (loanStep === 0 && !$("loanPerson").value.trim()) { setLoanError("Bitte einen Namen eingeben oder antippen."); return; }
    if (loanStep === 1 && !loanDraftDirection) { setLoanError("Bitte wählen: verleihen oder leihen?"); return; }
    if (loanStep === 2) {
      var amt = parseMoneyStrict($("loanAmount").value);
      if (amt.invalid || amt.cents === null || amt.cents <= 0) { setLoanError("Bitte einen Betrag über 0 € eingeben."); return; }
    }
    if (loanStep === 3) { saveLoanFlow(); return; }
    showLoanStep(loanStep + 1);
  });
  $("loanPersonChips").addEventListener("click", function (event) {
    var chip = event.target.closest("[data-loan-person]");
    if (chip) $("loanPerson").value = chip.getAttribute("data-loan-person");
  });
  $("loanFlow").addEventListener("click", function (event) {
    var dirBtn = event.target.closest("[data-loan-dir]");
    if (dirBtn) {
      loanDraftDirection = dirBtn.getAttribute("data-loan-dir");
      document.querySelectorAll("[data-loan-dir]").forEach(function (btn) {
        var sel = btn === dirBtn;
        btn.classList.toggle("is-selected", sel);
        btn.setAttribute("aria-pressed", sel ? "true" : "false");
      });
      return;
    }
    var amtChip = event.target.closest("[data-loan-amt]");
    if (amtChip) $("loanAmount").value = amtChip.getAttribute("data-loan-amt") + ",00";
  });

  /* Tab-Detail-Sheet mit Rückzahlungen */
  var currentLoanId = null;
  var loanDeleteArmed = false;
  function setLoanSheetError(text) {
    var el = $("loanSheetError");
    el.textContent = text || "";
    el.hidden = !text;
  }
  function openLoanSheet(loanId) {
    var loan = loans.filter(function (l) { return l.id === loanId; })[0];
    if (!loan) return;
    currentLoanId = loanId;
    loanDeleteArmed = false;
    setLoanSheetError("");
    var remaining = loanRemainingCents(loan, loanRepayments);
    var principal = centsOf(loan.amount);
    var repaid = principal - remaining;
    var pct = principal > 0 ? Math.round(repaid * 100 / principal) : 0;
    $("loanSheetTitle").textContent = loan.person;
    var detailHtml =
      insightRow("Richtung", loan.direction === "out" ? "Sie schulden dir" : "Du schuldest", "") +
      (loan.note ? insightRow("Notiz", loan.note, "") : "") +
      insightRow("Betrag", fmtEUR(principal), "") +
      insightRow("Zurückgezahlt", fmtEUR(repaid), "") +
      insightRow("Offen", fmtEUR(remaining), "");
    var loanDueParsed = parseDueDate(loan.dueDate);
    if (loan.direction === "out" && loanDueParsed) {
      detailHtml += insightRow("Fällig bis", fmtDateDE(loanDueParsed), "");
    }
    if (loan.direction === "in" && remaining > 0) {
      var plan = loanDuePlan(loan, loanRepayments, new Date(), 3);
      detailHtml += '<div class="loan-plan-box' + (plan.overdue ? " is-overdue" : "") + '">';
      if (!plan.hasDue) {
        detailHtml += insightRow("Fälligkeit", "nicht gesetzt", "") +
          '<p class="loan-plan-hint">Trage unten ein Fälligkeitsdatum ein – dann siehst du hier, wie viel du pro Schicht zurücklegen musst.</p>';
      } else if (plan.overdue) {
        detailHtml += insightRow("Fällig bis", fmtDateDE(plan.dueDate) + " (überfällig)", "") +
          insightRow("Offen", fmtEUR(remaining), "");
        detailHtml += '<p class="loan-plan-hint">Am besten <strong>sofort</strong> zahlen oder bei der nächsten Schicht die vollen ' +
          escapeHtml(fmtEUR(plan.perShiftCents)) + " zurücklegen.</p>";
      } else {
        detailHtml += insightRow("Fällig bis", fmtDateDE(plan.dueDate), "") +
          insightRow("Noch Zeit", plan.daysLeft === 0 ? "heute fällig" : plan.daysLeft === 1 ? "1 Tag" : plan.daysLeft + " Tage", "") +
          insightRow("Schichten übrig (bei 3/Woche)", String(plan.shiftsLeft), "") +
          insightRow("Pro Schicht zurücklegen", fmtEUR(plan.perShiftCents), "") +
          insightRow("Pro Woche (3 Schichten)", fmtEUR(plan.perWeekCents), "");
      }
      detailHtml += "</div>";
    }
    detailHtml +=
      '<div class="loan-progress-wrap">' + loanProgressBar(pct, remaining <= 0) +
      '<span class="loan-progress-text">' + pct + "% erledigt</span></div>";
    $("loanDetail").innerHTML = detailHtml;
    $("loanDueDate").value = loanDueParsed ? loan.dueDate : "";
    var history = loanRepayments.filter(function (r) { return r.loanId === loanId; })
      .sort(function (a, b) { return new Date(a.createdAt) - new Date(b.createdAt); });
    $("loanHistory").innerHTML = history.length ? history.map(function (r) {
      return '<div class="loan-history-row"><span>' + fmtDateDE(new Date(r.createdAt)) +
        (r.note ? " \u00b7 " + escapeHtml(r.note) : "") + "</span><strong>" + fmtEUR(centsOf(r.amount)) + "</strong></div>";
    }).join("") : '<p class="inline-hint">Noch keine Rückzahlung.</p>';
    $("loanRepayAmount").value = "";
    var deleteBtn = $("deleteLoanBtn");
    deleteBtn.textContent = "Tab löschen";
    deleteBtn.classList.remove("is-armed");
    var backdrop = $("loanBackdrop"), sheet = $("loanSheet");
    backdrop.hidden = false;
    sheet.hidden = false;
    document.body.style.overflow = "hidden";
    requestAnimationFrame(function () { backdrop.classList.add("is-open"); sheet.classList.add("is-open"); });
  }
  function closeLoanSheet() {
    var backdrop = $("loanBackdrop"), sheet = $("loanSheet");
    backdrop.classList.remove("is-open");
    sheet.classList.remove("is-open");
    document.body.style.overflow = "";
    setTimeout(function () { backdrop.hidden = true; sheet.hidden = true; }, 430);
  }
  function submitRepayment(amountCents) {
    var loan = loans.filter(function (l) { return l.id === currentLoanId; })[0];
    if (!loan) return;
    var remaining = loanRemainingCents(loan, loanRepayments);
    if (!amountCents || amountCents <= 0) { setLoanSheetError("Bitte einen Betrag über 0 € eingeben."); return; }
    if (amountCents > remaining) { setLoanSheetError("Mehr als offen (" + fmtEUR(remaining) + ") geht nicht."); return; }
    setLoanSheetError("");
    var record = { id: newId(), loanId: loan.id, amount: moneyString(amountCents), note: null, createdAt: new Date().toISOString() };
    loanRepayments.push(record);
    persistRepaymentRecord(record);
    render();
    if (loanRemainingCents(loan, loanRepayments) <= 0) closeLoanSheet();
    else openLoanSheet(loan.id);
  }
  $("loanCancelBtn").addEventListener("click", closeLoanSheet);
  $("loanDueSaveBtn").addEventListener("click", function () {
    var loan = loans.filter(function (l) { return l.id === currentLoanId; })[0];
    if (!loan) return;
    var value = $("loanDueDate").value || null;
    if (value && !parseDueDate(value)) { setLoanSheetError("Bitte ein gültiges Fälligkeitsdatum wählen."); return; }
    loan.dueDate = value;
    loan.updatedAt = new Date().toISOString();
    setLoanSheetError("");
    persistLoanRecord(loan);
    render();
    openLoanSheet(loan.id);
  });
  $("loanDoneBtn").addEventListener("click", closeLoanSheet);
  $("loanBackdrop").addEventListener("click", closeLoanSheet);
  $("loanRepayBtn").addEventListener("click", function () {
    var parsed = parseMoneyStrict($("loanRepayAmount").value);
    if (parsed.invalid || parsed.cents === null) { setLoanSheetError("Bitte einen gültigen Betrag eingeben."); return; }
    submitRepayment(parsed.cents);
  });
  $("loanSettleBtn").addEventListener("click", function () {
    var loan = loans.filter(function (l) { return l.id === currentLoanId; })[0];
    if (loan) submitRepayment(loanRemainingCents(loan, loanRepayments));
  });
  $("loanRepayRestBtn").addEventListener("click", function () {
    var loan = loans.filter(function (l) { return l.id === currentLoanId; })[0];
    if (loan) $("loanRepayAmount").value = comma2String(loanRemainingCents(loan, loanRepayments));
  });
  $("loanRepayHalfBtn").addEventListener("click", function () {
    var loan = loans.filter(function (l) { return l.id === currentLoanId; })[0];
    if (loan) $("loanRepayAmount").value = comma2String(Math.floor(loanRemainingCents(loan, loanRepayments) / 2));
  });
  $("deleteLoanBtn").addEventListener("click", function () {
    var btn = $("deleteLoanBtn");
    if (!loanDeleteArmed) {
      loanDeleteArmed = true;
      btn.textContent = "Wirklich löschen? Nochmal tippen";
      btn.classList.add("is-armed");
      setTimeout(function () {
        loanDeleteArmed = false;
        btn.textContent = "Tab löschen";
        btn.classList.remove("is-armed");
      }, 3000);
      return;
    }
    var loanId = currentLoanId;
    loans = loans.filter(function (l) { return l.id !== loanId; });
    loanRepayments = loanRepayments.filter(function (r) { return r.loanId !== loanId; });
    persistLoanDelete(loanId);
    loanDeleteArmed = false;
    closeLoanSheet();
    render();
  });

  /* ----- Ausgaben-Sheet ----- */
  function setExpenseCategory(category) {
    if (!expenseCategories.some(function (c) { return c.key === category; })) {
      category = expenseCategories.length ? expenseCategories[0].key : category;
    }
    document.querySelectorAll("#expenseCategories .chip").forEach(function (chip) {
      var active = chip.getAttribute("data-category") === category;
      chip.classList.toggle("is-selected", active);
      chip.setAttribute("aria-pressed", active ? "true" : "false");
    });
  }
  function selectedExpenseCategory() {
    var active = document.querySelector("#expenseCategories .chip.is-selected");
    if (active) return active.getAttribute("data-category");
    return expenseCategories.length ? expenseCategories[0].key : "sonstiges";
  }
  function renderShiftExpenses() {
    var card = $("shiftExpensesCard");
    if (!card) return;
    card.hidden = !editingId;
    if (!editingId) return;
    var linked = linkedExpensesFor(editingId).slice().sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; });
    $("shiftExpenseList").innerHTML = linked.map(function (e) { return expenseRowHtml(e, true); }).join("");
    var total = linkedExpenseCents(editingId);
    $("shiftExpensesTotal").textContent = total > 0 ? "−" + fmtEUR(total) : "keine";
  }
  function populateExpenseShiftSelect(selectedId) {
    var select = $("eShift");
    var options = ['<option value="">Keine Schicht</option>'];
    sortedDesc().forEach(function (shift) {
      options.push('<option value="' + escapeHtml(shift.id) + '">' + escapeHtml(shiftOptionLabel(shift)) + "</option>");
    });
    select.innerHTML = options.join("");
    select.value = selectedId && shiftById(selectedId) ? selectedId : "";
    select.disabled = shifts.length === 0;
  }
  function openExpenseEditor(expense, presetShiftId) {
    editingExpenseId = expense ? expense.id : null;
    deleteExpenseArmed = false;
    $("deleteExpenseBtn").hidden = !expense;
    $("deleteExpenseBtn").textContent = "Ausgabe löschen";
    $("deleteExpenseBtn").classList.remove("is-armed");
    $("expenseEditorTitle").textContent = expense ? "Ausgabe bearbeiten" : "Neue Ausgabe";
    setError("expenseError", "");
    $("eAmount").value = expense ? comma2String(centsOf(expense.amount)) : "";
    $("eNote").value = expense ? (expense.note || "") : "";
    renderExpenseCategoryChips();
    setExpenseCategory(expense ? expense.category : "essen");
    var presetShiftId = presetShiftId || null;
    if (!expense && !presetShiftId) {
      var todayKey = dateInputValue(new Date());
      var todayShift = shifts.filter(function (s) { return dateInputValue(new Date(s.start)) === todayKey; })[0];
      if (todayShift) presetShiftId = todayShift.id;
    }
    var presetShift = presetShiftId ? shiftById(presetShiftId) : null;
    $("eDate").value = expense ? expense.date :
      (presetShift ? dateInputValue(new Date(presetShift.start)) : dateInputValue(new Date()));
    populateExpenseShiftSelect(expense ? expense.shiftId : presetShiftId);

    var backdrop = $("expenseBackdrop");
    var sheet = $("expenseSheet");
    backdrop.hidden = false;
    sheet.hidden = false;
    document.body.style.overflow = "hidden";
    requestAnimationFrame(function () {
      backdrop.classList.add("is-open");
      sheet.classList.add("is-open");
    });
  }
  function closeExpenseEditor() {
    var backdrop = $("expenseBackdrop");
    var sheet = $("expenseSheet");
    backdrop.classList.remove("is-open");
    sheet.classList.remove("is-open");
    sheet.style.visibility = "visible";
    document.body.style.overflow = "";
    setTimeout(function () {
      backdrop.hidden = true;
      sheet.hidden = true;
      sheet.style.visibility = "";
    }, 430);
  }
  function saveExpenseEditor() {
    setError("expenseError", "");
    var amount = parseMoneyStrict($("eAmount").value);
    var nowIso = new Date().toISOString();
    var existing = editingExpenseId ? expenses.filter(function (e) { return e.id === editingExpenseId; })[0] : null;
    var record = {
      id: existing ? existing.id : newId(),
      date: $("eDate").value,
      category: selectedExpenseCategory(),
      amount: amount.cents === null ? "" : moneyString(amount.cents),
      note: $("eNote").value.trim() || null,
      shiftId: $("eShift").value || null,
      createdAt: existing ? existing.createdAt : nowIso,
      updatedAt: nowIso
    };
    var error = validateExpense(record, expenseCategories);
    if (error) { setError("expenseError", error); return; }
    if (existing) expenses = expenses.map(function (e) { return e.id === record.id ? record : e; });
    else expenses.push(record);
    saveExpenses(expenses);
    closeExpenseEditor();
    render();
    renderShiftExpenses();
    updatePreview();
  }


  /* ----- Downloads ----- */
  function download(filename, content, type) {
    var blob = new Blob([content], { type: type });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }
  function todayStamp() { return dateInputValue(new Date()); }
  function showSettingsMessage(text) {
    var el = $("settingsSuccess");
    el.textContent = text;
    el.hidden = !text;
  }

  /* ----- Events ----- */
  document.querySelectorAll(".tab").forEach(function (tab) {
    tab.addEventListener("click", function () { switchView(tab.getAttribute("data-tab")); });
  });
  $("main").addEventListener("click", function (event) {
    var monthButton = event.target.closest("[data-month-key]");
    if (monthButton) {
      analyticsMonth = monthFromKey(monthButton.getAttribute("data-month-key"));
      switchView("analyse");
      renderAnalytics();
      return;
    }
    var expenseButton = event.target.closest("[data-expense-id]");
    if (expenseButton) {
      var expense = expenses.filter(function (e) { return e.id === expenseButton.getAttribute("data-expense-id"); })[0];
      if (expense) openExpenseEditor(expense);
      return;
    }
    var button = event.target.closest("[data-edit-id]");
    if (!button) return;
    var shift = shifts.filter(function (s) { return s.id === button.getAttribute("data-edit-id"); })[0];
    if (shift) openEditor(shift);
  });

  $("brandHomeBtn").addEventListener("click", function () { switchView("start"); });
  $("replayOnboardingTopBtn").addEventListener("click", openOnboarding);
  $("openSettingsBtn").addEventListener("click", function () { switchView("einstellungen"); });

  $("addBtn").addEventListener("click", function () {
    if (currentView === "ausgaben") openExpenseEditor(null);
    else if (currentView === "tabs") openLoanFlow();
    else openQuickFlow();
  });
  $("emptyAddBtn").addEventListener("click", function () { openQuickFlow(); });
  $("shiftsEmptyAddBtn").addEventListener("click", function () { openQuickFlow(); });
  $("cancelBtn").addEventListener("click", closeEditor);
  $("sheetBackdrop").addEventListener("click", closeEditor);
  $("doneBtn").addEventListener("click", saveEditor);
  $("editorForm").addEventListener("submit", function (event) { event.preventDefault(); saveEditor(); });
  ["fDate", "fStart", "fEnd", "fBreak", "fTipCash", "fTipCard", "fWage"].forEach(function (id) {
    $(id).addEventListener("input", updatePreview);
  });
  $("fTipUnknown").addEventListener("change", function () { syncTipUnknownUI(); updatePreview(); });
  $("fTipSeparate").addEventListener("change", function () {
    var separate = $("fTipSeparate").checked;
    $("fTipCardWrap").hidden = !separate;
    $("fTipCashLabel").textContent = separate ? "Bar" : "Trinkgeld";
    if (separate) {
      $("fTipCard").value = "";
    } else {
      var cash = parseMoneyStrict($("fTipCash").value).cents || 0;
      var card = parseMoneyStrict($("fTipCard").value).cents || 0;
      $("fTipCash").value = cash + card === 0 ? "" : comma2String(cash + card);
      $("fTipCard").value = "";
    }
    updatePreview();
  });

  /* Ausgaben-Sheet */
  $("expenseCancelBtn").addEventListener("click", closeExpenseEditor);
  $("expenseBackdrop").addEventListener("click", closeExpenseEditor);
  $("expenseDoneBtn").addEventListener("click", saveExpenseEditor);
  $("expenseForm").addEventListener("submit", function (event) { event.preventDefault(); saveExpenseEditor(); });
  $("expenseCategories").addEventListener("click", function (event) {
    var chip = event.target.closest("[data-category]");
    if (chip) setExpenseCategory(chip.getAttribute("data-category"));
  });
  $("deleteExpenseBtn").addEventListener("click", function () {
    var btn = $("deleteExpenseBtn");
    if (!deleteExpenseArmed) {
      deleteExpenseArmed = true;
      btn.textContent = "Wirklich löschen? Nochmal tippen";
      btn.classList.add("is-armed");
      setTimeout(function () {
        deleteExpenseArmed = false;
        btn.textContent = "Ausgabe löschen";
        btn.classList.remove("is-armed");
      }, 3000);
      return;
    }
    expenses = expenses.filter(function (e) { return e.id !== editingExpenseId; });
    saveExpenses(expenses);
    closeExpenseEditor();
    render();
    renderShiftExpenses();
    updatePreview();
  });

  /* Schicht-Editor: verlinkte Ausgaben */
  $("addExpenseToShiftBtn").addEventListener("click", function () {
    if (editingId) openExpenseEditor(null, editingId);
  });
  $("shiftExpenseList").addEventListener("click", function (event) {
    var button = event.target.closest("[data-expense-id]");
    if (!button) return;
    var expense = expenses.filter(function (e) { return e.id === button.getAttribute("data-expense-id"); })[0];
    if (expense) openExpenseEditor(expense);
  });

  /* Monatsnavigation – Dashboard, Ausgaben und Analyse haben getrennte Monat-States. */
  $("dashPrev").addEventListener("click", function () { dashboardMonth = addMonths(dashboardMonth, -1); renderDashboard(); });
  $("dashNext").addEventListener("click", function () { dashboardMonth = addMonths(dashboardMonth, 1); renderDashboard(); });
  $("dashToday").addEventListener("click", function () { dashboardMonth = monthStart(new Date()); renderDashboard(); });
  $("expPrev").addEventListener("click", function () { expensesMonth = addMonths(expensesMonth, -1); renderExpenses(); });
  $("expNext").addEventListener("click", function () { expensesMonth = addMonths(expensesMonth, 1); renderExpenses(); });
  $("expToday").addEventListener("click", function () { expensesMonth = monthStart(new Date()); renderExpenses(); });
  $("exportExpensesCsvBtn").addEventListener("click", function () {
    var year = expensesMonth.getFullYear(), monthIndex = expensesMonth.getMonth();
    var suffix = year + "-" + pad2(monthIndex + 1);
    download("TipsyLedger_Ausgaben_" + suffix + ".csv",
      csvExpenses(expensesInMonth(expenses, year, monthIndex), expenseCategories), "text/csv;charset=utf-8");
  });
  $("anaPrev").addEventListener("click", function () { analyticsMonth = addMonths(analyticsMonth, -1); renderAnalytics(); });
  $("anaNext").addEventListener("click", function () { analyticsMonth = addMonths(analyticsMonth, 1); renderAnalytics(); });
  $("anaToday").addEventListener("click", function () { analyticsMonth = monthStart(new Date()); renderAnalytics(); });

  function setHoursGranularity(granularity) {
    var weekly = granularity === "week";
    $("hoursWeek").setAttribute("aria-selected", weekly ? "true" : "false");
    $("hoursMonth").setAttribute("aria-selected", weekly ? "false" : "true");
    $("hoursWeek").classList.toggle("is-active", weekly);
    $("hoursMonth").classList.toggle("is-active", !weekly);
    renderAnalytics(weekly ? "week" : "month");
  }
  $("hoursMonth").addEventListener("click", function () { setHoursGranularity("month"); });
  $("hoursWeek").addEventListener("click", function () { setHoursGranularity("week"); });
  $("exportMonthCsvBtn").addEventListener("click", function () {
    var year = analyticsMonth.getFullYear(), monthIndex = analyticsMonth.getMonth();
    var suffix = analyticsMonth.getFullYear() + "-" + pad2(monthIndex + 1);
    download("TipsyLedger_Analyse_" + suffix + ".csv", csvExportMonth(shifts, year, monthIndex), "text/csv;charset=utf-8");
  });

  $("deleteShiftBtn").addEventListener("click", function () {
    var btn = $("deleteShiftBtn");
    if (!deleteArmed) {
      deleteArmed = true;
      btn.textContent = "Wirklich löschen? Nochmal tippen";
      btn.classList.add("is-armed");
      setTimeout(function () {
        deleteArmed = false;
        btn.textContent = "Schicht löschen";
        btn.classList.remove("is-armed");
      }, 3000);
      return;
    }
    var removedShiftId = editingId;
    var unlinkIso = new Date().toISOString();
    shifts = shifts.filter(function (s) { return s.id !== editingId; });
    expenses = expenses.map(function (e) {
      return e.shiftId === removedShiftId ? Object.assign({}, e, { shiftId: null, updatedAt: unlinkIso }) : e;
    });
    saveShifts(shifts);
    saveExpenses(expenses);
    closeEditor();
    render();
  });

  /* Ausgaben-Kategorien */
  function slugifyCategory(label) {
    var base = String(label || "").toLowerCase()
      .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "kategorie";
    var key = base, n = 2;
    while (expenseCategories.some(function (c) { return c.key === key && c.id !== editingCategoryId; })) {
      key = base + "-" + n; n++;
    }
    return key;
  }
  function persistCategoryRecord(cat) {
    if (remoteMode) {
      remoteRequest("PUT", "api/expense-categories/" + cat.id, cloneValue(cat)).catch(function (error) { remoteReport(error); });
    } else {
      saveExpenseCategoriesLocal(expenseCategories);
    }
  }
  function persistCategoryDelete(id) {
    if (remoteMode) {
      remoteRequest("DELETE", "api/expense-categories/" + id).catch(function (error) { remoteReport(error); });
    } else {
      saveExpenseCategoriesLocal(expenseCategories);
    }
  }
  function persistVenueRecord(venue) {
    if (remoteMode) {
      return remoteRequest("PUT", "api/venues/" + venue.id, cloneValue(venue)).catch(function (error) { remoteReport(error); });
    }
    saveVenuesLocal(venues);
    return Promise.resolve();
  }
  function persistVenueDelete(id) {
    if (remoteMode) {
      remoteRequest("DELETE", "api/venues/" + id).catch(function (error) { remoteReport(error); });
    } else {
      saveVenuesLocal(venues);
    }
  }
  function persistTemplateRecord(template) {
    if (remoteMode) {
      return remoteRequest("PUT", "api/shift-templates/" + template.id, cloneValue(template)).catch(function (error) { remoteReport(error); });
    }
    saveShiftTemplatesLocal(shiftTemplates);
    return Promise.resolve();
  }
  function persistTemplateDelete(id) {
    if (remoteMode) {
      remoteRequest("DELETE", "api/shift-templates/" + id).catch(function (error) { remoteReport(error); });
    } else {
      saveShiftTemplatesLocal(shiftTemplates);
    }
  }
  function venueById(id) {
    return venues.filter(function (v) { return v.id === id; })[0] || null;
  }
  function persistLoanRecord(loan) {
    if (remoteMode) {
      return remoteRequest("PUT", "api/loans/" + loan.id, cloneValue(loan)).catch(function (error) { remoteReport(error); });
    }
    saveListToStorage(LOANS_KEY, loans);
    return Promise.resolve();
  }
  function persistLoanDelete(id) {
    if (remoteMode) {
      return remoteRequest("DELETE", "api/loans/" + id).catch(function (error) { remoteReport(error); });
    }
    saveListToStorage(LOANS_KEY, loans);
    saveListToStorage(REPAYMENTS_KEY, loanRepayments);
    return Promise.resolve();
  }
  function persistRepaymentRecord(rep) {
    if (remoteMode) {
      return remoteRequest("PUT", "api/loan-repayments/" + rep.id, cloneValue(rep)).catch(function (error) { remoteReport(error); });
    }
    saveListToStorage(REPAYMENTS_KEY, loanRepayments);
    return Promise.resolve();
  }
  function categoryColor(key) {
    var cat = expenseCategories.filter(function (c) { return c.key === key; })[0];
    return cat ? cat.color : "#8A8D93";
  }
  function renderExpenseCategoryChips() {
    $("expenseCategories").innerHTML = expenseCategories.map(function (cat) {
      return '<button type="button" class="chip" data-category="' + escapeHtml(cat.key) + '" aria-pressed="false">' +
        '<span class="cat-dot" style="background:' + escapeHtml(cat.color) + '"></span>' + escapeHtml(cat.label) + "</button>";
    }).join("");
  }

  /* Einstellungen */
  function renderSettingsForm() {
    $("setDisplayName").value = settings.displayName || "";
    $("setWage").value = settings.defaultHourlyWage ? comma2String(centsOf(settings.defaultHourlyWage)) : "";
    $("setBreak").value = String(settings.defaultBreakMinutes || 0);
    $("setLocation").value = settings.defaultLocation || "";
  }
  renderSettingsForm();

  /* Privacy-Modus: Auge in der App-Bar + Schalter in den Einstellungen (geräte-lokal). */
  var EYE_OPEN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="3"/></svg>';
  var EYE_OFF = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.9 9.9a3 3 0 0 0 4.24 4.24"/><path d="M10.7 5.6A9.8 9.8 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a17.6 17.6 0 0 1-2.85 3.65"/><path d="M6.6 6.75A13.9 13.9 0 0 0 2.5 12S6 18.5 12 18.5c1.2 0 2.3-.26 3.3-.7"/><path d="M4 4l16 16"/></svg>';
  function syncPrivacyControls() {
    var btn = $("privacyToggleBtn");
    if (btn) {
      btn.setAttribute("aria-pressed", amountsHidden ? "true" : "false");
      btn.setAttribute("aria-label", amountsHidden ? "Beträge anzeigen" : "Beträge verstecken");
      btn.innerHTML = amountsHidden ? EYE_OFF : EYE_OPEN;
      btn.classList.toggle("is-on", amountsHidden);
    }
    var chk = $("setHideAmounts");
    if (chk) chk.checked = amountsHidden;
  }
  function applyAmountsHidden(on) {
    setAmountsHidden(on);
    saveAmountsHidden(on);
    syncPrivacyControls();
    render();
    if (typeof updatePreview === "function") updatePreview();
  }
  $("privacyToggleBtn").addEventListener("click", function () { applyAmountsHidden(!amountsHidden); });
  $("setHideAmounts").addEventListener("change", function () { applyAmountsHidden($("setHideAmounts").checked); });
  syncPrivacyControls();

  function swatchButtonsHtml(selectedColor, attrName) {
    return EXPENSE_COLOR_PRESETS.map(function (color) {
      return '<button type="button" class="swatch' + (color === selectedColor ? " is-selected" : "") +
        '" ' + attrName + '="' + color + '" style="background:' + color + '" aria-label="Farbe ' + color + '"></button>';
    }).join("");
  }
  function renderCategorySettings() {
    var list = $("categoryList");
    if (!list) return;
    list.innerHTML = expenseCategories.map(function (cat) {
      var armed = armedCategoryDeleteId === cat.id;
      return '<div class="cat-row"><span class="cat-dot" style="background:' + escapeHtml(cat.color) + '"></span>' +
        '<span class="cat-row-label">' + escapeHtml(cat.label) + "</span>" +
        '<button type="button" class="cat-row-btn" data-cat-edit="' + escapeHtml(cat.id) + '">Bearbeiten</button>' +
        '<button type="button" class="cat-row-btn cat-row-btn--danger' + (armed ? " is-armed" : "") +
        '" data-cat-delete="' + escapeHtml(cat.id) + '">' + (armed ? "Sicher?" : "Löschen") + "</button></div>";
    }).join("") || '<p class="inline-hint">Noch keine Kategorien.</p>';
    $("catColors").innerHTML = swatchButtonsHtml(selectedCatColor, "data-color");
    $("saveCategoryBtn").textContent = editingCategoryId ? "Kategorie speichern" : "Kategorie hinzufügen";
    $("cancelCategoryEditBtn").hidden = !editingCategoryId;
  }
  function resetCategoryForm() {
    editingCategoryId = null;
    armedCategoryDeleteId = null;
    $("catLabel").value = "";
    selectedCatColor = EXPENSE_COLOR_PRESETS[0];
    setError("categoryError", "");
    renderCategorySettings();
  }
  $("catColors").addEventListener("click", function (event) {
    var swatch = event.target.closest("[data-color]");
    if (!swatch) return;
    selectedCatColor = swatch.getAttribute("data-color");
    renderCategorySettings();
  });
  $("categoryList").addEventListener("click", function (event) {
    var editBtn = event.target.closest("[data-cat-edit]");
    var deleteBtn = event.target.closest("[data-cat-delete]");
    setError("categoryError", "");
    if (editBtn) {
      var cat = expenseCategories.filter(function (c) { return c.id === editBtn.getAttribute("data-cat-edit"); })[0];
      if (!cat) return;
      editingCategoryId = cat.id;
      armedCategoryDeleteId = null;
      $("catLabel").value = cat.label;
      selectedCatColor = cat.color;
      renderCategorySettings();
      return;
    }
    if (!deleteBtn) return;
    var deleteId = deleteBtn.getAttribute("data-cat-delete");
    var target = expenseCategories.filter(function (c) { return c.id === deleteId; })[0];
    if (!target) return;
    var used = expenses.filter(function (e) { return e.category === target.key; }).length;
    if (used > 0) {
      setError("categoryError", "„" + target.label + "“ wird noch für " + used + (used === 1 ? " Ausgabe" : " Ausgaben") + " verwendet. Erst diese Ausgaben ändern oder löschen.");
      return;
    }
    if (armedCategoryDeleteId !== deleteId) {
      armedCategoryDeleteId = deleteId;
      renderCategorySettings();
      setTimeout(function () { if (armedCategoryDeleteId === deleteId) { armedCategoryDeleteId = null; renderCategorySettings(); } }, 3000);
      return;
    }
    expenseCategories = expenseCategories.filter(function (c) { return c.id !== deleteId; });
    if (editingCategoryId === deleteId) editingCategoryId = null;
    armedCategoryDeleteId = null;
    persistCategoryDelete(deleteId);
    renderCategorySettings();
    renderExpenseCategoryChips();
    renderExpenses();
    showSettingsMessage("Kategorie „" + target.label + "“ gelöscht.");
  });
  $("saveCategoryBtn").addEventListener("click", function () {
    var label = $("catLabel").value.trim().slice(0, 60);
    if (!label) { setError("categoryError", "Bitte einen Namen eingeben."); return; }
    setError("categoryError", "");
    var nowIso = new Date().toISOString();
    var existing = editingCategoryId ? expenseCategories.filter(function (c) { return c.id === editingCategoryId; })[0] : null;
    var record = {
      id: existing ? existing.id : newId(),
      key: existing ? existing.key : slugifyCategory(label),
      label: label,
      color: selectedCatColor,
      updatedAt: nowIso
    };
    if (existing) {
      expenseCategories = expenseCategories.map(function (c) { return c.id === record.id ? record : c; });
    } else {
      expenseCategories.push(record);
    }
    persistCategoryRecord(record);
    resetCategoryForm();
    renderExpenseCategoryChips();
    render();
    showSettingsMessage("Kategorie „" + label + "“ gespeichert.");
  });
  $("cancelCategoryEditBtn").addEventListener("click", resetCategoryForm);
  renderCategorySettings();

  function renderVenuesSettings() {
    var list = $("venueList");
    if (!list) return;
    list.innerHTML = venues.map(function (venue) {
      var armed = armedVenueDeleteId === venue.id;
      var wageText = venue.wage ? " · " + fmtEUR(centsOf(venue.wage)) + "/h" : "";
      return '<div class="cat-row"><span class="cat-dot" style="background:' + escapeHtml(venue.color) + '"></span>' +
        '<span class="cat-row-label">' + escapeHtml(venue.name) + escapeHtml(wageText) + "</span>" +
        '<button type="button" class="cat-row-btn" data-venue-edit="' + escapeHtml(venue.id) + '">Bearbeiten</button>' +
        '<button type="button" class="cat-row-btn cat-row-btn--danger' + (armed ? " is-armed" : "") +
        '" data-venue-delete="' + escapeHtml(venue.id) + '">' + (armed ? "Sicher?" : "Löschen") + "</button></div>";
    }).join("") || '<p class="inline-hint">Noch keine Arbeitsorte.</p>';
    $("venueColors").innerHTML = swatchButtonsHtml(selectedVenueColor, "data-color");
    $("saveVenueBtn").textContent = editingVenueId ? "Arbeitsort speichern" : "Arbeitsort hinzufügen";
    $("cancelVenueEditBtn").hidden = !editingVenueId;
  }
  function resetVenueForm() {
    editingVenueId = null;
    armedVenueDeleteId = null;
    $("venueName").value = "";
    $("venueWage").value = "";
    selectedVenueColor = EXPENSE_COLOR_PRESETS[0];
    setError("venueError", "");
    renderVenuesSettings();
  }
  $("venueColors").addEventListener("click", function (event) {
    var swatch = event.target.closest("[data-color]");
    if (!swatch) return;
    selectedVenueColor = swatch.getAttribute("data-color");
    renderVenuesSettings();
  });
  $("venueList").addEventListener("click", function (event) {
    setError("venueError", "");
    var editBtn = event.target.closest("[data-venue-edit]");
    var deleteBtn = event.target.closest("[data-venue-delete]");
    if (editBtn) {
      var venue = venueById(editBtn.getAttribute("data-venue-edit"));
      if (!venue) return;
      editingVenueId = venue.id;
      armedVenueDeleteId = null;
      $("venueName").value = venue.name;
      $("venueWage").value = venue.wage ? comma2String(centsOf(venue.wage)) : "";
      selectedVenueColor = venue.color;
      renderVenuesSettings();
      return;
    }
    if (!deleteBtn) return;
    var deleteId = deleteBtn.getAttribute("data-venue-delete");
    if (armedVenueDeleteId !== deleteId) {
      armedVenueDeleteId = deleteId;
      renderVenuesSettings();
      setTimeout(function () { if (armedVenueDeleteId === deleteId) { armedVenueDeleteId = null; renderVenuesSettings(); } }, 3000);
      return;
    }
    venues = venues.filter(function (v) { return v.id !== deleteId; });
    if (editingVenueId === deleteId) editingVenueId = null;
    armedVenueDeleteId = null;
    shiftTemplates.forEach(function (tpl) {
      if (tpl.venueId === deleteId) { tpl.venueId = null; persistTemplateRecord(tpl); }
    });
    persistVenueDelete(deleteId);
    renderVenuesSettings();
    renderTemplatesSettings();
    showSettingsMessage("Arbeitsort gelöscht.");
  });
  $("saveVenueBtn").addEventListener("click", function () {
    var name = $("venueName").value.trim().slice(0, 60);
    if (!name) { setError("venueError", "Bitte einen Namen eingeben."); return; }
    var wage = parseMoneyStrict($("venueWage").value);
    if (wage.invalid || (wage.cents !== null && wage.cents < 0)) { setError("venueError", "Bitte einen gültigen Stundenlohn eingeben."); return; }
    var dup = venues.some(function (v) { return v.name.toLowerCase() === name.toLowerCase() && v.id !== editingVenueId; });
    if (dup) { setError("venueError", "Arbeitsort mit diesem Namen existiert bereits."); return; }
    setError("venueError", "");
    var existing = editingVenueId ? venueById(editingVenueId) : null;
    var record = {
      id: existing ? existing.id : newId(),
      name: name,
      wage: wage.cents === null ? null : moneyString(wage.cents),
      color: selectedVenueColor,
      updatedAt: new Date().toISOString()
    };
    if (existing) venues = venues.map(function (v) { return v.id === record.id ? record : v; });
    else venues.push(record);
    persistVenueRecord(record);
    resetVenueForm();
    renderTemplatesSettings();
    showSettingsMessage("Arbeitsort „" + name + "“ gespeichert.");
  });
  $("cancelVenueEditBtn").addEventListener("click", resetVenueForm);
  renderVenuesSettings();

  function minutesLabel(minutes) {
    return pad2(Math.floor(minutes / 60)) + ":" + pad2(minutes % 60);
  }
  function renderTemplatesSettings() {
    var list = $("templateList");
    if (!list) return;
    list.innerHTML = shiftTemplates.map(function (tpl) {
      var venue = tpl.venueId ? venueById(tpl.venueId) : null;
      var armed = armedTemplateDeleteId === tpl.id;
      return '<div class="cat-row"><span class="cat-dot" style="background:' +
        escapeHtml(venue ? venue.color : "#8A8D93") + '"></span>' +
        '<span class="cat-row-label">' + escapeHtml(tpl.label) + " · " +
        minutesLabel(tpl.startMinutes) + "–" + minutesLabel(tpl.endMinutes) +
        (venue ? " · " + escapeHtml(venue.name) : "") + "</span>" +
        '<button type="button" class="cat-row-btn" data-tpl-edit="' + escapeHtml(tpl.id) + '">Bearbeiten</button>' +
        '<button type="button" class="cat-row-btn cat-row-btn--danger' + (armed ? " is-armed" : "") +
        '" data-tpl-delete="' + escapeHtml(tpl.id) + '">' + (armed ? "Sicher?" : "Löschen") + "</button></div>";
    }).join("") || '<p class="inline-hint">Noch keine Vorlagen.</p>';
    var currentVenue = $("tplVenue").value;
    $("tplVenue").innerHTML = '<option value="">Kein Arbeitsort</option>' + venues.map(function (venue) {
      return '<option value="' + escapeHtml(venue.id) + '">' + escapeHtml(venue.name) + "</option>";
    }).join("");
    $("tplVenue").value = currentVenue;
    $("saveTemplateBtn").textContent = editingTemplateId ? "Vorlage speichern" : "Vorlage hinzufügen";
    $("cancelTemplateEditBtn").hidden = !editingTemplateId;
  }
  function resetTemplateForm() {
    editingTemplateId = null;
    armedTemplateDeleteId = null;
    $("tplLabel").value = "";
    $("tplVenue").value = "";
    $("tplStart").value = settings.lastStart || "18:00";
    $("tplEnd").value = settings.lastEnd || "02:00";
    $("tplBreak").value = String(settings.defaultBreakMinutes || 0);
    $("tplWage").value = "";
    setError("templateError", "");
    renderTemplatesSettings();
  }
  $("templateList").addEventListener("click", function (event) {
    setError("templateError", "");
    var editBtn = event.target.closest("[data-tpl-edit]");
    var deleteBtn = event.target.closest("[data-tpl-delete]");
    if (editBtn) {
      var tpl = shiftTemplates.filter(function (t) { return t.id === editBtn.getAttribute("data-tpl-edit"); })[0];
      if (!tpl) return;
      editingTemplateId = tpl.id;
      armedTemplateDeleteId = null;
      $("tplLabel").value = tpl.label;
      $("tplVenue").value = tpl.venueId || "";
      $("tplStart").value = minutesLabel(tpl.startMinutes);
      $("tplEnd").value = minutesLabel(tpl.endMinutes);
      $("tplBreak").value = String(tpl.breakMinutes || 0);
      $("tplWage").value = tpl.wage ? comma2String(centsOf(tpl.wage)) : "";
      renderTemplatesSettings();
      return;
    }
    if (!deleteBtn) return;
    var deleteId = deleteBtn.getAttribute("data-tpl-delete");
    if (armedTemplateDeleteId !== deleteId) {
      armedTemplateDeleteId = deleteId;
      renderTemplatesSettings();
      setTimeout(function () { if (armedTemplateDeleteId === deleteId) { armedTemplateDeleteId = null; renderTemplatesSettings(); } }, 3000);
      return;
    }
    shiftTemplates = shiftTemplates.filter(function (t) { return t.id !== deleteId; });
    if (editingTemplateId === deleteId) editingTemplateId = null;
    armedTemplateDeleteId = null;
    persistTemplateDelete(deleteId);
    renderTemplatesSettings();
    showSettingsMessage("Vorlage gelöscht.");
  });
  $("saveTemplateBtn").addEventListener("click", function () {
    var label = $("tplLabel").value.trim().slice(0, 60);
    if (!label) { setError("templateError", "Bitte einen Namen eingeben."); return; }
    var startMinutes, endMinutes;
    try {
      startMinutes = timeToMinutes($("tplStart").value, "Beginn");
      endMinutes = timeToMinutes($("tplEnd").value, "Ende");
    } catch (e) { setError("templateError", e.message || "Ungültige Uhrzeit."); return; }
    if (startMinutes === endMinutes) { setError("templateError", "Ende muss nach dem Beginn liegen."); return; }
    var breakVal = parseInt($("tplBreak").value, 10);
    var gross = endMinutes > startMinutes ? endMinutes - startMinutes : endMinutes + 1440 - startMinutes;
    if (isNaN(breakVal) || breakVal < 0 || breakVal >= gross) { setError("templateError", "Die Pause ist ungültig."); return; }
    var wage = parseMoneyStrict($("tplWage").value);
    if (wage.invalid || (wage.cents !== null && wage.cents < 0)) { setError("templateError", "Bitte einen gültigen Stundenlohn eingeben."); return; }
    setError("templateError", "");
    var existing = editingTemplateId ? shiftTemplates.filter(function (t) { return t.id === editingTemplateId; })[0] : null;
    var record = {
      id: existing ? existing.id : newId(),
      label: label,
      venueId: $("tplVenue").value || null,
      startMinutes: startMinutes,
      endMinutes: endMinutes,
      breakMinutes: breakVal,
      wage: wage.cents === null ? null : moneyString(wage.cents),
      updatedAt: new Date().toISOString()
    };
    if (existing) shiftTemplates = shiftTemplates.map(function (t) { return t.id === record.id ? record : t; });
    else shiftTemplates.push(record);
    persistTemplateRecord(record);
    resetTemplateForm();
    showSettingsMessage("Vorlage „" + label + "“ gespeichert.");
  });
  $("cancelTemplateEditBtn").addEventListener("click", resetTemplateForm);
  renderTemplatesSettings();

  $("saveSettingsBtn").addEventListener("click", function () {
    var wage = parseMoneyStrict($("setWage").value);
    if (wage.invalid) { showSettingsMessage("Bitte einen gültigen Betrag eingeben."); return; }
    if (wage.cents !== null && wage.cents < 0) { showSettingsMessage("Betrag darf nicht negativ sein."); return; }
    settings.defaultHourlyWage = wage.cents === null ? null : moneyString(wage.cents);
    var breakVal = parseInt($("setBreak").value, 10);
    settings.defaultBreakMinutes = isNaN(breakVal) || breakVal < 0 ? 0 : breakVal;
    settings.defaultLocation = $("setLocation").value.trim() || null;
    settings.displayName = $("setDisplayName").value.trim().slice(0, 60) || null;
    saveSettings(settings);
    showSettingsMessage("Einstellungen gespeichert.");
  });

  $("exportCsvBtn").addEventListener("click", function () {
    download("TipsyLedger_Export_" + todayStamp() + ".csv", csvExport(shifts), "text/csv;charset=utf-8");
  });
  $("exportBackupBtn").addEventListener("click", function () {
    download("TipsyLedger_Backup_" + todayStamp() + ".json",
      JSON.stringify(makeBackup(shifts, settings, expenses, expenseCategories), null, 2), "application/json");
  });
  $("importBtn").addEventListener("click", function () { $("importFile").click(); });
  $("importFile").addEventListener("change", function (event) {
    var file = event.target.files && event.target.files[0];
    event.target.value = "";
    if (!file) return;
    file.text().then(function (text) {
      try {
        var backup = parseBackup(text);
        var plan = mergeImport(shifts, backup.shifts);
        plan.replace.forEach(function (record) {
          shifts = shifts.map(function (s) { return s.id === record.id ? record : s; });
        });
        shifts = shifts.concat(plan.insert);
        var expensePlan = mergeImport(expenses, backup.expenses || []);
        expensePlan.replace.forEach(function (record) {
          expenses = expenses.map(function (e) { return e.id === record.id ? record : e; });
        });
        expenses = expenses.concat(expensePlan.insert);
        var importedCats = [];
        (backup.categories || []).forEach(function (cat) {
          var normalized = normalizeCategoryClient(cat);
          if (!normalized) return;
          var at = expenseCategories.findIndex(function (c) { return c.key === normalized.key; });
          if (at === -1) { expenseCategories.push(normalized); importedCats.push(normalized); }
          else if (!expenseCategories[at].updatedAt ||
                   (normalized.updatedAt && normalized.updatedAt >= expenseCategories[at].updatedAt)) {
            expenseCategories[at] = normalized; importedCats.push(normalized);
          }
        });
        importedCats.forEach(persistCategoryRecord);
        saveShifts(shifts);
        saveExpenses(expenses);
        render();
        showSettingsMessage(plan.imported + " Schichten und " + expensePlan.imported + " Ausgaben importiert, " +
          (plan.skipped + expensePlan.skipped) + " übersprungen.");
      } catch (error) {
        showSettingsMessage(error.message || "Import fehlgeschlagen. Nichts wurde geändert.");
      }
    });
  });

  $("deleteAllBtn").addEventListener("click", function () {
    var btn = $("deleteAllBtn");
    if (!deleteAllArmed) {
      deleteAllArmed = true;
      btn.querySelector("span").textContent = "Wirklich alle Daten löschen? Nochmal tippen";
      setTimeout(function () {
        deleteAllArmed = false;
        btn.querySelector("span").textContent = "Alle Daten löschen";
      }, 3000);
      return;
    }
    var removedCats = expenseCategories.filter(function (c) {
      return !defaultExpenseCategories().some(function (d) { return d.key === c.key; });
    });
    var removedLoans = loans.slice();
    shifts = [];
    expenses = [];
    loans = [];
    loanRepayments = [];
    saveListToStorage(LOANS_KEY, loans);
    saveListToStorage(REPAYMENTS_KEY, loanRepayments);
    removedLoans.forEach(function (loan) { persistLoanDelete(loan.id); });
    expenseCategories = defaultExpenseCategories();
    expenseCategories.forEach(persistCategoryRecord);
    removedCats.forEach(function (c) { persistCategoryDelete(c.id); });
    resetCategoryForm();
    settings = { defaultHourlyWage: null, defaultBreakMinutes: 0, defaultLocation: null, lastStart: "18:00", lastEnd: "02:00", displayName: null, onboardedAt: new Date().toISOString(), tipGoalCents: null, goalKind: "tip" };
    saveShifts(shifts);
    saveExpenses(expenses);
    saveSettings(settings);
    $("setWage").value = ""; $("setBreak").value = "0"; $("setLocation").value = "";
    deleteAllArmed = false;
    btn.querySelector("span").textContent = "Alle Daten löschen";
    render();
    showSettingsMessage("Alle Daten wurden gelöscht.");
  });

  /* ----- Installierbarkeit ----- */
  var standalone = window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
  var isIos = /iphone|ipad|ipod/i.test(window.navigator.userAgent);
  if (!standalone && isIos) {
    $("installSection").hidden = false;
    $("installBtn").hidden = true;
    $("iosInstallHint").hidden = false;
  }
  window.addEventListener("beforeinstallprompt", function (event) {
    event.preventDefault();
    deferredInstallPrompt = event;
    $("installSection").hidden = false;
    $("iosInstallHint").hidden = true;
    $("installBtn").hidden = false;
  });
  $("installBtn").addEventListener("click", function () {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    deferredInstallPrompt.userChoice.then(function () {
      deferredInstallPrompt = null;
      $("installSection").hidden = true;
    });
  });
  window.addEventListener("appinstalled", function () {
    $("installSection").hidden = true;
  });

  if ("serviceWorker" in navigator && /^https?:$/.test(window.location.protocol)) {
    navigator.serviceWorker.register("sw.js").catch(function () { /* offline optional */ });
  }

  async function bootstrapRemote() {
    try {
      var health = await remoteRequest("GET", "api/health");
      if (!health || !health.ok) return;
    } catch (e) { return; /* GitHub-Pages/offline: LocalStorage-Fallback */ }

    try {
      var state = await remoteRequest("GET", "api/state");
      shifts = Array.isArray(state.shifts) ? state.shifts : [];
      remoteShiftsSnapshot = cloneValue(shifts);
      expenses = Array.isArray(state.expenses) ? state.expenses : [];
      remoteExpensesSnapshot = cloneValue(expenses);
      if (Array.isArray(state.expenseCategories) && state.expenseCategories.length) {
        var serverCats = state.expenseCategories.map(normalizeCategoryClient).filter(Boolean);
        if (serverCats.length) {
          expenseCategories = serverCats;
          saveExpenseCategoriesLocal(expenseCategories);
        }
      }
      activeShift = state.activeShift || null;
      saveActiveShiftLocal(activeShift);
      if (Array.isArray(state.loans)) { loans = state.loans; saveListToStorage(LOANS_KEY, loans); }
      if (Array.isArray(state.loanRepayments)) { loanRepayments = state.loanRepayments; saveListToStorage(REPAYMENTS_KEY, loanRepayments); }
      if (Array.isArray(state.venues)) { venues = state.venues; saveVenuesLocal(venues); }
      if (Array.isArray(state.shiftTemplates)) { shiftTemplates = state.shiftTemplates; saveShiftTemplatesLocal(shiftTemplates); }
      settings = Object.assign(cloneValue(REMOTE_SETTINGS_DEFAULTS), state.settings || {});
      remoteMode = true;
      renderSettingsForm();
      render();
      maybeShowOnboarding();
    } catch (error) {
      remoteReport(error);
      return; /* lokale V1-Daten bleiben unangetastet */
    }

    setInterval(function refreshRemoteShifts() {
      if (!remoteMode || remoteSyncPending) return;
      var sheet = $("editorSheet");
      if (sheet && !sheet.hidden) return;
      var expenseSheet = $("expenseSheet");
      if (expenseSheet && !expenseSheet.hidden) return;
      var quickFlowEl = $("quickFlow");
      if (quickFlowEl && !quickFlowEl.hidden) return;
      var onboardingEl = $("onboardingOverlay");
      if (onboardingEl && !onboardingEl.hidden) return;
      var loanFlowEl = $("loanFlow");
      if (loanFlowEl && !loanFlowEl.hidden) return;
      var loanSheetEl = $("loanSheet");
      if (loanSheetEl && !loanSheetEl.hidden) return;
      if (goalEditing) return; /* Poll wuerde das Ziel-Eingabefeld zuruecksetzen */
      Promise.all([remoteRequest("GET", "api/shifts"), remoteRequest("GET", "api/expenses"), remoteRequest("GET", "api/active-shift"), remoteRequest("GET", "api/loans")])
        .then(function (results) {
          if (remoteSyncPending) return;
          shifts = results[0];
          remoteShiftsSnapshot = cloneValue(shifts);
          expenses = results[1];
          remoteExpensesSnapshot = cloneValue(expenses);
          if (Date.now() - lastClockChangeAt > 3000) {
            activeShift = results[2] || null;
            saveActiveShiftLocal(activeShift);
          }
          if (results[3] && Array.isArray(results[3].loans)) {
            loans = results[3].loans;
            loanRepayments = Array.isArray(results[3].repayments) ? results[3].repayments : [];
            saveListToStorage(LOANS_KEY, loans);
            saveListToStorage(REPAYMENTS_KEY, loanRepayments);
          }
          render();
        }).catch(function () { /* Verbindung später erneut versuchen; lokale Ansicht bleibt */ });
    }, 5000);
  }

  remoteRender = render;
  render();
  maybeShowOnboarding();
  if (window.location.protocol === "http:" || window.location.protocol === "https:") bootstrapRemote();
}
