/* Schichtbuch Web – nur die Basics, installierbar (PWA), komplett offline.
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

function fmtEUR(cents) {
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
  var tipCents = centsOf(shift.tipCash) + centsOf(shift.tipCard || "0.00");
  return {
    grossMinutes: gross,
    netMinutes: netMinutes,
    baseCents: baseCents,
    tipCents: tipCents,
    totalCents: baseCents + tipCents,
    effectiveHourlyCents: netMinutes > 0 ? Math.round((baseCents + tipCents) * 60 / netMinutes) : null,
    isNextDay: dateInputValue(start) !== dateInputValue(end)
  };
}

/* Monatssumme nach Beginn der Schicht (Spec A6). monthIndex: 0–11 */
function aggregateMonth(shifts, year, monthIndex) {
  var result = { count: 0, totalCents: 0, tipCents: 0, baseCents: 0, netMinutes: 0 };
  shifts.forEach(function (shift) {
    var start = new Date(shift.start);
    if (start.getFullYear() !== year || start.getMonth() !== monthIndex) return;
    var calc = calcShift(shift);
    result.count += 1;
    result.totalCents += calc.totalCents;
    result.tipCents += calc.tipCents;
    result.baseCents += calc.baseCents;
    result.netMinutes += calc.netMinutes;
  });
  return result;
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
  return null;
}

/* CSV wie in der nativen Spec (§5.1): Semikolon, Komma, BOM, RFC-4180. */
function csvEscape(field) {
  var s = String(field);
  if (/[";\n\r]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
  return s;
}
function csvExport(shifts) {
  var header = "Datum;Beginn;Ende;Ende am Folgetag;Pause (Min.);Stunden netto;Stundenlohn;Grundlohn;Trinkgeld bar;Trinkgeld Karte;Trinkgeld gesamt;Gesamtverdienst;Eff. Stundenlohn;Ort;Notiz";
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
      shift.note || ""
    ];
    lines.push(fields.map(csvEscape).join(";"));
  });
  return "\uFEFF" + lines.join("\n") + "\n";
}

function makeBackup(shifts, settings) {
  var sorted = shifts.slice().sort(function (a, b) { return new Date(a.start) - new Date(b.start); });
  return {
    formatVersion: 1,
    app: "Schichtbuch",
    exportedAt: new Date().toISOString(),
    settings: {
      defaultHourlyWage: settings.defaultHourlyWage || null,
      defaultBreakMinutes: settings.defaultBreakMinutes || 0,
      defaultLocation: settings.defaultLocation || null,
      lastStartMinutes: timeToMinutes(settings.lastStart),
      lastEndMinutes: timeToMinutes(settings.lastEnd)
    },
    shifts: sorted
  };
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
var SETTINGS_KEY = "schichtbuch.settings.v1";
var VIEW_TITLES = { uebersicht: "Übersicht", schichten: "Schichten", einstellungen: "Einstellungen" };

function loadShifts() {
  try {
    var raw = localStorage.getItem(SHIFTS_KEY);
    var data = raw ? JSON.parse(raw) : [];
    return Array.isArray(data) ? data : [];
  } catch (e) { return []; }
}
function saveShifts(shifts) { localStorage.setItem(SHIFTS_KEY, JSON.stringify(shifts)); }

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
      lastEnd: data.lastEnd || "02:00"
    };
  } catch (e) { return defaults; }
}
function saveSettings(settings) { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); }

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    parseMoneyStrict: parseMoneyStrict, moneyString: moneyString, comma2String: comma2String,
    fmtEUR: fmtEUR, fmtHours: fmtHours, calcShift: calcShift, aggregateMonth: aggregateMonth,
    grossMinutesBetween: grossMinutesBetween, csvExport: csvExport, makeBackup: makeBackup,
    parseBackup: parseBackup, mergeImport: mergeImport, validateRecord: validateRecord,
    localDateTime: localDateTime, lastSixMonths: lastSixMonths
  };
}

if (typeof document !== "undefined") {
  document.addEventListener("DOMContentLoaded", init);
}

function init() {
  var shifts = loadShifts();
  var settings = loadSettings();
  var editingId = null;
  var deleteArmed = false;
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
  function shiftRowHtml(shift) {
    var calc = calcShift(shift);
    var start = new Date(shift.start);
    var end = new Date(shift.end);
    var timeText = fmtTimeDE(start) + "–" + fmtTimeDE(end) + (calc.isNextDay ? " +1" : "");
    var sub = timeText + " · " + fmtHours(calc.netMinutes) +
      (shift.location ? " · " + escapeHtml(shift.location) : "");
    var label = "Schicht " + fmtDateDE(start) + ", " + timeText + ", " + fmtHours(calc.netMinutes) +
      ", Gesamtverdienst " + fmtEUR(calc.totalCents);
    return '<li><button type="button" class="shift-row" data-edit-id="' + escapeHtml(shift.id) +
      '" aria-label="' + escapeHtml(label) + '">' +
      '<span class="shift-row-main"><span class="shift-row-date">' + escapeHtml(fmtDateShortDE(start)) + "</span><br>" +
      '<span class="shift-row-sub">' + escapeHtml(sub) + '</span></span>' +
      '<span class="shift-row-side"><span class="shift-row-total">' + fmtEUR(calc.totalCents) + "</span><br>" +
      '<span class="shift-row-tip">' + fmtEUR(calc.tipCents) + " TG</span></span></button></li>";
  }

  function render() {
    var now = new Date();
    var month = aggregateMonth(shifts, now.getFullYear(), now.getMonth());
    $("monthCaption").textContent = monthLabel(monthKeyOf(now));
    $("kpiTotal").textContent = fmtEUR(month.totalCents);
    $("kpiTip").textContent = fmtEUR(month.tipCents);
    $("kpiHours").textContent = fmtHours(month.netMinutes);
    $("kpiCount").textContent = String(month.count);

    var months = lastSixMonths(now);
    var totals = months.map(function (m) { return aggregateMonth(shifts, m.year, m.month).totalCents; });
    var max = Math.max.apply(null, totals.concat([1]));
    $("monthBars").innerHTML = months.map(function (m, i) {
      var pct = Math.max(3, Math.round(totals[i] / max * 100));
      return '<div class="bar-col"><div class="bar' + (m.isCurrent ? " bar--current" : "") +
        '" style="height:' + pct + '%"></div><span class="bar-label">' +
        escapeHtml(monthShortLabel(m.year, m.month)) + "</span></div>";
    }).join("");
    $("barsEmpty").hidden = shifts.length > 0;
    $("monthBars").setAttribute("aria-label",
      "Gesamtverdienst letzte 6 Monate: " + months.map(function (m, i) {
        return monthShortLabel(m.year, m.month) + " " + fmtEUR(totals[i]);
      }).join(", "));
    $("barsEmpty").style.display = shifts.length > 0 ? "none" : "";

    var recent = sortedDesc().slice(0, 3);
    $("recentList").innerHTML = recent.map(shiftRowHtml).join("");
    $("recentEmpty").hidden = recent.length > 0;

    var ordered = sortedDesc();
    var byMonth = {};
    ordered.forEach(function (s) {
      var key = monthKeyOf(new Date(s.start));
      (byMonth[key] = byMonth[key] || []).push(s);
    });
    $("shiftsByMonth").innerHTML = Object.keys(byMonth).sort().reverse().map(function (key) {
      return '<h2 class="month-heading">' + escapeHtml(monthLabel(key)) + '</h2>' +
        '<div class="card"><ul class="row-list">' +
        byMonth[key].map(shiftRowHtml).join("") + "</ul></div>";
    }).join("");
    $("shiftsEmpty").hidden = shifts.length > 0;
  }

  function switchView(name) {
    document.querySelectorAll(".view").forEach(function (el) {
      el.classList.toggle("is-active", el.getAttribute("data-view") === name);
    });
    document.querySelectorAll(".tab").forEach(function (el) {
      var active = el.getAttribute("data-tab") === name;
      el.classList.toggle("is-active", active);
      el.setAttribute("aria-selected", active ? "true" : "false");
    });
    $("viewTitle").textContent = VIEW_TITLES[name];
    window.scrollTo(0, 0);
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
    var tip = parseMoneyStrict($("fTip").value);
    var wage = parseMoneyStrict($("fWage").value);
    if (isNaN(breakVal) || breakVal < 0 || tip.invalid || wage.invalid) {
      $("previewLine").textContent = "–"; return;
    }
    var wageCents = wage.cents !== null ? wage.cents : centsOf(settings.defaultHourlyWage || "0.00");
    var shift = {
      start: times.start.toISOString(), end: times.end.toISOString(),
      breakMinutes: breakVal,
      hourlyWage: moneyString(wageCents), tipCash: moneyString(tip.cents || 0), tipCard: "0.00"
    };
    var calc = calcShift(shift);
    if (breakVal >= calc.grossMinutes) { $("previewLine").textContent = "–"; return; }
    $("previewLine").textContent = fmtHours(calc.netMinutes) + " · Grundlohn " +
      fmtEUR(calc.baseCents) + " · Gesamt " + fmtEUR(calc.totalCents);
  }

  function openEditor(shift) {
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
      var tipTotal = centsOf(shift.tipCash) + centsOf(shift.tipCard || "0.00");
      $("fTip").value = tipTotal === 0 ? "" : comma2String(tipTotal);
      $("fWage").value = (shift.hourlyWage === null || shift.hourlyWage === undefined)
        ? "" : comma2String(centsOf(shift.hourlyWage));
      $("fLocation").value = shift.location || "";
      $("fNote").value = shift.note || "";
    } else {
      $("fDate").value = dateInputValue(new Date());
      $("fStart").value = settings.lastStart || "18:00";
      $("fEnd").value = settings.lastEnd || "02:00";
      $("fBreak").value = String(settings.defaultBreakMinutes || 0);
      $("fTip").value = "";
      $("fWage").value = "";
      $("fLocation").value = settings.defaultLocation || "";
      $("fNote").value = "";
    }

    var backdrop = $("sheetBackdrop");
    var sheet = $("editorSheet");
    backdrop.hidden = false;
    sheet.hidden = false;
    document.body.style.overflow = "hidden";
    requestAnimationFrame(function () {
      backdrop.classList.add("is-open");
      sheet.classList.add("is-open");
    });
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

    var tip = parseMoneyStrict($("fTip").value);
    if (tip.invalid) { setError("amountError", "Bitte einen gültigen Betrag eingeben."); return; }
    if (tip.cents !== null && tip.cents < 0) { setError("amountError", "Betrag darf nicht negativ sein."); return; }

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
      tipCash: moneyString(tip.cents || 0),
      tipCard: "0.00",
      location: $("fLocation").value.trim() || null,
      note: $("fNote").value.trim() || null,
      createdAt: existing ? existing.createdAt : nowIso,
      updatedAt: nowIso
    };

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
    var button = event.target.closest("[data-edit-id]");
    if (!button) return;
    var shift = shifts.filter(function (s) { return s.id === button.getAttribute("data-edit-id"); })[0];
    if (shift) openEditor(shift);
  });

  $("addBtn").addEventListener("click", function () { openEditor(null); });
  $("emptyAddBtn").addEventListener("click", function () { openEditor(null); });
  $("cancelBtn").addEventListener("click", closeEditor);
  $("sheetBackdrop").addEventListener("click", closeEditor);
  $("doneBtn").addEventListener("click", saveEditor);
  $("editorForm").addEventListener("submit", function (event) { event.preventDefault(); saveEditor(); });
  ["fDate", "fStart", "fEnd", "fBreak", "fTip", "fWage"].forEach(function (id) {
    $(id).addEventListener("input", updatePreview);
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
    shifts = shifts.filter(function (s) { return s.id !== editingId; });
    saveShifts(shifts);
    closeEditor();
    render();
  });

  /* Einstellungen */
  $("setWage").value = settings.defaultHourlyWage ? comma2String(centsOf(settings.defaultHourlyWage)) : "";
  $("setBreak").value = String(settings.defaultBreakMinutes || 0);
  $("setLocation").value = settings.defaultLocation || "";

  $("saveSettingsBtn").addEventListener("click", function () {
    var wage = parseMoneyStrict($("setWage").value);
    if (wage.invalid) { showSettingsMessage("Bitte einen gültigen Betrag eingeben."); return; }
    if (wage.cents !== null && wage.cents < 0) { showSettingsMessage("Betrag darf nicht negativ sein."); return; }
    settings.defaultHourlyWage = wage.cents === null ? null : moneyString(wage.cents);
    var breakVal = parseInt($("setBreak").value, 10);
    settings.defaultBreakMinutes = isNaN(breakVal) || breakVal < 0 ? 0 : breakVal;
    settings.defaultLocation = $("setLocation").value.trim() || null;
    saveSettings(settings);
    showSettingsMessage("Einstellungen gespeichert.");
  });

  $("exportCsvBtn").addEventListener("click", function () {
    download("Schichtbuch_Export_" + todayStamp() + ".csv", csvExport(shifts), "text/csv;charset=utf-8");
  });
  $("exportBackupBtn").addEventListener("click", function () {
    download("Schichtbuch_Backup_" + todayStamp() + ".json",
      JSON.stringify(makeBackup(shifts, settings), null, 2), "application/json");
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
        saveShifts(shifts);
        render();
        showSettingsMessage(plan.imported + " Schichten importiert, " + plan.skipped + " übersprungen.");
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
    shifts = [];
    settings = { defaultHourlyWage: null, defaultBreakMinutes: 0, defaultLocation: null, lastStart: "18:00", lastEnd: "02:00" };
    saveShifts(shifts);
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

  render();
}
