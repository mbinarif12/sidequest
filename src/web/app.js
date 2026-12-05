// ---- SideQuest web page: Home, Lessons, Payslips, Payment claim, Profile ----
const S = { students: [], lessons: [], statements: [], payslips: [], todos: [], overrides: [], eventtags: [] };
const COLS = Object.keys(S);
let STATUS = {}, searchPoll = null, searchWasRunning = false;
// While the background payslip search runs, check every 20 s and say when it's done
function watchSearch() {
  const running = /^running/.test(STATUS.oldSearch || "");
  if (running && !searchPoll) searchPoll = setInterval(async () => { try { applyAll(await gs("api_getAll")); } catch (e) {} }, 20000);
  if (!running && searchPoll) { clearInterval(searchPoll); searchPoll = null; }
  if (searchWasRunning && !running) {
    if (/^error/.test(STATUS.oldSearch)) toast("The payslip search stopped: " + STATUS.oldSearch.split("|").slice(2).join("|"), 10000);
    else { let r = {}; try { r = JSON.parse(STATUS.oldSearchResult || "{}"); } catch (e) {} toast(r.found ? `Payslip search done. Found ${r.found} payslip PDF${r.found > 1 ? "s" : ""}.${r.months && r.months.length ? " Added: " + r.months.join(", ") + "." : ""}${r.already && r.already.length ? " Already had: " + [...new Set(r.already)].join(", ") + "." : ""}` : "Payslip search done: no payslip PDFs found in this Gmail account.", 12000); }
  }
  searchWasRunning = running;
}
let CAL = { planned: [], unmatched: [], unknown: [], orphans: [], error: "", created: 0 }, TODAY = "", lastRun = "", loaded = false, loadErr = "", PROFILE = {}, RATES = [], NOW = null;
let view = "home", weekStart = "", sel = null, selPeriod = null;
const KINDS = { class: "Taught", noshow: "No-show", cancelled: "Cancelled", demo: "Demo / trial", meeting: "Meeting", reports: "Student reports", prep: "Lesson prep", other: "Other work" };
const OTHER_KINDS = ["meeting", "reports", "prep", "demo", "other"];

const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const eur = n => "€" + (+n || 0).toLocaleString("en-IE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const hrs = n => `${+(+n || 0).toFixed(2)} h`;
const fmtD = (s, o = { day: "numeric", month: "short" }) => s ? L.parseISO(s).toLocaleDateString("en-IE", { timeZone: "UTC", ...o }) : "";
const dow = s => fmtD(s, { weekday: "short" }).toUpperCase();
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const stu = id => S.students.find(s => s.id === id);
const nameOf = l => l.studentId ? (stu(l.studentId)?.name || "Unknown") : (l.label || KINDS[l.kind] || "Other work");
const subjOf = l => l.studentId ? (stu(l.studentId)?.subject || "").replace(/\s*\(H\)/, "") : KINDS[l.kind];
const strip = o => { const { id, ...r } = o; return r; };
const sum = (a, f) => L.round2(a.reduce((x, y) => x + f(y), 0));
const paidLessons = ls => ls.filter(l => l.kind !== "cancelled");

// ---- Store: the Google Sheet through google.script.run ----
const gs = (fn, ...a) => new Promise((res, rej) => google.script.run.withSuccessHandler(res).withFailureHandler(rej)[fn](...a));
function applyAll(d) {
  COLS.forEach(c => S[c] = d[c] || []); CAL = { orphans: [], unknown: [], ...(d.calendar || CAL) }; TODAY = d.today || TODAY; lastRun = d.lastRun || ""; PROFILE = d.profile || PROFILE; RATES = d.rates || RATES; STATUS = d.status || STATUS; watchSearch(); NOW = d.now ? new Date(d.now) : new Date();
  if (!weekStart) weekStart = L.mondayOf(TODAY);
  loaded = true; loadErr = ""; render();
  if (CAL.created) toast(`${CAL.created} class${CAL.created > 1 ? "es" : ""} logged from your calendar.`);
}
let slowTimer = null;
async function load() {
  clearTimeout(slowTimer);
  slowTimer = setTimeout(() => { if (!loaded && !loadErr) { const m = $("#main"); if (m) m.insertAdjacentHTML("afterbegin", `<div class="note warn" id="slow">${ICON.alert}<span>Your data is taking unusually long to load (over 40 seconds). SideQuest may be busy with an email check or payslip search; it will appear as soon as that finishes. <button class="link" data-act="reload">Try again</button></span></div>`); } }, 40000);
  try { applyAll(await gs("api_getAll")); } catch (e) { loadErr = e.message || String(e); render(); }
  clearTimeout(slowTimer);
}
async function save(col, id, data) {
  const a = S[col], i = a.findIndex(x => x.id === id), doc = { ...data, id };
  i >= 0 ? a.splice(i, 1, doc) : a.push(doc); render();
  try { await gs("api_save", col, id, data); } catch (e) { toast("Couldn't save: " + (e.message || e)); load(); }
}
async function remove(col, id) {
  S[col] = S[col].filter(x => x.id !== id); render();
  try { await gs("api_remove", col, id); } catch (e) { toast("Couldn't delete: " + (e.message || e)); load(); }
}

// ---- Text boxes grow as you type ----
function grow(t) { t.style.height = "auto"; t.style.height = (t.scrollHeight + 2) + "px"; }
function growAll(root) { (root || document).querySelectorAll("textarea").forEach(grow); }
document.addEventListener("input", e => { if (e.target.tagName === "TEXTAREA") grow(e.target); });
// ---- Theme: light unless you pick dark (or "match my computer") in Profile ----
function applyTheme() {
  const t = PROFILE.theme || "light";
  const dark = t === "dark" || (t === "system" && window.matchMedia && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
}

// ---- Rates and time ----
function rateFor(kind, date, sid) {
  const s = stu(sid); if (s && s.ownRate) return +s.ownRate;
  const r = RATES.filter(x => x.from <= date).sort((a, b) => a.from.localeCompare(b.from)).pop() || { class: 35, trial: 35, other: 20 };
  return kind === "demo" ? r.trial : ["meeting", "reports", "prep", "other"].includes(kind) ? r.other : r.class;
}
const nowMs = () => Date.now(); // the viewer's clock
const startMs = p => p.start ? Date.parse(p.start) : Date.parse(p.date + "T" + (p.time || "00:00") + ":00");
const hasStarted = p => startMs(p) <= nowMs();
const booked = sid => CAL.error ? 0 : CAL.planned.filter(p => p.studentId === sid && !p.lessonId && !p.kind).length;

// ---- Derived data ----
function lessonsDone(s) {
  const ls = S.lessons.filter(l => l.studentId === s.id && l.kind === "class").sort((a, b) => a.date.localeCompare(b.date));
  let i = ls.length - 1; while (i >= 0 && !(+ls[i].number > 0)) i--;
  return i >= 0 ? +ls[i].number + (ls.length - 1 - i) : (+s.priorCount || 0) + ls.length;
}
function nextNumber(sid) { const s = stu(sid); if (!s) return null; const d = lessonsDone(s); return s.pkgSize && d >= s.pkgSize ? 1 : d + 1; }
const inRange = (a, b) => S.lessons.filter(l => l.date >= a && l.date <= b);
// Manual overrides: a flag you handled by hand, with your reason (and, for an email line, the amount it should count as)
const ovrOf = key => (S.overrides || []).find(o => o.key === key);
const stmtTotal = st => sum(st.lines || [], l => { const o = ovrOf(`${st.id}#L:${L.lineKey(l)}`); return o && o.amount != null && o.amount !== "" ? +o.amount : l.subtotal; });

function periods() {
  if (!TODAY) return [];
  const first = S.lessons.map(l => l.date).sort()[0] || TODAY;
  return L.buildPeriods(first, TODAY, S.payslips).map(p => {
    const ls = paidLessons(inRange(p.start, p.end));
    const stmts = S.statements.filter(s => s.week && s.week.start >= p.start && s.week.start <= p.end);
    const status = p.slip && p.slip.receivedDate ? "paid" : p.slip ? "slip" : p.end < TODAY ? "due" : "open";
    return { ...p, lessons: ls, logged: sum(ls, L.amountOf), hours: sum(ls, l => +l.hours || 0), stmts, confirmed: sum(stmts, stmtTotal), status };
  });
}
// Each group: flags still open (list) and the ones you handled by hand (handled), each with its override
function issues() {
  const out = [];
  const split = (g, items, legacy) => {
    items.forEach(i => { i.okey = `${g.key}#${i.key}`; i.ovr = ovrOf(i.okey) || (legacy ? { legacy: true, reason: legacy } : null); });
    g.list = items.filter(i => !i.ovr); g.handled = items.filter(i => i.ovr);
    if (g.list.length || g.handled.length) out.push(g);
  };
  S.statements.filter(s => s.week).sort((a, b) => b.week.start.localeCompare(a.week.start)).forEach(st => {
    const items = L.moneyIssues({ week: st.week, lines: st.lines || [], totalHours: st.totalHours, totalAmount: st.totalAmount }, S.students, S.lessons);
    split({ key: st.id, stmt: st, title: `Week of ${fmtD(st.week.start)} – ${fmtD(st.week.end)}` }, items, st.resolved ? "Marked as sorted (before reasons could be added)" : "");
  });
  periods().forEach(p => {
    if (p.slip && p.slip.gross != null && p.lessons.length && L.cents(p.slip.gross) !== L.cents(p.logged))
      split({ key: "slip-" + p.slip.id, slipId: p.slip.id, title: `${p.name} payslip` }, [p.slip.gross < p.logged
        ? { sev: "bad", text: `Payslip says ${eur(p.slip.gross)}, your lessons add up to ${eur(p.logged)}: ${eur(p.logged - p.slip.gross)} short` }
        : { sev: "warn", text: `Payslip says ${eur(p.slip.gross)}, ${eur(p.slip.gross - p.logged)} more than your lessons (${eur(p.logged)}). Usually a class or meeting that isn't in your log yet.` }].map(i => ({ ...i, key: "gross" })), p.slip.mismatchOk ? "Marked as fine (before reasons could be added)" : "");
  });
  // Lesson counts: admin's "Lesson(20)-9" against yours (doesn't change pay, so it's listed last and never counted as a problem)
  const counts = L.countIssues(S.statements, S.students, S.lessons);
  if (counts.length) split({ key: "counts", counts: true, title: "Lesson counts" }, counts, "");
  return out;
}
// Being paid less is a problem (red); being paid more is only worth a check (amber)
const issueCount = (list, sev) => list.reduce((a, g) => a + g.list.filter(i => (i.sev || "bad") === sev).length, 0);
function calSlotsForWeek(ws) {
  // Planned lessons for the week: calendar events, or each student's weekly slot if the calendar isn't readable.
  const we = L.addDays(ws, 6), items = [];
  if (!CAL.error) {
    CAL.planned.filter(p => p.date >= ws && p.date <= we && !p.lessonId).forEach(p => items.push({ planned: true, ...p }));
  } else {
    S.students.filter(s => s.active && s.weekday != null && s.weekday !== "").forEach(s => {
      const d = L.addDays(ws, (s.weekday + 6) % 7);
      if (d < TODAY || S.lessons.some(l => l.studentId === s.id && l.date === d)) return;
      items.push({ planned: true, eventId: "slot-" + s.id + d, studentId: s.id, date: d, time: s.time || "", hours: s.hours });
    });
  }
  return items;
}
function upcoming(n) {
  const ws = L.mondayOf(TODAY);
  return [...calSlotsForWeek(ws), ...calSlotsForWeek(L.addDays(ws, 7))].filter(p => p.date >= TODAY)
    .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time)).slice(0, n);
}
// ---- Packages: when does each student's current package end? ----
function packageInfo(s) {
  if (!s.pkgSize) return null;
  const ls = S.lessons.filter(l => l.studentId === s.id && l.kind === "class").sort((a, b) => a.date.localeCompare(b.date));
  let i = ls.length - 1; while (i >= 0 && +ls[i].number !== 1) i--;
  const startedOn = i >= 0 ? ls[i].date : (ls[0] ? ls[0].date : "start");
  const left = s.pkgSize - lessonsDone(s);
  const upcomingCls = CAL.error ? [] : CAL.planned.filter(p => p.studentId === s.id && !p.lessonId && !p.kind).sort((a, b) => a.start.localeCompare(b.start));
  const last = left > 0 ? upcomingCls[left - 1] : null; // the booked class that will be the package's last
  return { left, startedOn, lastDate: last ? last.date : "", key: `${s.id}-${startedOn}` };
}
// Package used up and no more classes booked: they show under Finished on their own (they come back if you book more)
const pkgFinished = s => { if (!s.active || !s.pkgSize || CAL.error) return false; const p = packageInfo(s); return !!p && p.left <= 0 && !booked(s.id); };
const isCurrent = s => s.active && !pkgFinished(s);
function packageAlerts() {
  return S.students.filter(s => s.active && s.pkgSize).map(s => ({ s, p: packageInfo(s) }))
    .filter(x => x.p && x.p.left >= 0 && (x.p.lastDate ? x.p.lastDate <= L.addDays(TODAY, 7) : x.p.left <= 1));
}
// Package ending soon → two real, tickable to-dos (created once per package)
let pkgSyncing = false; const pkgMade = new Set(); // never create the same reminder twice, even before the Sheet answers
async function ensurePackageTodos() {
  if (pkgSyncing || !loaded) return; pkgSyncing = true;
  for (const { s, p } of packageAlerts()) {
    const when = p.lastDate ? `last class ${fmtD(p.lastDate, { weekday: "short", day: "numeric", month: "short" })}` : p.left ? "1 lesson left" : "package finished";
    for (const [k, text] of [["exam", `Prepare an exam for ${s.name} (${s.subject.replace(/\s*\(H\)/, "")})`], ["report", `Write ${s.name}'s student report`]]) {
      const key = `${k}-${p.key}`;
      if (pkgMade.has(key) || S.todos.some(t => t.key === key)) continue;
      pkgMade.add(key); await save("todos", "auto-" + uid(), { text: `${text} · ${when}`, done: false, createdAt: new Date().toISOString(), key });
    }
  }
  pkgSyncing = false;
}
// Ticked to-dos stay in the Sheet; this lists them, newest first (each one once)
let showAllDone = false, doneOpen = false;
document.addEventListener("toggle", e => { if (e.target.classList && e.target.classList.contains("donelist")) doneOpen = e.target.open; }, true);
function doneTodos() {
  const out = [], seen = new Set();
  S.todos.filter(t => t.done).forEach(t => {
    const k = t.key || t.text.trim().toLowerCase(); if (seen.has(k) || S.todos.some(y => !y.done && (y.key || y.text.trim().toLowerCase()) === k)) return; seen.add(k);
    out.push({ tid: t.id, title: t.text, at: t.doneAt || "", sub: t.key ? "Package ending" : "Your to-do" });
  });
  S.lessons.filter(l => l.followups && l.followupsDone)
    .forEach(l => out.push({ lid: l.id, title: l.followups.split("\n")[0], at: l.followupsDoneAt || "", sub: `${nameOf(l)} · ${fmtD(l.date)}` }));
  return out.sort((a, b) => String(b.at).localeCompare(String(a.at)));
}
function doneSection() {
  const all = doneTodos(); if (!all.length) return "";
  const cut = L.addDays(TODAY, -30), recent = all.filter(t => t.at && t.at.slice(0, 10) >= cut), list = showAllDone ? all : recent;
  const row = t => `<div class="li done"><input type="checkbox" checked aria-label="Not done yet" title="Untick to put it back on your list" data-act="undo" data-tid="${esc(t.tid || "")}" data-lid="${esc(t.lid || "")}"><div class="grow"><s>${esc(t.title)}</s><br><span class="muted small">${esc(t.sub)}${t.at ? " · done " + fmtD(t.at.slice(0, 10), { day: "numeric", month: "short" }) : ""}</span></div></div>`;
  return `<details class="pay donelist"${doneOpen ? " open" : ""}><summary>Done <b>${recent.length}</b> in the last 30 days</summary>
    ${list.length ? list.map(row).join("") : `<p class="muted small">Nothing ticked off in the last 30 days.</p>`}
    ${!showAllDone && all.length > recent.length ? `<button class="link" data-act="showalldone">Show all ${all.length} done</button>` : ""}</details>`;
}
function todos() {
  const out = [];
  // Events that look like classes but aren't linked to a student yet (e.g. a new student's first class)
  const seenU = new Set();
  (CAL.unknown || []).forEach(u => { if (seenU.has(u.title)) return; seenU.add(u.title);
    out.push({ id: "unk-" + u.series, act: "tagev", series: u.series, etitle: u.title, warn: true, title: `"${u.title}" isn't linked to a student`, sub: `${fmtD(u.date)} ${u.time} · Click to tell SideQuest what it is` }); });
  CAL.orphans.forEach(id => { const l = S.lessons.find(x => x.id === id); if (l) out.push({ id: "or-" + id, act: "open", lid: id, title: `${nameOf(l)}'s ${fmtD(l.date)} class is no longer in your calendar`, sub: "Was it cancelled or moved?", warn: true }); });
  const seenTodo = new Set();
  S.todos.filter(t => !t.done).sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt))).forEach(t => {
    const k = t.key || t.text.trim().toLowerCase(); if (seenTodo.has(k)) return; seenTodo.add(k); // each to-do shows once
    out.push({ id: "my-" + t.id, act: "mine", tid: t.id, title: t.text, sub: t.key ? "Package ending" : "Your to-do" });
  });
  S.lessons.filter(l => l.followups && !l.followupsDone).sort((a, b) => b.date.localeCompare(a.date))
    .forEach(l => out.push({ id: "fu-" + l.id, act: "fudone", lid: l.id, title: l.followups.split("\n")[0], sub: `${nameOf(l)} · ${fmtD(l.date)}` }));
  S.lessons.filter(l => l.kind === "class" && l.date <= TODAY && l.date >= L.addDays(TODAY, -21) && !l.topic && !l.notes)
    .forEach(l => out.push({ id: "nt-" + l.id, act: "open", lid: l.id, title: `Write notes for ${nameOf(l)}'s lesson`, sub: `${fmtD(l.date, { weekday: "short", day: "numeric", month: "short" })}${l.number ? " · lesson " + l.number : ""}` }));
  S.payslips.filter(p => p.needsCheck && p.pdfUrl && p.periodEnd).forEach(p => out.push({ id: "ps-" + p.id, act: "slip", pid: p.id, title: `Type in the ${L.periodName(p.periodStart, p.periodEnd)} payslip's amounts`, sub: "Payslips page · its PDF couldn't be read" }));
  return out;
}

// ---- Render ----
function render() {
  document.querySelectorAll("nav button").forEach(b => b.setAttribute("aria-current", b.dataset.v === view ? "page" : "false"));
  const av = $("#me"); if (av) { av.innerHTML = avatar(); av.title = PROFILE.teacherName || "Profile"; }
  $("#sync").innerHTML = CAL.error ? `<span class="warn-t">Calendar not connected</span>` : loaded ? `${ICON.cal}<span class="sr">Calendar connected</span>` : "";
  $("#sync").title = CAL.error || (lastRun ? "Emails last checked " + new Date(lastRun).toLocaleString("en-IE") : "");
  const main = $("#main");
  if (loadErr) { main.innerHTML = `<div class="card empty">SideQuest couldn't read your Sheet. ${esc(loadErr)}<br><button class="btn" data-act="reload">Try again</button></div>`; return; }
  if (!loaded) { main.innerHTML = `<p class="muted">Loading your classes, payslips and calendar…</p><div class="loading"><div class="sk big"></div><div class="sk"></div><div class="sk"></div></div>`; return; }
  const tp = $("#tip"); if (tp) tp.hidden = true;
  main.innerHTML = ({ home: vHome, stats: vStats, lessons: vLessons, students: vStudents, payslips: vPayslips, claim: vClaim, profile: vProfile })[view]();
  applyTheme(); growAll(main);
  if (view === "stats") { const w = $("#hmwrap"), t = w && w.querySelector(".hm.today"); if (w && t) w.scrollLeft = Math.max(0, t.offsetLeft - w.clientWidth + 120); }
  if (loaded) setTimeout(ensurePackageTodos, 0);
}
const ICON = {
  cal: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 9h18M8 2v4M16 2v4"/></svg>`,
  ok: `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M8 12.5l2.5 2.5L16 9.5"/></svg>`,
  alert: `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18h.01"/></svg>`,
};
ICON.lock = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>`;
const avatar = () => PROFILE.photo ? `<img src="${esc(PROFILE.photo)}" alt="">` : `<span>${esc((PROFILE.teacherName || "?").split(/\s+/).map(w => w[0]).slice(0, 2).join("").toUpperCase())}</span>`;
const line2 = (k, v) => `<div class="kv"><span>${k}</span><span>${v}</span></div>`;
const pill = (cls, t) => `<span class="pill ${cls}">${esc(t)}</span>`;
const PSTAT = p => p.status === "paid" ? ["ok", "Paid " + fmtD(p.slip.receivedDate)] : p.status === "slip" ? ["due", "Payslip in · due " + fmtD(p.due)] : p.status === "due" ? ["due", "Due " + fmtD(p.due)] : ["open", "In progress"];

function welcome() {
  return `<section class="card welcome"><span class="eyebrow">Welcome to SideQuest</span><h1>Let's set up your side gig</h1>
    <ol>
      <li><b>Add your students</b> with their subject, course code and package size. <button class="link" data-act="newstu">Add a student</button></li>
      <li><b>Set your rates</b> and the address your wages emails come from. <button class="link" data-act="nav" data-v="profile">Open Profile</button></li>
      <li><b>Keep your classes in Google Calendar.</b> Any event with a student's name or course code becomes a class. <button class="link" data-act="sync">Sync calendar</button></li>
    </ol>
    <p class="muted small">Your data lives in your own Google Sheet. Nothing is shared.</p></section>`;
}
function vHome() {
  if (!S.students.length && !S.lessons.length) return welcome();
  const ps = periods(), iss = issues(), nIss = issueCount(iss, "bad"), nChk = issueCount(iss, "warn"), nCnt = issueCount(iss, "count"), nDone = iss.reduce((a, g) => a + g.handled.length, 0);
  const due = ps.filter(p => p.status === "slip" || p.status === "due");
  const next = due[0] || ps[ps.length - 1];
  const after = next ? ps.find(p => p.key > next.key) : null;
  let hero = "";
  if (next) {
    const amt = next.slip && next.slip.gross != null ? next.slip.gross : next.logged;
    const wk = Math.round(next.weeks);
    const chip = next.status === "open" ? pill("dark", "In progress")
      : next.stmts.length < wk ? pill("dark", `Admin's emails: ${next.stmts.length} of ${wk} weeks`)
      : L.cents(next.confirmed) === L.cents(next.logged) ? pill("good", "Admin agrees") : pill("warn", "Doesn't match admin");
    hero = `<div class="hero">
      <div class="row-b"><span class="eyebrow on-dark">${next.status === "open" ? "This pay period" : "Next payment"}</span>${chip}</div>
      <div class="hero-amt">${eur(amt)}</div>
      <div class="hero-sub">${next.status === "open" ? "So far · paid by " : "Expected by "}<b>${fmtD(next.due, { weekday: "long", day: "numeric", month: "long" })}</b></div>
      <div class="hero-facts">
        <div>Covers<br><b>${fmtD(next.start)} – ${fmtD(next.end)}</b></div>
        <div>Work<br><b>${next.lessons.length} item${next.lessons.length === 1 ? "" : "s"} · ${hrs(next.hours)}</b></div>
        <div>Weekly emails<br><b>${next.stmts.length} of ${wk} received</b></div>
      </div></div>`;
  }
  const side = `<div class="side">
    ${after ? `<div class="card tight"><span class="eyebrow">After that</span><div class="amt2">${eur(after.logged)}</div><div class="muted small">So far for ${fmtD(after.start)} – ${fmtD(after.end)} (${Math.round(after.weeks)} weeks) · due by ${fmtD(after.due)}</div></div>` : ""}
    <button class="card status ${nIss ? "bad" : nChk ? "warn" : "good"}" data-act="issues" ${nIss || nChk || nCnt || nDone ? "" : "disabled"}>
      <span class="ico">${nIss || nChk ? ICON.alert : ICON.ok}</span>
      <span class="grow"><b>${nIss ? `${nIss} pay problem${nIss > 1 ? "s" : ""}` : "No pay problems"}</b><br><span class="muted small">${nIss ? "Tap to see what doesn't match" : nChk ? `${nChk} thing${nChk > 1 ? "s" : ""} to check: paid more than you logged` : nDone ? `All clear · ${nDone} handled manually (tap to see)` : "Every lesson matches admin's emails"}${nCnt ? `<br><span class="muted small">${nCnt} student${nCnt > 1 ? "s'" : "'s"} lesson count differs from admin's</span>` : ""}</span></span>
    </button></div>`;
  const earned = sum(ps, p => p.logged), paid = sum(ps.filter(p => p.status === "paid"), p => p.slip.gross ?? p.logged);
  const strip = ps.slice(-6).map(p => {
    const [c, t] = PSTAT(p), amt = p.slip && p.slip.gross != null ? p.slip.gross : p.logged;
    return `<button class="per ${p.status}" data-act="period" data-k="${p.key}"><span class="b">${p.name}</span><span class="amt3">${eur(amt)}</span><span class="st ${c}">${p.status === "paid" ? "Paid " + fmtD(p.slip.receivedDate) : p.status === "open" ? "In progress" : "Due " + fmtD(p.due)}</span></button>`;
  }).join("");
  const up = upcoming(4), allTd = todos(), td = allTd.slice(0, 8);
  return `<section class="split2">${hero}${side}</section>
  <section class="card"><div class="row-b"><h2>Pay periods</h2><div class="muted small"><button class="link" data-act="nav" data-v="stats">See stats</button> · Earned ${eur(earned)} · Paid ${eur(paid)} · <b class="ink">Owed ${eur(earned - paid)}</b></div></div>
    <div class="periods">${strip}</div></section>
  <section class="split3">
    <div class="card"><div class="row-b"><h2>Coming up</h2><button class="link" data-act="nav" data-v="lessons">Open calendar</button></div>
      ${up.length ? up.map(p => { const s = stu(p.studentId); if (p.kind) return `<div class="li"><div class="date"><span>${dow(p.date)}</span><b>${+p.date.slice(8)}</b></div><div class="grow"><b>${esc(p.label || KINDS[p.kind])}</b><div class="muted small">${esc(p.time)} · ${hrs(p.hours)} · ${KINDS[p.kind]}</div></div><div class="num b">${eur(L.round2(p.hours * rateFor(p.kind, p.date)))}</div></div>`; return `<div class="li"><div class="date"><span>${dow(p.date)}</span><b>${+p.date.slice(8)}</b></div><div class="grow"><b>${esc(s?.name)} · ${esc((s?.subject || "").replace(/\s*\(H\)/, ""))}</b><div class="muted small">${esc(p.time)} · ${hrs(p.hours)}${nextNumber(p.studentId) && s?.pkgSize ? ` · lesson ${nextNumber(p.studentId)} of ${s.pkgSize}` : ""}</div></div><div class="num b">${eur(L.round2(p.hours * rateFor("class", p.date, p.studentId)))}</div></div>`; }).join("")
        : `<p class="empty">${CAL.error ? "Connect your calendar to see upcoming lessons." : "Nothing in your calendar for the next two weeks."}</p>`}</div>
    <div class="card"><div class="row-b"><h2>To do</h2>${allTd.length > td.length ? `<span class="muted small">${allTd.length - td.length} more</span>` : ""}</div>
      <form class="addtodo" data-form="todo"><label for="newtodo" class="sr">New to-do</label><textarea id="newtodo" rows="1" placeholder="Add your own to-do, e.g. Make an exam for Sadhbh"></textarea><button class="btn" type="submit">Add</button></form>
      ${td.length ? td.map(t => `<div class="li">${t.act === "fudone" || t.act === "mine" ? `<input type="checkbox" aria-label="Done" data-act="${t.act === "mine" ? "minedone" : "fudone"}" data-lid="${esc(t.lid || "")}" data-tid="${esc(t.tid || "")}">` : `<span class="dot ${t.warn ? "warn" : ""}" aria-hidden="true"></span>`}<button class="todo grow" data-act="todo" data-t="${esc(t.act)}" data-lid="${esc(t.lid || "")}" data-sid="${esc(t.sid || "")}" data-pid="${esc(t.pid || "")}"${t.series != null ? ` data-series="${esc(t.series)}" data-etitle="${esc(t.etitle)}"` : ""}><b>${esc(t.title)}</b><br><span class="muted small">${esc(t.sub)}</span></button></div>`).join("")
        : `<p class="empty">All done.</p>`}
      ${doneSection()}
      <p class="muted small">Comes from your own to-dos, your notes' "To do after class", classes still missing notes, and exam + report reminders when a package is ending.</p></div>
  </section>`;
}

// ---- Lessons: a calendar week like Google Calendar ----
const WEEKS = {}; // monday → {events, error, loading}
const HOUR_PX = 52;
// One colour per subject (Maths blue, Applied Maths green, others after that), the same everywhere
const COLORS = ["c1", "c3", "c2", "c4", "c5", "c6"];
const subjectKey = sub => String(sub || "").toLowerCase().replace(/\(h\)|\(o\)|\bg\d+\b|\b1v1\b|leaving cert|junior cycle/g, "").replace(/\bmath\b/g, "maths").replace(/\s+/g, " ").trim() || "other";
const subjectName = sub => subjectKey(sub).replace(/\b\w/g, c => c.toUpperCase());
function subjectColor(sub) {
  const k = subjectKey(sub);
  if (k === "maths") return "c1"; if (k.includes("applied")) return "c3";
  const others = [...new Set(S.students.map(s => subjectKey(s.subject)).filter(x => x !== "maths" && !x.includes("applied")))].sort();
  return COLORS[2 + (Math.max(0, others.indexOf(k)) % 4)];
}
const colorOf = sid => subjectColor(stu(sid)?.subject);
const toMin = t => { const [h, m] = String(t || "0:0").split(":").map(Number); return h * 60 + (m || 0); };
const fromMin = m => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
async function loadWeek(ws, force) {
  if (WEEKS[ws] && !force && !WEEKS[ws].error) return;
  WEEKS[ws] = { events: (WEEKS[ws] || {}).events || [], loading: true };
  try { const r = await gs("api_week", ws); WEEKS[ws] = { events: r.events || [], error: r.error || "" }; }
  catch (e) { WEEKS[ws] = { events: [], error: e.message || String(e) }; }
  if (view === "lessons" && weekStart === ws) render();
}
// Everything to draw this week: classes (from calendar and/or your log), other calendar events greyed out
function weekBlocks(ws) {
  const we = L.addDays(ws, 6), W = WEEKS[ws] || { events: [] }, used = new Set(), blocks = [], allDay = [];
  const lessons = inRange(ws, we);
  W.events.forEach(ev => {
    if (ev.date < ws || ev.date > we) return;
    if (ev.allDay) { allDay.push({ other: true, date: ev.date, title: ev.title }); return; }
    const end = ev.endDate > ev.date ? "23:59" : ev.end;
    if (ev.kind) { // trial, meeting, reports: work, but not a package class
      const l = lessons.find(x => !used.has(x.id) && x.eventId === ev.key); if (l) used.add(l.id);
      blocks.push({ work: true, date: ev.date, start: ev.start, end, title: ev.title, studentId: ev.studentId, lesson: l,
        planned: l ? null : { eventId: ev.key, studentId: ev.studentId, kind: ev.kind, label: ev.title, date: ev.date, time: ev.start, hours: Math.round((toMin(end) - toMin(ev.start)) / 15) / 4, start: ev.startIso } });
      return;
    }
    if (!ev.studentId) { blocks.push({ other: true, date: ev.date, start: ev.start, end, title: ev.title, series: ev.series, guess: ev.looksLikeClass, ignored: ev.ignored, tagged: ev.tagged }); return; }
    // Linked by this event's key; else a lesson with no link or a link in an older format, same student and day
    const l = lessons.find(x => !used.has(x.id) && (x.eventId === ev.key || (ev.series && x.eventId === ev.series)))
      || lessons.find(x => !used.has(x.id) && x.studentId === ev.studentId && x.date === ev.date && (!x.eventId || x.eventId === "kept" || !String(x.eventId).includes("@")) && x.kind !== "cancelled")
      || lessons.find(x => !used.has(x.id) && x.studentId === ev.studentId && x.date === ev.date && x.kind === "cancelled" && String(x.eventId || "").split("@")[0] === String(ev.series || ""));
    if (l) used.add(l.id);
    blocks.push({ date: ev.date, start: ev.start, end, studentId: ev.studentId, lesson: l, planned: l ? null : { eventId: ev.key, studentId: ev.studentId, date: ev.date, time: ev.start, hours: Math.round((toMin(end) - toMin(ev.start)) / 15) / 4, start: ev.startIso } });
  });
  // Classes in your log with no calendar event (e.g. older ones): at their time if known, else in the top row
  lessons.filter(l => !used.has(l.id)).forEach(l => {
    if (l.time) blocks.push({ date: l.date, start: l.time, end: fromMin(Math.min(1439, toMin(l.time) + Math.round((+l.hours || 1) * 60))), studentId: l.studentId, lesson: l });
    else allDay.push({ date: l.date, lesson: l });
  });
  // Calendar not readable: fall back to each student's usual slot
  if (W.error) calSlotsForWeek(ws).forEach(p => { if (!blocks.some(b => b.studentId === p.studentId && b.date === p.date)) blocks.push({ date: p.date, start: p.time || "09:00", end: fromMin(toMin(p.time || "09:00") + Math.round(p.hours * 60)), studentId: p.studentId, planned: p }); });
  return { blocks, allDay };
}
// Side-by-side columns for overlapping events, like Google Calendar
function layoutDay(bs) {
  bs.sort((a, b) => toMin(a.start) - toMin(b.start) || toMin(b.end) - toMin(a.end));
  let group = [], groupEnd = -1;
  const flush = () => { const cols = []; group.forEach(b => { let c = cols.findIndex(e => e <= toMin(b.start)); if (c < 0) { c = cols.length; cols.push(0); } cols[c] = toMin(b.end); b.col = c; }); group.forEach(b => b.ncol = cols.length); group = []; };
  bs.forEach(b => { if (toMin(b.start) >= groupEnd && group.length) { flush(); groupEnd = -1; } group.push(b); groupEnd = Math.max(groupEnd, toMin(b.end)); });
  if (group.length) flush();
  return bs;
}
function blockHtml(b, h0) {
  const top = (toMin(b.start) - h0 * 60) / 60 * HOUR_PX, ht = Math.max(22, (toMin(b.end) - toMin(b.start)) / 60 * HOUR_PX - 3);
  const pos = `top:${top}px;height:${ht}px;left:calc(${(b.col / b.ncol) * 100}% + 2px);width:calc(${100 / b.ncol}% - 6px)`;
  const tm = `${b.start}–${b.end === "23:59" ? "" : b.end}`;
  if (b.other) { // not linked to your teaching: click to tell SideQuest what it is
    const a = `data-act="tagev" data-series="${esc(b.series || "")}" data-title="${esc(b.title)}"`;
    return b.guess ? `<button class="ev unk" style="${pos}" ${a} title="Looks like a class. Click to tell SideQuest what it is"><b>${esc(b.title)}</b><span>${tm} · ? Not linked</span></button>`
      : `<button class="ev other" style="${pos}" ${a} title="${esc(b.title)}"><b>${esc(b.title)}</b><span>${tm}</span></button>`;
  }
  if (b.work || (b.lesson && OTHER_KINDS.includes(b.lesson.kind))) {
    const l = b.lesson, st = l ? "done" : hasStarted(b.planned) ? "need" : "plan", k = l ? l.kind : b.planned.kind;
    const act = l ? `data-act="pick" data-lid="${l.id}"` : `data-act="pickplan" data-eid="${esc(b.planned.eventId)}"`;
    return `<button class="ev cw ${st}" style="${pos}" ${act} title="${esc(b.title || l?.label || "")}"><b>${esc(b.title || l?.label || KINDS[k])}</b><span>${tm} · ${st === "plan" ? "Coming up" : st === "need" ? "In progress" : "✓ " + KINDS[k]}</span></button>`;
  }
  const s = stu(b.studentId), l = b.lesson;
  const subj = esc((s?.subject || "").replace(/\s*\(H\)/, ""));
  let state = "plan", note = "Coming up";
  if (l) { state = l.kind === "cancelled" ? "cx" : (l.topic || l.notes || l.source === "history") ? "done" : "need"; note = l.kind === "cancelled" ? "Cancelled" : l.kind === "noshow" ? "✓ No-show" : state === "need" ? "✎ Add notes" : "✓ Done";
    if (CAL.orphans.includes(l.id)) { state = "gone"; note = "Not in your calendar now"; } }
  else if (hasStarted(b.planned)) { state = "need"; note = "✎ Add notes"; }
  const act = l ? `data-act="pick" data-lid="${l.id}"` : `data-act="pickplan" data-eid="${esc(b.planned.eventId)}"`;
  return `<button class="ev ${colorOf(b.studentId)} ${state}" style="${pos}" ${act}><b>${esc(s?.name || "?")} · ${subj}</b><span>${tm}${note ? " · " + note : ""}</span></button>`;
}
function studentsCard() {
  return `<section class="card"><div class="row-b"><h2>Students</h2><button class="btn" data-act="newstu">Add student</button></div>
    <div class="studs">${S.students.filter(isCurrent).map(s => {
      const d = lessonsDone(s), left = s.pkgSize ? s.pkgSize - d : null, pct = s.pkgSize ? Math.min(100, Math.round(d / s.pkgSize * 100)) : 0;
      return `<button class="stud" data-act="student" data-sid="${s.id}"><span class="row-b"><b>${esc(s.name)}</b>${left != null ? `<span class="small ${left <= 2 ? "due-t" : "muted"} b">${left > 0 ? left + " left" : "finished"}</span>` : ""}</span>
        <span class="bar"><i class="${left != null && left <= 2 ? "low" : ""}" style="width:${pct}%"></i></span>
        <span class="muted small">${s.pkgSize ? `${d} of ${s.pkgSize} · ` : ""}${esc(s.subject.replace(/\s*\(H\)/, ""))}</span></button>`;
    }).join("")}</div>
  </section>`;
}
function vStudents() {
  const inactive = S.students.filter(s => !isCurrent(s));
  const lastOf = s => S.lessons.filter(l => l.studentId === s.id && l.kind !== "cancelled").reduce((a, l) => l.date > a ? l.date : a, "");
  return `<div><h1>Students</h1><div class="muted">Click a student to see every class with your notes, or to change their details.</div></div>
  ${studentsCard()}
  ${inactive.length ? `<section class="card"><h2>Finished</h2><div class="studs">${inactive.map(s => `<button class="stud" data-act="student" data-sid="${s.id}"><b>${esc(s.name)}</b><span class="muted small">${esc(s.subject.replace(/\s*\(H\)/, ""))}${lastOf(s) ? " · last class " + fmtD(lastOf(s), { day: "numeric", month: "short", year: "numeric" }) : ""}</span></button>`).join("")}</div>
    <p class="muted small">Students move here once their package is used up and no more classes are booked. Book a new class in your calendar and they move back.</p></section>` : ""}`;
}
function vLessons() {
  const we = L.addDays(weekStart, 6);
  if (!WEEKS[weekStart]) loadWeek(weekStart);
  const W = WEEKS[weekStart] || { loading: true, events: [] };
  const { blocks, allDay } = weekBlocks(weekStart);
  const ls = paidLessons(inRange(weekStart, we));
  let h0 = 8, h1 = 21;
  blocks.forEach(b => { h0 = Math.min(h0, Math.floor(toMin(b.start) / 60)); h1 = Math.max(h1, Math.ceil(toMin(b.end) / 60)); });
  h1 = Math.min(24, h1);
  const days = [...Array(7)].map((_, i) => L.addDays(weekStart, i));
  const nowLine = days.includes(TODAY) ? (() => { const n = new Date(), m = n.getHours() * 60 + n.getMinutes(); return m >= h0 * 60 && m <= h1 * 60 ? `<div class="nowline" style="top:${(m - h0 * 60) / 60 * HOUR_PX}px"></div>` : ""; })() : "";
  const title = `${fmtD(weekStart, { day: "numeric", month: "long" })} – ${fmtD(we, { day: "numeric", month: "long", year: "numeric" })}`;
  const grid = `<div class="cal-wrap"><div class="cal" style="--rows:${h1 - h0}">
    <div class="cal-head"><div class="gutter"></div>${days.map(d => `<div class="dh ${d === TODAY ? "now" : ""}"><span>${dow(d)}</span><b>${+d.slice(8)}</b></div>`).join("")}</div>
    ${allDay.length ? `<div class="cal-allday"><div class="gutter small muted">All day</div>${days.map(d => `<div class="adc">${allDay.filter(x => x.date === d).map(x => x.lesson
        ? `<button class="chip ${colorOf(x.lesson.studentId)}" data-act="pick" data-lid="${x.lesson.id}">${esc(nameOf(x.lesson))}${x.lesson.studentId ? " · " + esc(subjOf(x.lesson)) : ""}</button>`
        : `<span class="chip other" title="${esc(x.title)}">${esc(x.title)}</span>`).join("")}</div>`).join("")}</div>` : ""}
    <div class="cal-body"><div class="gutter">${[...Array(h1 - h0)].map((_, i) => `<div class="hr"><span>${((h0 + i) % 12 || 12)} ${h0 + i < 12 ? "AM" : "PM"}</span></div>`).join("")}</div>
      ${days.map(d => `<div class="dc ${d === TODAY ? "now" : ""}">${[...Array(h1 - h0)].map(() => `<div class="hr"></div>`).join("")}${layoutDay(blocks.filter(b => b.date === d)).map(b => blockHtml(b, h0)).join("")}${d === TODAY ? nowLine : ""}</div>`).join("")}
    </div></div></div>`;
  return `<div class="row-b"><div><h1>${title}</h1><div class="muted">${ls.length} class${ls.length === 1 ? "" : "es"} logged · ${hrs(sum(ls, l => +l.hours || 0))} · ${eur(sum(ls, L.amountOf))}${W.loading ? " · loading your calendar…" : W.error ? " · calendar not connected, showing usual times" : ""}</div></div>
    <div class="acts"><button class="btn primary" data-act="addev">+ Add to calendar</button><button class="btn ghost" data-act="other">Log past work</button><button class="btn sq" data-act="wk" data-n="-7" aria-label="Previous week">‹</button><button class="btn" data-act="wk" data-n="0">Today</button><button class="btn sq" data-act="wk" data-n="7" aria-label="Next week">›</button></div></div>
  <section class="card flush">${grid}<div class="legend small muted"><span><i class="lg done c1"></i>Done</span><span><i class="lg need c1"></i>Taught, needs notes</span><span><i class="lg plan c1"></i>Coming up</span><span><i class="lg done cw"></i>Trial, meeting or reports</span><span><i class="lg other"></i>Other events</span><span class="sep"></span>${[...new Set(S.students.filter(s => s.active).map(s => subjectKey(s.subject)))].map(k => { const s = S.students.find(x => subjectKey(x.subject) === k); return `<span><i class="lg done ${subjectColor(s.subject)}"></i>${esc(subjectName(s.subject))}</span>`; }).join("")}</div></section>
  ${CAL.unmatched.length ? `<p class="muted small">Grey events aren't linked to your teaching. Events with a dashed amber outline look like classes (a course code, a grade, or "class" in the title). Click any of them to tell SideQuest what it is; it remembers for that event and its repeats.</p>` : ""}`;
}
// A student's past classes, newest first, the way your Excel tabs show them
function historyTable(sid, opts = {}) {
  const hist = S.lessons.filter(l => l.studentId === sid && l.id !== opts.skip).sort((a, b) => b.date.localeCompare(a.date));
  if (!hist.length) return `<p class="empty">No earlier classes yet.</p>`;
  return `<div class="xl"><table><thead><tr><th>Date</th><th>Lesson</th><th>Topic covered</th><th>Homework</th><th>Remarks / notes</th></tr></thead><tbody>${hist.map(l => `<tr${opts.click ? ` data-act="openlesson" data-lid="${l.id}" tabindex="0"` : ""}><td class="nowrap">${fmtD(l.date, { day: "numeric", month: "short", year: "2-digit" })}</td><td class="nowrap">${l.kind === "class" ? (l.number ? esc(l.number) + (stu(sid)?.pkgSize ? " of " + stu(sid).pkgSize : "") : "") : esc(KINDS[l.kind])}</td><td class="pre">${esc(l.topic)}</td><td class="pre">${esc(l.homework)}</td><td class="pre">${esc(l.notes)}${l.followups ? `<div class="fu">To do: ${esc(l.followups)}</div>` : ""}</td></tr>`).join("")}</tbody></table></div>`;
}
function openPanel() {
  const m = panelModel();
  const side = m && m.studentId && !m._locked ? `<div class="hist-side"><h3>${esc(stu(m.studentId)?.name || "")}'s earlier classes</h3>${historyTable(m.studentId, { skip: m.id })}</div>` : "";
  openDlg(`<div class="${side ? "two" : ""}"><div id="panel" class="panel-d">${panel()}</div>${side}</div>`, side ? "wide" : "");
}

// Side panel: edit a logged lesson, log a planned one, or add other work
function panelModel() {
  if (!sel) return null;
  if (sel.lessonId) { const l = S.lessons.find(x => x.id === sel.lessonId); return l ? { ...l } : null; }
  if (sel.planned && sel.planned.kind) { const p = sel.planned; return { studentId: p.studentId || "", label: p.label, date: p.date, time: p.time, hours: p.hours, rate: rateFor(p.kind, p.date), kind: p.kind, eventId: p.eventId, _new: true, _other: true, _locked: !hasStarted(p) }; }
  if (sel.planned) { const p = sel.planned; return { studentId: p.studentId, date: p.date, time: p.time, hours: p.hours, rate: rateFor("class", p.date, p.studentId), kind: "", number: nextNumber(p.studentId), eventId: String(p.eventId).indexOf("slot-") === 0 ? "" : p.eventId, _new: true, _locked: !hasStarted(p) }; }
  if (sel.fromLine) { const f = sel.fromLine; return { ...f, _new: true, _other: !f.studentId }; }
  if (sel.other) return { studentId: "", label: "", date: TODAY, time: "", hours: 1, rate: rateFor("meeting", TODAY), kind: "meeting", _new: true, _other: true };
  return null;
}
function panel() {
  const m = panelModel();
  if (!m) return `<p class="empty">Pick a lesson to add notes or mark it taught.</p>`;
  const isOther = m._other || OTHER_KINDS.includes(m.kind) || (!m.studentId && m.kind !== "class");
  const s = stu(m.studentId);
  if (m._locked && m._other) return `<span class="eyebrow">${fmtD(m.date, { weekday: "long", day: "numeric", month: "short" })}${m.time ? " · " + esc(m.time) : ""}</span><h2>${esc(m.label || KINDS[m.kind])}</h2>
    ${line2("Type", KINDS[m.kind])}${s ? line2("Student", esc(s.name)) : ""}${line2("Length", hrs(m.hours))}${line2("Pay", `${hrs(m.hours)} × ${eur(m.rate)} = ${eur(L.round2(m.hours * m.rate))}`)}
    <div class="note soft">Coming up. Once it's over, it's logged automatically and goes on your Payment claim.</div>
    <p class="muted small">To move or cancel it, change it in Google Calendar, then press Sync calendar.</p>
    <div class="acts end">${m.kind === "demo" && !s ? `<button class="btn" data-act="trialstu" data-t="${esc(m.label)}">Make them a student</button>` : ""}<button class="btn" data-act="close">Close</button></div>`;
  if (m._locked) return `<span class="eyebrow">${fmtD(m.date, { weekday: "long", day: "numeric", month: "short" })}${m.time ? " · " + esc(m.time) : ""}</span><h2>${esc(s?.name || "")} · ${esc((s?.subject || "").replace(/\s*\(H\)/, ""))}</h2>
    ${line2("Lesson", m.number && s?.pkgSize ? `${m.number} of ${s.pkgSize}` : "—")}${line2("Length", hrs(m.hours))}${line2("Pay", eur(L.round2(m.hours * m.rate)))}
    <div class="note soft">You can add notes once this class starts at ${esc(m.time)} on ${fmtD(m.date, { weekday: "short", day: "numeric", month: "short" })}.</div>
    <div id="skipbox" hidden><label class="fld">Why is it skipped?<textarea id="p_skip" rows="2" placeholder="e.g. Away on a school trip"></textarea></label>
      <p class="muted small">A skipped class pays nothing and doesn't use up a lesson from the package.</p></div>
    <p class="muted small" id="skiphint">Not happening? Mark it skipped here (it stays in your calendar), or move it in Google Calendar and press Sync calendar.</p>
    <div class="acts end"><button class="btn ghost" data-act="close">Close</button><button class="btn" id="skipbtn" data-act="skipopen">Skip this class</button><button class="btn primary" id="skipsave" data-act="skipsave" hidden>Mark as skipped</button></div>`;
  const orphan = m.id && CAL.orphans.includes(m.id) ? `<div class="note warn">${ICON.alert}<span>This class is no longer in your calendar. Was it cancelled or moved?</span></div><div class="acts"><button class="btn" data-act="orphankeep" data-lid="${m.id}">Keep it, it happened</button><button class="btn ghost danger" data-act="orphandel" data-lid="${m.id}">Remove it</button></div>` : "";
  const head = isOther ? `<span class="eyebrow">${m._new && !m.eventId ? "Add other work" : fmtD(m.date, { weekday: "long", day: "numeric", month: "short" })}${s ? " · " + esc(s.name) : ""}</span><h2>${esc(m.label || KINDS[m.kind])}</h2>${m.eventId && String(m.eventId).includes("@") ? `<button class="link" data-act="tagev" data-series="${esc(String(m.eventId).replace(/@\d{4}-\d{2}-\d{2}$/, ""))}" data-title="${esc(m.label || "")}">Not a ${esc((KINDS[m.kind] || "work").toLowerCase())}? Change what this event is</button>` : ""}${m.kind === "demo" && !m.studentId ? `<button class="link" data-act="trialstu" data-t="${esc(m.label)}">Trial went well? Make them a student</button>` : ""}`
    : `<span class="eyebrow">${fmtD(m.date, { weekday: "long", day: "numeric", month: "short" })}${m.time ? " · " + esc(m.time) : ""}</span><h2>${esc(s?.name || "")}${m.number ? " · lesson " + m.number : ""}</h2>`;
  const status = isOther ? `<div class="f2">
      <label class="fld">Type<select id="p_kind">${(m.studentId ? ["class", ...OTHER_KINDS] : OTHER_KINDS).map(k => `<option value="${k}" ${k === m.kind ? "selected" : ""}>${k === "class" ? "Taught class (counts as a lesson)" : KINDS[k]}</option>`).join("")}</select></label>
      <label class="fld">Date<input id="p_date" type="date" value="${esc(m.date)}" max="${TODAY}"></label></div>
      <label class="fld">Description<textarea id="p_label" rows="1" placeholder="e.g. Parent-teacher meeting">${esc(m.label)}</textarea></label>`
    : `<div class="seg" role="group" aria-label="What happened">${["class", "noshow", "cancelled"].map(k => `<button type="button" class="${(m.kind || "") === k ? "on" : ""}" data-act="kind" data-k="${k}">${KINDS[k]}</button>`).join("")}</div>`;
  const pay = `<details class="pay" ${isOther ? "open" : ""}><summary>Pay: ${hrs(m.kind === "cancelled" ? 0 : m.hours)} × ${eur(m.rate)} = <b>${eur(L.amountOf(m))}</b></summary>
    <div class="f3"><label class="fld">Hours<input id="p_hours" type="number" step="0.25" min="0" value="${esc(m.hours)}"></label><label class="fld">Rate €/h<input id="p_rate" type="number" step="0.5" min="0" value="${esc(m.rate)}"></label>${isOther ? "" : `<label class="fld">Lesson #<input id="p_num" type="number" min="0" value="${esc(m.number ?? "")}"></label>`}</div></details>`;
  const notes = isOther ? `<label class="fld">Notes<textarea id="p_notes" rows="3">${esc(m.notes)}</textarea></label>` : `
    <label class="fld">Topic covered<textarea id="p_topic" rows="2" placeholder="e.g. Ch 13: Differential Calculus">${esc(m.topic)}</textarea></label>
    <label class="fld">Homework<textarea id="p_hw" rows="1" placeholder="e.g. Ex 13.4">${esc(m.homework)}</textarea></label>
    <label class="fld">Notes<textarea id="p_notes" rows="4" placeholder="How did it go? What's next?">${esc(m.notes)}</textarea></label>
    <label class="fld">To do after class<textarea id="p_fu" rows="1" placeholder="e.g. Send the notes">${esc(m.followups)}</textarea></label>`;
  const autoNote = sel.planned && sel.planned.started && !CAL.error ? `<p class="muted small">If you leave it, it's marked taught after it ends, but it only goes on your Payment Claim once you add details.</p>` : m.source === "calendar" && !m.topic && !m.notes && m.kind === "class" ? `<p class="muted small">Logged from your calendar. Add details to put it on your Payment Claim.</p>` : "";
  return `${head}${orphan}${status}${notes}${pay}${autoNote}
    <div class="acts end">${!m._new ? `<button class="btn ghost danger" data-act="dellesson" data-lid="${m.id}">Delete</button>` : ""}<button class="btn ghost" data-act="close">Cancel</button><button class="btn primary" data-act="savelesson">Save</button></div>`;
}
let panelKind = null;
function collectPanel() {
  const m = panelModel(); if (!m) return null;
  const v = id => { const e = $("#" + id); return e ? e.value.trim() : undefined; };
  const n = id => { const x = v(id); return x === undefined ? undefined : x === "" ? null : +x; };
  const d = { ...m };
  ["_new", "_other"].forEach(k => delete d[k]); delete d.id;
  if (panelKind) d.kind = panelKind;
  if (m._other || $("#p_kind")) {
    d.kind = v("p_kind"); d.date = v("p_date") || d.date; d.studentId = m.studentId || "";
    if (d.kind === "class" && d.studentId) { d.label = ""; if (m.kind !== "class") { d.number = nextNumber(d.studentId); d.rate = rateFor("class", d.date, d.studentId); } }
    else d.label = v("p_label") || KINDS[d.kind];
  }
  if (!d.kind) d.kind = "class";
  if (d.kind === "cancelled" || d.kind === "noshow") d.number = null; // only taught classes use up a lesson from the package
  const set = (k, x) => { if (x !== undefined) d[k] = x; };
  set("hours", n("p_hours")); set("rate", n("p_rate")); set("number", n("p_num"));
  set("topic", v("p_topic")); set("homework", v("p_hw")); set("notes", v("p_notes")); set("followups", v("p_fu"));
  if (d.followups === "") d.followupsDone = false;
  d.updatedAt = new Date().toISOString(); d.source = d.source || (m.eventId ? "calendar" : "manual");
  return { id: m.id || (m.eventId ? "cal-" : "m-") + uid(), data: d };
}

// The last payslip search, so its result is visible even if the page was closed while it ran
function searchLine() {
  const s = STATUS.oldSearch || ""; if (!s) return "";
  const [state, at, ...err] = s.split("|"), when = at ? new Date(at).toLocaleString("en-IE", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
  if (state === "running") return `<div class="note soft">Searching your email for payslip PDFs (started ${when}). You can keep using SideQuest.</div>`;
  if (state === "error") return `<div class="note bad">${ICON.alert}<span>The payslip search stopped (${when}): ${esc(err.join("|"))}</span></div>`;
  let r = {}; try { r = JSON.parse(STATUS.oldSearchResult || "{}"); } catch (e) {}
  // Months whose pay date (around the 15th of the next month) has passed but still have no payslip PDF
  const paydayPassed = x => { const d = new Date(x.end + "T12:00:00"); return new Date(d.getFullYear(), d.getMonth() + 1, 20).toISOString().slice(0, 10) <= TODAY; };
  // Months whose pay date has passed: no payslip at all (amber), or a payslip typed in by hand with no PDF kept (just a note)
  const nm = x => x.name + (x.year !== +TODAY.slice(0, 4) ? " " + x.year : "");
  const due = r.partial ? [] : periods().filter(paydayPassed);
  const missing = due.filter(x => !x.slip).map(nm), nopdf = due.filter(x => x.slip && !x.slip.pdfUrl).map(nm);
  const miss = (missing.length ? `<div class="note warn">${ICON.alert}<span>No payslip found for: <b>${esc(missing.join(", "))}</b>. If it came another way (WhatsApp, paper), press <b>Add payslip</b> and upload the PDF.</span></div>` : "")
    + (nopdf.length ? `<div class="note soft">${ICON.doc || ""}<span>${esc(nopdf.join(", "))}: entered by hand, no PDF saved. To keep a copy, open it, press <b>Edit</b> and upload the PDF.</span></div>` : "");
  return miss + `<div class="note soft">Last payslip search (${when}): ${r.found ? `found ${r.found} payslip PDF${r.found > 1 ? "s" : ""}.${r.months && r.months.length ? " Added: " + esc(r.months.join(", ")) + "." : ""}${r.already && r.already.length ? " Already had: " + esc([...new Set(r.already)].join(", ")) + "." : ""}` : `checked ${r.emails || 0} emails, none had a payslip PDF.`}${r.problems && r.problems.length ? " Couldn't read: " + esc(r.problems.join("; ")) : ""}</div>`;
}
function vPayslips() {
  const ps = periods().slice().reverse();
  if (!selPeriod || !ps.some(p => p.key === selPeriod)) selPeriod = (ps.find(p => p.status === "slip" || p.status === "paid") || ps[0] || {}).key;
  const p = ps.find(x => x.key === selPeriod);
  const rows = ps.map(x => { const [c, t] = PSTAT(x); return `<tr class="${x.key === selPeriod ? "sel" : ""}" data-act="period" data-k="${x.key}" tabindex="0">
    <td><b>${x.name}</b>${x.year !== +TODAY.slice(0, 4) ? " " + x.year : ""}<br><span class="muted small">${fmtD(x.start)} – ${fmtD(x.end)} · ${Math.round(x.weeks)} weeks</span></td>
    <td class="r num">${eur(x.logged)}</td><td class="r num b">${x.slip && x.slip.gross != null ? eur(x.slip.gross) : `<span class="muted">—</span>`}</td><td>${pill(c, t)}</td></tr>`; }).join("");
  const wk = S.statements.filter(s => s.week).sort((a, b) => b.week.start.localeCompare(a.week.start));
  const issByStmt = Object.fromEntries(issues().filter(g => g.stmt).map(g => [g.stmt.id, g.list.filter(i => i.sev !== "warn").length])), chkByStmt = Object.fromEntries(issues().filter(g => g.stmt).map(g => [g.stmt.id, g.list.filter(i => i.sev === "warn").length])), hndByStmt = Object.fromEntries(issues().filter(g => g.stmt).map(g => [g.stmt.id, g.handled.length]));
  return `<div class="row-b"><div><h1>Payslips</h1><div class="muted">Pay periods run Monday to the last Sunday of the month. Money arrives around the 15th of the next month.</div></div><span class="acts">${/^running/.test(STATUS.oldSearch || "") ? `<span class="pill due">Searching your email…</span>` : `<button class="btn ghost" data-act="findold">Find old payslip PDFs</button>`}<button class="btn" data-act="newslip">Add payslip</button></span></div>
  ${searchLine()}
  <section class="split2 top">
    <div class="card flush grow2"><div class="tw"><table><thead><tr><th>Pay period</th><th class="r">You logged</th><th class="r">Payslip</th><th>Status</th></tr></thead><tbody>${rows}</tbody></table></div></div>
    <aside class="card panel">${p ? slipPanel(p) : `<p class="empty">No pay periods yet.</p>`}</aside>
  </section>
  <section class="card"><h2>Admin's weekly emails</h2>
    ${wk.length ? wk.map(s => { const n = issByStmt[s.id] || 0; return `<div class="li"><div class="grow"><b>${fmtD(s.week.start)} – ${fmtD(s.week.end)}</b> <span class="muted small">· ${(s.lines || []).length} lines</span></div><span class="num b">${eur(stmtTotal(s))}</span>${s.resolved ? pill("open", "Sorted") : n ? `<button class="pill bad" data-act="issues">${n} pay problem${n > 1 ? "s" : ""}</button>` : chkByStmt[s.id] ? `<button class="pill warn" data-act="issues">${chkByStmt[s.id]} to check</button>` : hndByStmt[s.id] ? `<button class="pill" data-act="issues">Handled manually</button>` : pill("ok", "Matches")}</div>`; }).join("") : `<p class="empty">None yet. They're picked up from your Gmail every Monday and Tuesday morning.</p>`}
    <details class="paste"><summary>Paste an email by hand</summary><textarea id="raw" rows="5" placeholder="Paste the whole weekly wages email here"></textarea><div class="acts"><button class="btn" data-act="pastecheck">Add this week</button></div></details>
  </section>`;
}
function slipPanel(p) {
  const s = p.slip, refund = s && s.net != null && s.gross != null ? L.round2(s.net - s.gross) : s ? -((+s.paye || 0) + (+s.usc || 0)) : 0;
  const match = !s || s.gross == null ? "" : L.cents(s.gross) === L.cents(p.logged)
    ? `<div class="note good">${ICON.ok}<span>Matches your ${p.lessons.length} lessons${p.stmts.length ? ` and admin's ${p.stmts.length} weekly email${p.stmts.length > 1 ? "s" : ""}` : ""}</span></div>`
    : (() => { const o = ovrOf(`slip-${s.id}#gross`) || (s.mismatchOk ? { reason: "Marked as fine" } : null);
        if (o) return `<div class="note soft">${ICON.ok}<span><b>Handled manually.</b> Payslip ${eur(s.gross)}, your lessons ${eur(p.logged)}. ${esc(o.reason)}</span></div>`;
        return p.logged > s.gross ? `<div class="note bad">${ICON.alert}<span>Underpaid: your lessons add up to ${eur(p.logged)}, ${eur(p.logged - s.gross)} more than the payslip. <button class="link" data-act="slipok" data-pid="${s.id}">Handle manually</button></span></div>`
          : `<div class="note warn">${ICON.alert}<span>Paid ${eur(s.gross - p.logged)} more than your lessons (${eur(p.logged)}). Usually a class or meeting that isn't in your log yet. <button class="link" data-act="slipok" data-pid="${s.id}">Handle manually</button></span></div>`; })();
  const line = (k, v, cls = "") => `<div class="kv ${cls}"><span>${k}</span><span>${v}</span></div>`;
  if (!s) return `<span class="eyebrow">${fmtD(p.start)} – ${fmtD(p.end)}</span><h2>${p.name}</h2>
    ${line("Your lessons", `<b>${eur(p.logged)}</b>`)}${line("Work", `${p.lessons.length} items · ${hrs(p.hours)}`)}${line("Admin's weekly emails", `${p.stmts.length} of ${Math.round(p.weeks)} · ${eur(p.confirmed)}`)}${line(p.status === "open" ? "Paid by" : "Expected by", fmtD(p.due, { day: "numeric", month: "long" }))}
    <p class="muted small">${p.status === "open" ? "This period is still running." : "The payslip usually arrives by email at the end of the month. It's added automatically."}</p>
    <div class="acts end"><button class="btn" data-act="newslip" data-k="${p.key}">Add payslip</button></div>`;
  return `<span class="eyebrow">${s.number ? "Payslip " + s.number + " · " : ""}${s.payDate ? fmtD(s.payDate) : fmtD(p.start) + " – " + fmtD(p.end)}</span><h2>${p.name}</h2>
    ${s.needsCheck ? `<div class="note warn">${ICON.alert}<span>The amounts couldn't be read from the PDF yet.</span></div><div class="acts">${s.pdfUrl ? `<button class="btn" data-act="reread" data-pid="${s.id}">Read the PDF again</button>` : ""}<button class="btn ghost" data-act="editslip" data-pid="${s.id}">Type them in</button></div>` : ""}
    ${line("Gross pay", `<b>${s.gross != null ? eur(s.gross) : "—"}</b>`)}
    ${refund ? line(refund > 0 ? "Tax refund" : "Tax and deductions", (refund > 0 ? "+" : "−") + eur(Math.abs(refund))) : ""}
    ${s.net != null ? line("You received", `<b class="big3">${eur(s.net)}</b>`, "total") : ""}
    ${line("Arrived", s.receivedDate ? fmtD(s.receivedDate) : `<button class="btn small-b" data-act="received" data-pid="${s.id}">Mark received</button>`)}
    ${s.cumulativeGross != null ? line("Year to date (gross)", eur(s.cumulativeGross)) : ""}
    ${match}
    <div class="acts">${/^https:\/\//i.test(s.pdfUrl || "") ? `<a class="btn grow" href="${esc(s.pdfUrl)}" target="_blank" rel="noopener">Open payslip PDF</a>` : ""}<button class="btn ghost" data-act="editslip" data-pid="${s.id}">Edit</button></div>`;
}


// ---- Payment Claim: like your Excel tab. A class appears once you've taught it and entered its details. ----
let claimFilter = "all";
const SESSION = { class: "Class", noshow: "No-show (part pay)", demo: "Demo / trial", meeting: "Meeting", reports: "Student reports", prep: "Lesson prep", other: "Other" };
const onClaim = l => l.kind !== "cancelled" && (l.source === "history" || !l.studentId || OTHER_KINDS.includes(l.kind) || !!(l.topic || l.notes));
const claimLabel = l => l.studentId ? `${(stu(l.studentId)?.subject || "").replace(/\s*\(H\)/, "")} – ${nameOf(l)}` : (l.label || SESSION[l.kind]);
function claimData() {
  const per = periods(), rows = S.lessons.filter(onClaim).sort((a, b) => (a.date + (a.time || "")).localeCompare(b.date + (b.time || "")));
  const pOf = d => per.find(p => d >= p.start && d <= p.end) || L.periodFor(d);
  const out = rows.map(l => {
    const p = pOf(l.date), st = p.status === "paid" ? "Paid" : p.status === "slip" ? "Payslip in" : "Not yet paid";
    const note = p.status === "paid" ? `${p.name} pay · arrived ${fmtD(p.slip.receivedDate)}` : `${p.name} pay · due ${fmtD(p.due)}`;
    return { l, p, status: st, note, amount: L.amountOf(l) };
  });
  const waiting = S.lessons.filter(l => l.kind !== "cancelled" && l.studentId && !onClaim(l));
  return { rows: out, waiting };
}
function claimTSV() {
  const { rows } = claimData();
  return [["Date", "Class / Student", "Session", "Duration (hours)", "Rate (€)", "Amount (€)", "Payment status", "Payroll / note"].join("\t"),
    ...rows.map(r => [fmtD(r.l.date, { day: "2-digit", month: "short", year: "numeric" }), claimLabel(r.l), SESSION[r.l.kind], r.l.hours, r.l.rate, r.amount.toFixed(2), r.status, r.note].join("\t"))].join("\n");
}
function vClaim() {
  const { rows, waiting } = claimData();
  const tot = f => sum(rows.filter(f), r => r.amount);
  const earned = tot(() => true), paid = tot(r => r.status === "Paid"), slipIn = tot(r => r.status === "Payslip in"), unpaid = tot(r => r.status === "Not yet paid");
  const shown = rows.filter(r => claimFilter === "all" || (claimFilter === "unpaid" ? r.status !== "Paid" : r.status === "Paid"));
  const groups = [...new Set(shown.map(r => r.p.key))].reverse();
  const cls = st => st === "Paid" ? "ok" : st === "Payslip in" ? "due" : "open";
  const tile = (k, v, c = "") => `<div class="tile ${c}"><span class="eyebrow">${k}</span><b>${eur(v)}</b></div>`;
  return `<div class="row-b"><div><h1>Payment claim</h1><div class="muted">${esc(PROFILE.teacherName || "")} · ${rows.length} items since ${rows[0] ? fmtD(rows[0].l.date, { day: "numeric", month: "long", year: "numeric" }) : "—"}</div></div>
    <button class="btn" data-act="copyclaim">Copy as table</button></div>
  <section class="tiles">${tile("Total earned", earned)}${tile("Paid", paid, "good")}${slipIn ? tile("Payslip in, money due", slipIn, "due") : ""}${tile("Not yet paid", unpaid, "due")}</section>
  ${waiting.length ? `<div class="note warn">${ICON.alert}<span>${waiting.length} class${waiting.length > 1 ? "es are" : " is"} not on the claim yet because ${waiting.length > 1 ? "they have" : "it has"} no details: ${waiting.slice(0, 3).map(l => `<button class="link" data-act="openlesson" data-lid="${l.id}">${esc(nameOf(l))} ${fmtD(l.date)}</button>`).join(", ")}${waiting.length > 3 ? "…" : ""}</span></div>` : ""}
  <section class="card flush">
    <div class="row-b pad"><h2>Classes</h2><div class="seg sm" role="group" aria-label="Show">${[["all", "All"], ["unpaid", "Not paid yet"], ["paid", "Paid"]].map(([k, t]) => `<button type="button" class="${claimFilter === k ? "on" : ""}" data-act="claimf" data-k="${k}">${t}</button>`).join("")}</div></div>
    <div class="claim-scroll"><table class="claim"><thead><tr><th>Date</th><th>Class / Student</th><th>Session</th><th class="r">Hours</th><th class="r">Rate</th><th class="r">Amount</th><th>Status</th></tr></thead>
    <tbody>${groups.map((k, gi) => { const g = shown.filter(r => r.p.key === k), p = g[0].p, band = "b" + (gi % 4);
      return `<tr class="grp-h ${band}"><td colspan="5"><b>${p.name} ${p.year}</b> <span class="muted small">· ${fmtD(p.start)} – ${fmtD(p.end)} · ${g.length} item${g.length > 1 ? "s" : ""} · ${g[0].note.replace(/^[A-Za-z]+ pay · /, "")}</span></td><td class="r num b">${eur(sum(g, r => r.amount))}</td><td>${pill(cls(g[0].status), g[0].status)}</td></tr>`
        + g.slice().reverse().map((r, ri) => `<tr class="row ${band} ${ri % 2 ? "odd" : ""}" data-act="openlesson" data-lid="${r.l.id}" tabindex="0"><td class="nowrap num">${fmtD(r.l.date, { weekday: "short", day: "numeric", month: "short" })}</td><td><span class="sdot ${r.l.studentId ? colorOf(r.l.studentId) : "cx"}"></span>${esc(claimLabel(r.l))}</td><td>${SESSION[r.l.kind]}</td><td class="r num">${+r.l.hours}</td><td class="r num">${eur(r.l.rate)}</td><td class="r num b">${eur(r.amount)}</td><td>${pill(cls(r.status), r.status)}</td></tr>`).join("");
    }).join("") || `<tr><td colspan="7" class="empty">Nothing here.</td></tr>`}</tbody></table></div>
  </section>`;
}

// ---- Profile ----
function vProfile() {
  const cur = RATES.filter(x => x.from <= TODAY).sort((a, b) => a.from.localeCompare(b.from)).pop() || { class: 35, trial: 35, other: 20 };
  const hist = RATES.slice().sort((a, b) => b.from.localeCompare(a.from));
  return `<div><h1>Profile</h1><div class="muted">Your details, rates and how SideQuest connects to your calendar and email.</div></div>
  <section class="split2 top">
    <div class="card grow2"><h2>Rates</h2>
      <div class="tiles in">${[["Classes", cur.class], ["Trials & demos", cur.trial], ["Meetings, reports, prep", cur.other]].map(([k, v]) => `<div class="tile"><span class="eyebrow">${k}</span><b>${eur(v)}<span class="muted small"> /h</span></b></div>`).join("")}</div>
      <h3>Change rates</h3>
      <div class="f3">${fld("rt_class", "Classes €/h", cur.class, "number", 'step="0.5" min="0"')}${fld("rt_trial", "Trials & demos €/h", cur.trial, "number", 'step="0.5" min="0"')}${fld("rt_other", "Meetings, reports, prep €/h", cur.other, "number", 'step="0.5" min="0"')}</div>
      <div class="f2">${fld("rt_from", "Applies from", TODAY, "date")}<label class="chk"><input type="checkbox" id="rt_apply"> Also update unpaid classes already logged from that date</label></div>
      <div class="acts end"><button class="btn primary" data-act="saverates">Save rates</button></div>
      <p class="muted small">Classes keep the rate they were logged at, so changing rates never rewrites what you've been paid. A student with their own rate (set on the student) keeps it. No-shows: pick No-show on the class and the hours start at half; change them if admin pays differently.</p>
      <h3>Rate history</h3>
      <div class="tw"><table><thead><tr><th>From</th><th class="r">Classes</th><th class="r">Trials</th><th class="r">Meetings etc.</th></tr></thead><tbody>${hist.map(r => `<tr><td>${fmtD(r.from, { day: "numeric", month: "short", year: "numeric" })}</td><td class="r num">${eur(r.class)}</td><td class="r num">${eur(r.trial)}</td><td class="r num">${eur(r.other)}</td></tr>`).join("")}</tbody></table></div>
    </div>
    <aside class="card panel"><h2>You</h2>
      <div class="me"><span class="avatar big">${avatar()}</span><span class="acts"><label class="btn" for="pr_photo">Change photo</label><input id="pr_photo" type="file" accept="image/*" class="sr">${PROFILE.photo ? `<button class="btn ghost" data-act="nophoto">Remove</button>` : ""}</span></div>
      <div class="fld">Theme<div class="seg" role="group" aria-label="Theme">${[["light", "Light"], ["dark", "Dark"], ["system", "Match my computer"]].map(([k, t]) => `<button type="button" class="${(PROFILE.theme || "light") === k ? "on" : ""}" data-act="theme" data-k="${k}">${t}</button>`).join("")}</div></div>
      ${fld("pr_name", "Your name", PROFILE.teacherName)}
      ${fld("pr_email", "Email address", PROFILE.email, "email")}
      <label class="fld">Subjects you teach<input id="pr_subj" value="${esc(PROFILE.subjects || "")}" placeholder="e.g. Leaving Cert Maths (H), Applied Maths (H)"></label>
      <label class="fld">Calendar with your classes<input id="pr_cal" value="${esc(PROFILE.calendarId || "primary")}"><span class="muted small" style="font-weight:400">"primary" is your main Google Calendar. For another one, paste its Calendar ID from Google Calendar → Settings.</span></label>
      <label class="chk"><input type="checkbox" id="pr_auto" ${PROFILE.autoLog !== "no" ? "checked" : ""}> Log classes from my calendar once they end</label>
      ${fld("pr_from", "Wages emails come from", PROFILE.senders, "text", 'placeholder="admin@agency.com"')}
      ${fld("pr_admin", "Their first name (for draft emails)", PROFILE.adminName)}
      <label class="chk"><input type="checkbox" id="pr_mail" ${PROFILE.emailSummary !== "no" ? "checked" : ""}> Email me when there's a pay problem or a new payslip</label>
      <div class="acts end"><button class="btn primary" data-act="saveprofile">Save</button></div>
    </aside>
  </section>`;
}

// ---- Dialogs ----
const dlg = () => $("#dlg");
function openDlg(html, cls = "") {
  const d = dlg(); d.className = cls; d.innerHTML = `<button class="x" data-act="close" aria-label="Close">×</button>` + html;
  if (!d.open) d.showModal(); growAll(d); d.scrollTop = 0;
}
const fld = (id, label, val, type = "text", extra = "") => `<label class="fld">${label}<input id="${id}" type="${type}" value="${esc(val ?? "")}" ${extra}></label>`;
const dv = id => $("#" + id).value.trim(), dn = id => { const x = dv(id); return x === "" ? null : +x; };

function issuesDlg() {
  const g = issues();
  const handledLi = i => `<li class="handled">${pill("", "Handled manually")} ${i.date ? `<span class="muted">${fmtD(i.date)}</span> ` : ""}<s>${esc(i.text)}</s>
    <div class="why">${esc(i.ovr.reason)}${i.ovr.amount != null && i.ovr.amount !== "" ? ` · counts as <b>${eur(+i.ovr.amount)}</b>` : ""}${i.ovr.at ? ` · ${fmtD(i.ovr.at.slice(0, 10), { day: "numeric", month: "short" })}` : ""}
    <button class="link" data-act="ovrundo" data-k="${esc(i.okey)}">Undo</button></div></li>`;
  openDlg(`<h2>Pay check</h2><p class="muted small">Only things that change what you're paid. <span class="pill bad">Problem</span> means you could be paid less than you should; <span class="pill warn">Paid more</span> is just worth a look (often something not in your log yet). <span class="pill">Lesson count</span> means admin numbers a student's lessons differently from you: it doesn't change this week's pay, but it decides when their package (and your work) ends.</p>
    ${g.length ? g.map(x => `<div class="grp"><div class="row-b"><b>${esc(x.title)}</b><span class="acts">${(x.stmt || x.counts) && x.list.length ? `<button class="btn ghost" data-act="draft" data-id="${x.key}">Draft email</button>` : ""}</span></div>
      <ul>${x.list.map(i => `<li>${i.sev === "count" ? pill("", "Lesson count") : i.sev === "warn" ? pill("warn", "Paid more") : pill("bad", "Problem")} ${i.date ? `<span class="muted">${fmtD(i.date)}</span> ` : ""}${esc(i.text)}${i.lessonId ? ` <button class="link" data-act="openlesson" data-lid="${i.lessonId}">Open lesson</button>` : ""}${i.line && !i.matched ? ` <button class="link" data-act="fromline" data-g="${esc(x.key)}" data-i="${x.list.indexOf(i)}">Add it to my lessons</button>` : ""} <button class="link" data-act="ovr" data-k="${esc(i.okey)}">Handle manually</button></li>`).join("")}${x.handled.map(handledLi).join("")}</ul></div>`).join("") : `<p class="empty">Nothing to look at.</p>`}
    <div class="acts end"><button class="btn" data-act="close">Close</button></div>`);
}
function ovrDlg(okey) {
  const it = issues().flatMap(g => g.list).find(i => i.okey === okey); if (!it) return issuesDlg();
  openDlg(`<h2>Handle manually</h2><p class="muted small">${it.date ? fmtD(it.date) + ": " : ""}${esc(it.text)}</p>
    <label class="fld">Reason<textarea id="o_why" rows="3" placeholder="e.g. Rescheduled to 8 Nov. Admin listed both; told admin on 16 Nov."></textarea></label>
    ${it.line ? `<label class="fld">This line should count as (€)<input id="o_amt" type="number" step="0.01" min="0" value="${esc(it.line.subtotal)}"></label>
      <p class="muted small">Admin's line says ${eur(it.line.subtotal)}. Change it if it should count differently, e.g. 0 for a class that shouldn't be paid. This changes "admin agrees" for that pay period, not your own log.</p>` : ""}
    <div class="acts end"><button class="btn ghost" data-act="issues">Back</button><button class="btn primary" data-act="ovrsave" data-k="${esc(okey)}">Save</button></div>`);
}
function draftDlg(id) {
  const g = issues().find(x => x.key === id); if (!g) return;
  if (g.counts) {
    const lines = g.list.map(i => { const s = stu(i.studentId);
      return `- ${s ? s.name : ""}: your email of ${fmtD(i.date)} has ${i.adminText}; by my records it was ${i.mine != null && i.mine !== "" ? i.mineText : "not a numbered lesson"}.`; }).join("\n");
    const text = `Hi ${PROFILE.adminName || "there"},\n\nI went through the lesson numbers in the weekly wages emails and some don't match my records:\n\n${lines}\n\nCould you check these so the packages end at the right time? Happy to send my class log if that helps.\n\nThanks,\n${PROFILE.teacherName || ""}`;
    return openDlg(`<h2>Email to admin</h2><p class="muted small">Copy this into your email. Nothing is sent from here.</p><textarea id="dtext" rows="14">${esc(text)}</textarea>
      <div class="acts end"><button class="btn ghost" data-act="issues">Back</button><button class="btn primary" data-act="copy">Copy text</button></div>`);
  }
  const text = `Hi ${PROFILE.adminName || "there"},\n\nI checked the weekly wages for ${g.title.replace("Week of ", "")} against my records and found:\n\n${g.list.map(i => "- " + (i.date ? fmtD(i.date) + ": " : "") + i.text).join("\n")}\n\nCould you take a look when you get a chance?\n\nThanks,\n${(PROFILE.teacherName || "").split(" ")[0] || ""}`;
  openDlg(`<h2>Email to admin</h2><p class="muted small">Copy this into your email. Nothing is sent from here.</p><textarea id="dtext" rows="12">${esc(text)}</textarea>
    <div class="acts end"><button class="btn ghost" data-act="issues">Back</button><button class="btn primary" data-act="copy">Copy text</button></div>`);
}
// ---- Tell SideQuest what a calendar event is ----
let pendingTag = null; // set while adding a new student from an event, so the event is linked once they're saved
function guessFromTitle(t) {
  const code = (t.match(/\b[A-Za-z]{1,3}\d{3,6}\b/) || [""])[0].toUpperCase(), grade = (t.match(/\bG(1[0-2]|[1-9])\b/i) || [""])[0].toUpperCase();
  const subject = /applied/i.test(t) ? "Applied Maths" : /math/i.test(t) ? "Maths" : "";
  const name = t.replace(/\b[A-Za-z]{1,3}\d{3,6}\b/g, " ").replace(/\bG(1[0-2]|[1-9])\b/gi, " ").replace(/\b(applied|maths?|trial|demo|class|lesson|session|online|1v1|small|group|h|higher|ordinary)\b/gi, " ")
    .replace(/[–—\-\/|:·()]+/g, " ").replace(/\s+/g, " ").trim().split(" ").slice(0, 2).map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
  return { code, name, subject: [grade, subject].filter(Boolean).join(" ") };
}
let tagCloseHooked = false;
function tagDlg(series, title) {
  if (!tagCloseHooked) { tagCloseHooked = true; dlg().addEventListener("close", () => { if (!/s_n/.test(dlg().innerHTML)) return; setTimeout(() => { if (!dlg().open) pendingTag = null; }, 0); }); }
  const cur = (S.eventtags || []).find(x => x.series === series) || (S.eventtags || []).find(x => x.title && x.title.trim().toLowerCase() === title.trim().toLowerCase());
  const opts = S.students.filter(s => s.active).sort((a, b) => a.name.localeCompare(b.name)).map(s => `<option value="${s.id}" ${cur && cur.studentId === s.id ? "selected" : ""}>${esc(s.name)} · ${esc(s.subject)}</option>`).join("");
  openDlg(`<span class="eyebrow">Calendar event</span><h2>${esc(title)}</h2>
    <p class="muted small">What is this? SideQuest remembers your answer for this event, its repeats, and any event with exactly this title.</p>
    <div class="tagopts">
      <div class="tagrow"><b>A class with</b><select id="tg_s"><option value="">Choose a student…</option>${opts}</select><button class="btn" data-act="tagset" data-tag="student">Link</button></div>
      <div class="tagrow"><b>A new student</b><span class="muted small">Add them, and this event becomes their class</span><button class="btn" data-act="tagnew">Add student</button></div>
      <div class="tagrow"><b>Other teaching work</b><span class="grow"></span><button class="btn" data-act="tagset" data-tag="demo">Trial / demo</button><button class="btn" data-act="tagset" data-tag="meeting">Meeting</button><button class="btn" data-act="tagset" data-tag="reports">Reports</button></div>
      <div class="tagrow"><b>Not teaching</b><span class="muted small">Stays grey, never asked about again</span><button class="btn ghost" data-act="tagset" data-tag="ignore">Not teaching</button></div>
    </div>
    <input type="hidden" id="tg_series" value="${esc(series)}"><input type="hidden" id="tg_title" value="${esc(title)}">
    <div class="acts end">${cur ? `<button class="btn ghost" data-act="tagset" data-tag="">Forget what I said</button>` : ""}<button class="btn ghost" data-act="close">Cancel</button></div>`);
}
async function sendTag(t) {
  toast("Saving…");
  try { applyAll(await gs("api_tagEvent", t)); await loadWeek(weekStart, true); toast(t.tag ? "Got it. SideQuest will remember." : "Forgotten."); render(); }
  catch (e) { toast("Couldn't save: " + (e.message || e)); }
}
// ---- Add something to your Google Calendar ----
function addEvDlg(type) {
  type = type || "class";
  const opts = S.students.filter(s => s.active).sort((a, b) => a.name.localeCompare(b.name)).map(s => `<option value="${s.id}">${esc(s.name)} · ${esc(s.subject)}</option>`).join("");
  const mins = { class: 60, demo: 30, meeting: 15, reports: 60 }[type];
  openDlg(`<h2>Add to your calendar</h2><p class="muted small">It goes into your Google Calendar, shows here as coming up, and is logged once it's over.</p>
    <div class="seg four">${[["class", "Class"], ["demo", "Trial / demo"], ["meeting", "Meeting"], ["reports", "Reports"]].map(([k, t]) => `<button class="${k === type ? "on" : ""}" data-act="addevtype" data-k="${k}">${t}</button>`).join("")}</div>
    <div class="f3">
      ${type === "demo" ? `${fld("ae_name", "Student's name (if you know it)", "", "text")}${fld("ae_sub", "Subject", "Applied Maths", "text")}`
        : `<label class="fld span2">${type === "class" ? "Student" : "Student (optional)"}<select id="ae_s"><option value="">${type === "class" ? "Choose…" : "No student"}</option>${opts}</select></label>`}
      ${fld("ae_d", "Date", TODAY, "date", `min="${TODAY}"`)}${fld("ae_t", "Starts at", "18:00", "time")}${fld("ae_m", "Length (minutes)", mins, "number", 'min="5" step="5"')}
    </div>
    <div class="acts end"><button class="btn ghost" data-act="close">Cancel</button><button class="btn primary" data-act="addevsave" data-k="${type}">Add to Google Calendar</button></div>`);
  const sel = $("#ae_s"); if (sel) sel.addEventListener("change", () => { const s = stu(sel.value); if (s && type === "class") $("#ae_m").value = Math.round((+s.hours || 1) * 60); });
}

function studentDlg(s) {
  const hist = s.id ? S.lessons.filter(l => l.studentId === s.id).sort((a, b) => b.date.localeCompare(a.date)) : [];
  openDlg(`<h2>${s.id ? esc(s.name) + " · " + esc(s.subject) : "Add student"}</h2>
    <form id="sf" class="f3">
      ${fld("s_n", "Name", s.name, "text", "required")}${fld("s_sub", "Subject", s.subject, "text", 'placeholder="G12 Maths (H)"')}${fld("s_k", "Calendar keyword", s.calKeyword ?? s.name, "text", 'placeholder="Word(s) in the calendar event title"')}
      ${fld("s_c", "Course code (admin's emails)", s.code, "text", 'placeholder="IE1042"')}${fld("s_h", "Usual lesson length (h)", s.hours ?? 1, "number", 'step="0.25" min="0"')}${fld("s_r", "Own rate €/h (optional)", s.ownRate, "number", 'step="0.5" min="0" placeholder="Uses your Profile rate"')}
      ${fld("s_p", "Package size (lessons)", s.pkgSize, "number", 'min="0"')}
      <label class="fld span2">Notes<textarea id="s_notes" rows="1">${esc(s.notes)}</textarea></label>
      <label class="chk span3"><input type="checkbox" id="s_a" ${s.active !== false ? "checked" : ""}> Currently teaching</label>
    </form>
    <div class="acts end">${s.id ? `<button class="btn ghost danger" data-act="delstu" data-sid="${s.id}">Delete</button>` : ""}<button class="btn ghost" data-act="close">Cancel</button><button class="btn primary" data-act="savestu" data-sid="${s.id || ""}">Save</button></div>
    ${hist.length ? `<h3>All classes</h3><p class="muted small">Click a row to open it.</p>${historyTable(s.id, { click: true })}` : ""}`, s.id ? "wide" : "");
}
function slipDlg(s, p) {
  openDlg(`<h2>${s.id ? "Edit payslip" : "Add payslip"}</h2>
    <div class="upload"><label class="btn${s.pdfUrl ? " ghost" : " primary"}">${ICON.doc || ""}${s.pdfUrl ? "Replace with another PDF" : "Upload payslip PDF"}<input id="q_file" type="file" accept="application/pdf,.pdf" hidden></label>
      <span class="muted small" id="q_up">${s.pdfUrl ? "" : "SideQuest reads it and fills everything in. It's saved to your Drive."}</span></div>
    ${s.id ? "" : `<details class="pay"><summary>No PDF? Paste the payslip text instead</summary><label class="fld">Payslip text<textarea id="p_raw" rows="3" placeholder="Open the PDF, select all, copy, paste here"></textarea></label><div class="acts"><button class="btn ghost" data-act="fillslip">Fill in from text</button></div></details>`}
    <div class="f3">${fld("q_ps", "Covers from", s.periodStart || p?.start, "date")}${fld("q_pe", "Covers to", s.periodEnd || p?.end, "date")}
    ${fld("q_d", "Payment date", s.payDate, "date")}${fld("q_g", "Gross pay (€)", s.gross, "number", 'step="0.01"')}${fld("q_n", "Net pay (€)", s.net, "number", 'step="0.01"')}
    ${fld("q_paye", "PAYE (€)", s.paye, "number", 'step="0.01"')}${fld("q_usc", "USC (€)", s.usc, "number", 'step="0.01"')}${fld("q_cum", "Year-to-date gross (€)", s.cumulativeGross, "number", 'step="0.01"')}
    ${fld("q_rec", "Money arrived on", s.receivedDate, "date")}</div>
    <label class="fld">Link to the PDF<input id="q_pdf" type="url" value="${esc(s.pdfUrl || "")}" placeholder="Filled in when you upload the PDF"></label>
    <div class="acts end">${s.id ? `<button class="btn ghost danger" data-act="delslip" data-pid="${s.id}">Delete</button>` : ""}<button class="btn ghost" data-act="close">Cancel</button><button class="btn primary" data-act="saveslip" data-pid="${s.id || ""}">Save</button></div>`);
}

// ---- Payslip PDF upload: the server saves it to Drive, reads it, and the form fills itself in ----
let slipText = null;
document.addEventListener("change", e => {
  if (e.target.id !== "q_file" || !e.target.files.length) return;
  const f = e.target.files[0], note = $("#q_up"), btn = $("[data-act=saveslip]");
  if (!/\.pdf$/i.test(f.name) && f.type !== "application/pdf") return toast("That isn't a PDF.");
  if (f.size > 10e6) return toast("That PDF is over 10 MB. Is it the right file?");
  note.textContent = "Reading the payslip…"; btn.disabled = true;
  const r = new FileReader();
  r.onload = async () => {
    try {
      const x = await gs("api_readSlipPdf", f.name, String(r.result).split(",")[1]);
      const set = (i, v) => { if (v != null && v !== "" && $("#" + i)) $("#" + i).value = v; };
      set("q_ps", x.periodStart); set("q_pe", x.periodEnd); set("q_d", x.payDate); set("q_g", x.gross); set("q_n", x.net); set("q_cum", x.cumulativeGross); set("q_paye", x.paye); set("q_usc", x.usc); set("q_pdf", x.pdfUrl);
      // Already have a payslip for that month (e.g. from email)? Update it rather than adding a second one
      if (x.existingId && !btn.dataset.pid) btn.dataset.pid = x.existingId;
      slipText = { pid: btn.dataset.pid || "", text: x.pdfText };
      note.textContent = (x.read ? "Filled in from the PDF. Check the numbers, then Save." : "Saved the PDF, but couldn't read the amounts. Fill in the gross and net pay.")
        + (x.existingId && x.existingName ? ` This updates your ${x.existingName} payslip.` : "");
    } catch (err) { note.textContent = "Couldn't read that PDF: " + (err.message || err); }
    btn.disabled = false;
  };
  r.readAsDataURL(f);
});

// ---- Events ----
let delArm = null;
function armDelete(t, key) { if (delArm === key) { delArm = null; return true; } delArm = key; t.textContent = "Click again to delete"; setTimeout(() => { if (delArm === key) { delArm = null; t.textContent = "Delete"; } }, 3000); return false; }
// ---- Stats: what you taught, and the money still to come ----
let dash = { sid: "", unit: "eur", off: 0, day: "", wk: "", pay: "" };
const GROUP_NAME = { maths: "Maths", applied: "Applied Maths", other: "Other work" };
const SRC_NAME = { taught: "Taught, not paid yet", booked: "Booked", est: "Estimated" };
function schoolYear() {
  const y = +TODAY.slice(0, 4), y0 = +TODAY.slice(5, 7) >= 9 ? y : y - 1;
  return { start: L.mondayOf(`${y0}-09-01`), end: `${y0 + 1}-08-31`, label: `${y0}/${String(y0 + 1).slice(2)}` };
}
function dashData() {
  const sid = dash.sid, mine = x => !sid || x.studentId === sid;
  // Taught but not paid yet: on the payday of its own pay period (a payslip's dates win)
  const taught = [];
  periods().filter(p => p.status !== "paid").forEach(p => p.lessons.filter(mine).forEach(l => taught.push({ ...l, amount: L.amountOf(l), from: "taught", due: p.due, pname: p.name })));
  const live = CAL.error ? [] : CAL.planned.filter(p => !p.lessonId && p.date >= TODAY);
  const booked = live.filter(mine).map(p => { const rate = rateFor(p.kind || "class", p.date, p.studentId); return { ...p, rate, amount: L.round2((+p.hours || 0) * rate), from: "booked" }; });
  // Estimated: lessons left in a package that aren't booked yet, at the student's usual gap
  const est = [];
  if (!CAL.error) S.students.filter(s => s.active && s.pkgSize && mine({ studentId: s.id })).forEach(s => {
    const info = packageInfo(s); if (!info) return;
    const bk = live.filter(p => p.studentId === s.id && !p.kind).map(p => p.date).sort();
    const rest = info.left - bk.length; if (rest <= 0) return;
    const past = S.lessons.filter(l => l.studentId === s.id && l.kind === "class").sort((a, b) => a.date.localeCompare(b.date));
    const lastPast = past.length ? past[past.length - 1] : null;
    if (!bk.length && (!lastPast || lastPast.date < L.addDays(TODAY, -28))) return; // nothing booked and no class for 4 weeks: paused, so don't guess
    const after = bk.length ? bk[bk.length - 1] : lastPast.date;
    est.push(...L.estimateRest({ studentId: s.id, after, gap: L.typicalGap([...past.map(l => l.date), ...bk]), count: rest, hours: +s.hours || +(lastPast && lastPast.hours) || 1, rate: rateFor("class", after, s.id), today: TODAY }));
  });
  return { taught, booked, est, pays: L.byPayday([...taught, ...booked, ...est]) };
}
const fmtU = (u, n, axis) => u === "h" ? `${+(+n).toFixed(axis ? 1 : 2)} h` : axis ? "€" + Math.round(n).toLocaleString("en-IE") : eur(n);
function barChart(cols, unit, label) {
  const sc = L.niceScale(Math.max(0, ...cols.map(c => c.total)));
  const grid = sc.ticks.map(t => `<div class="gl" style="bottom:${t / sc.top * 100}%"><span>${fmtU(unit, t, true)}</span></div>`).join("");
  const col = (c, i) => {
    const showVal = c.total > 0 && (c.on || i === cols.length - 1 || c.label2);
    const inner = `${showVal ? `<span class="bc-val">${fmtU(unit, c.total, true)}</span>` : ""}<span class="bc-stack" style="height:${c.total / sc.top * 100}%">${c.segs.filter(s => s.v > 0).map(s => `<i class="${s.cls}" style="flex-grow:${s.v}"></i>`).join("")}</span>`;
    return c.total > 0 ? `<button class="bc-col${c.on ? " on" : ""}" data-act="${c.act}" data-k="${esc(c.key)}" data-tip="${esc(c.tip)}" aria-label="${esc(c.tip.replace(/\n/g, ", "))}" aria-pressed="${!!c.on}">${inner}</button>`
      : `<div class="bc-col none" data-tip="${esc(c.tip)}" aria-label="${esc(c.tip)}"></div>`;
  };
  return `<div class="bc" role="group" aria-label="${esc(label)}"><div class="bc-plot">${grid}<div class="bc-cols">${cols.map(col).join("")}</div></div>
    <div class="bc-x" aria-hidden="true">${cols.map(c => `<span class="${c.major ? "m" : ""}">${esc(c.label)}</span>`).join("")}</div></div>`;
}
const tableView = (head, rows) => `<details class="tv"><summary>Show as table</summary><div class="xl"><table><thead><tr>${head.map(h => `<th>${h}</th>`).join("")}</tr></thead><tbody>${rows.map(r => `<tr>${r.map((c, i) => `<td class="${i ? "num" : ""}">${c}</td>`).join("")}</tr>`).join("")}</tbody></table></div></details>`;
function itemLine(i) {
  const s = stu(i.studentId), what = i.kind && i.kind !== "class" ? KINDS[i.kind] || i.label : subjectName(s?.subject) + (i.number ? ` · lesson ${i.number}${s?.pkgSize ? " of " + s.pkgSize : ""}` : "");
  const who = s ? s.name : (i.label || KINDS[i.kind] || "Other work");
  return `<li><span class="muted nowrap">${fmtD(i.date, { weekday: "short", day: "numeric", month: "short" })}</span><span class="grow"><b>${esc(who)}</b> · ${esc(what)} · ${hrs(i.hours)}</span>${i.from && i.from !== "taught" ? `<span class="src ${i.from}">${SRC_NAME[i.from]}</span>` : ""}<span class="num b">${eur(i.amount ?? L.amountOf(i))}</span></li>`;
}
function vStats() {
  if (!S.students.length && !S.lessons.length) return welcome();
  const sid = dash.sid, mine = x => !sid || x.studentId === sid, yr = schoolYear(), D = dashData();
  const yearLs = S.lessons.filter(l => l.kind !== "cancelled" && l.date >= yr.start && l.date <= TODAY && mine(l));
  // Filter: every chart shows only the student you pick
  const shown = S.students.filter(s => isCurrent(s) || S.lessons.some(l => l.studentId === s.id && l.date >= yr.start)).sort((a, b) => (isCurrent(b) - isCurrent(a)) || a.name.localeCompare(b.name));
  const fil = `<div class="dfil" role="group" aria-label="Show one student"><button class="dchip${sid ? "" : " on"}" data-act="dashsid" data-sid="" aria-pressed="${!sid}">All students</button>${shown.map(s => `<button class="dchip ${subjectColor(s.subject)}${sid === s.id ? " on" : ""}" data-act="dashsid" data-sid="${esc(s.id)}" aria-pressed="${sid === s.id}"><i></i>${esc(s.name)}${shown.filter(x => x.name === s.name).length > 1 ? ` · ${esc(subjectName(s.subject))}` : ""}</button>`).join("")}</div>`;
  const tot = a => sum(a, i => i.amount), lastBk = D.booked.map(i => i.date).sort().pop();
  const kpis = `<div class="kpis">
    <div class="kpi"><span class="k">Taught ${yr.label}</span><b>${eur(sum(yearLs, L.amountOf))}</b><span class="s">${hrs(sum(yearLs, l => +l.hours || 0))} since ${fmtD(yr.start < (yearLs[0]?.date || TODAY) ? yearLs.map(l => l.date).sort()[0] || TODAY : yr.start)}</span></div>
    <div class="kpi"><span class="k">Taught, not paid yet</span><b>${eur(tot(D.taught))}</b><span class="s">${D.taught.length} item${D.taught.length === 1 ? "" : "s"} waiting for payday</span></div>
    <div class="kpi"><span class="k">Booked in calendar</span><b>${eur(tot(D.booked))}</b><span class="s">${CAL.error ? "Calendar not connected" : D.booked.length ? `${D.booked.length} to come, up to ${fmtD(lastBk)}` : "Nothing booked"}</span></div>
    <div class="kpi est"><span class="k">Estimated, rest of packages</span><b>${eur(tot(D.est))}</b><span class="s">${D.est.length} lesson${D.est.length === 1 ? "" : "s"} not booked yet</span></div></div>`;

  // Weekly bars: 12 weeks, Applied / Maths / other work, hours or money
  const u = dash.unit === "h" ? "h" : "eur", endMon = L.addDays(L.mondayOf(TODAY), -84 * dash.off), firstMon = L.addDays(endMon, -77);
  const wk = L.weeklyTotals(S.lessons, S.students, firstMon, 12, sid);
  const firstEver = S.lessons.map(l => l.date).sort()[0] || TODAY;
  const wcols = wk.map((w, i) => {
    const v = g => u === "h" ? w.g[g].h : w.g[g].eur, major = i === 0 || w.start.slice(5, 7) !== wk[i - 1].start.slice(5, 7);
    const tip = `Week of ${fmtD(w.start)}\n` + L.GROUPS.slice().reverse().filter(g => w.g[g].h).map(g => `${GROUP_NAME[g]}: ${hrs(w.g[g].h)} · ${eur(w.g[g].eur)}`).join("\n") + (w.h ? `\nTotal: ${hrs(w.h)} · ${eur(w.eur)}` : "Nothing taught");
    return { key: w.start, label: major ? fmtD(w.start) : String(+w.start.slice(8)), major, total: u === "h" ? w.h : w.eur, on: dash.wk === w.start, act: "dashwk", tip, segs: L.GROUPS.map(g => ({ cls: "g-" + g, v: v(g) })) };
  });
  const selW = wk.find(w => w.start === dash.wk);
  const weekCard = `<section class="card"><div class="row-b"><h2>Taught each week</h2><div class="seg sm" role="group" aria-label="Show"><button class="${u === "eur" ? "on" : ""}" data-act="dashunit" data-k="eur" aria-pressed="${u === "eur"}">Money</button><button class="${u === "h" ? "on" : ""}" data-act="dashunit" data-k="h" aria-pressed="${u === "h"}">Hours</button></div></div>
    <div class="ctl"><div class="lgd">${L.GROUPS.map(g => `<span><i class="g-${g}"></i>${GROUP_NAME[g]}</span>`).join("")}</div>
      <div class="dfil">${firstMon > L.mondayOf(firstEver) ? `<button class="btn small-b" data-act="dashoff" data-n="1">‹ Earlier</button>` : ""}<span class="muted small">${fmtD(firstMon)} – ${fmtD(L.addDays(endMon, 6))}</span>${dash.off ? `<button class="btn small-b" data-act="dashoff" data-n="-1">Later ›</button>` : ""}</div></div>
    ${barChart(wcols, u, "Taught each week")}
    ${selW ? `<div class="dsel"><div class="row-b"><b>Week of ${fmtD(selW.start)} · ${hrs(selW.h)} · ${eur(selW.eur)}</b><button class="link" data-act="dashcal" data-k="${selW.start}">Open in Calendar</button></div><ul>${selW.items.slice().sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time)).map(itemLine).join("")}</ul></div>` : `<p class="muted small">Tap a week to see its classes.</p>`}
    ${tableView(["Week of", ...L.GROUPS.map(g => GROUP_NAME[g]), "Total"], wk.map(w => [fmtD(w.start), ...L.GROUPS.map(g => w.g[g].h ? `${hrs(w.g[g].h)} · ${eur(w.g[g].eur)}` : "–"), `${hrs(w.h)} · ${eur(w.eur)}`]))}</section>`;

  // Money still to come, by payday
  const pcols = D.pays.map(p => ({ key: p.due, label: fmtD(p.due), major: true, total: p.total, on: dash.pay === p.due, act: "dashpay",
    tip: `Paid by ${fmtD(p.due)} (${p.name})\n${["taught", "booked", "est"].filter(k => p[k]).map(k => `${SRC_NAME[k]}: ${eur(p[k])}`).join("\n")}\nTotal: ${eur(p.total)}`,
    segs: [{ cls: "s-taught", v: p.taught }, { cls: "s-booked", v: p.booked }, { cls: "s-est", v: p.est }] }));
  const selP = D.pays.find(p => p.due === dash.pay);
  const perStu = p => { const m = {}; p.items.forEach(i => { const k = i.studentId || "_w"; const r = m[k] = m[k] || { sid: i.studentId, taught: 0, booked: 0, est: 0 }; r[i.from] = L.round2(r[i.from] + i.amount); }); return Object.values(m).sort((a, b) => (b.taught + b.booked + b.est) - (a.taught + a.booked + a.est)); };
  const payCard = `<section class="card"><div class="row-b"><h2>Money still to come</h2><span class="muted small">By payday · ${eur(tot([...D.taught, ...D.booked, ...D.est]))} in all</span></div>
    <div class="lgd"><span><i class="s-taught"></i>Taught, not paid yet</span><span><i class="s-booked"></i>Booked in your calendar</span><span><i class="s-est"></i>Estimated: rest of each package at the usual weekly slot</span></div>
    ${pcols.length ? barChart(pcols, "eur", "Money still to come, by payday") : `<p class="empty">Nothing waiting to be paid${CAL.error ? " (connect your calendar to see booked classes)" : ""}.</p>`}
    ${selP ? `<div class="dsel"><div class="row-b"><b>Paid by ${fmtD(selP.due, { weekday: "short", day: "numeric", month: "long" })} · ${selP.name} · ${eur(selP.total)}</b></div><ul>${perStu(selP).map(r => { const s = stu(r.sid); return `<li><span class="grow">${s ? `<button class="link" data-act="dashsid" data-sid="${esc(s.id)}">${esc(s.name)}</button>` : "<b>Other work</b>"}</span><span class="muted small">${["taught", "booked", "est"].filter(k => r[k]).length > 1 ? ["taught", "booked", "est"].filter(k => r[k]).map(k => `${SRC_NAME[k].split(",")[0]} ${eur(r[k])}`).join(" · ") : SRC_NAME[["taught", "booked", "est"].find(k => r[k])]}</span><span class="num b">${eur(r.taught + r.booked + r.est)}</span></li>`; }).join("")}</ul></div>`
      : pcols.length ? `<p class="muted small">Tap a payday to see who it comes from.</p>` : ""}
    ${D.est.length ? `<p class="muted small">Estimates assume each student keeps their usual gap between classes until their package ends. Booked classes come straight from your calendar.</p>` : ""}
    ${pcols.length ? tableView(["Payday", "Taught, not paid", "Booked", "Estimated", "Total"], D.pays.map(p => [`${fmtD(p.due)} (${p.name})`, eur(p.taught), eur(p.booked), eur(p.est), `<b>${eur(p.total)}</b>`])) : ""}</section>`;

  // Teaching calendar: one square a day for the school year
  const days = {}; const put = (d, i, src) => { const x = days[d] = days[d] || { h: 0, eur: 0, src: "", items: [] }; x.items.push({ ...i, from: src }); if (src === "taught") { x.h = L.round2(x.h + (+i.hours || 0)); x.eur = L.round2(x.eur + L.amountOf(i)); } else if (!x.src || src === "booked") x.src = src; };
  S.lessons.filter(l => l.kind !== "cancelled" && l.date >= yr.start && l.date <= yr.end && mine(l)).forEach(l => put(l.date, l, "taught"));
  [...D.booked, ...D.est].filter(i => i.date <= yr.end).forEach(i => put(i.date, i, i.from));
  const lv = h => !h ? 0 : h <= 1 ? 1 : h <= 2 ? 2 : h <= 3.5 ? 3 : 4;
  let cells = "", d = yr.start, prevM = yr.start.slice(0, 7);
  const DL = ["Mon", "", "Wed", "", "Fri", "", "Sun"];
  cells += `<span class="ml"></span>` + DL.map(x => `<span class="dl">${x}</span>`).join("");
  while (d <= yr.end) {
    const m = L.addDays(d, 6).slice(0, 7); // a month is labelled on the week its 1st falls in
    cells += `<span class="ml">${m !== prevM && m + "-01" <= yr.end ? esc(fmtD(m + "-01", { month: "short" })) : ""}</span>`; prevM = m;
    for (let k = 0; k < 7; k++, d = L.addDays(d, 1)) {
      const x = days[d], cls = `hm l${x ? lv(x.h) : 0}${x && !x.h && x.src === "booked" ? " bk" : ""}${x && !x.h && x.src === "est" ? " es" : ""}${d === TODAY ? " today" : ""}${dash.day === d ? " on" : ""}${d > yr.end ? " pad" : ""}`;
      const tip = `${fmtD(d, { weekday: "short", day: "numeric", month: "short" })}\n` + (x ? [x.h ? `Taught ${hrs(x.h)} · ${eur(x.eur)}` : "", ...["booked", "est"].map(s => { const n = x.items.filter(i => i.from === s); return n.length ? `${SRC_NAME[s]}: ${n.length} · ${eur(sum(n, i => i.amount))}` : ""; })].filter(Boolean).join("\n") : "Nothing");
      cells += x ? `<button class="${cls}" data-act="dashday" data-k="${d}" data-tip="${esc(tip)}" aria-label="${esc(tip.replace(/\n/g, ", "))}"></button>` : `<span class="${cls}" ${d === TODAY ? `data-tip="${esc("Today\nNothing")}"` : ""}></span>`;
    }
  }
  const selD = dash.day && days[dash.day];
  const calCard = `<section class="card"><div class="row-b"><h2>Teaching calendar ${yr.label}</h2><span class="muted small">Stronger colour = more hours that day</span></div>
    <div class="hmwrap" id="hmwrap"><div class="hmgrid" role="group" aria-label="Hours taught each day">${cells}</div></div>
    <div class="lgd"><span>Less <i class="hm l1"></i><i class="hm l2"></i><i class="hm l3"></i><i class="hm l4"></i> More</span><span><i class="hm bk"></i>Booked</span><span><i class="hm es"></i>Estimated</span><span><i class="hm today" style="outline-offset:0"></i>Today</span></div>
    ${selD ? `<div class="dsel"><div class="row-b"><b>${fmtD(dash.day, { weekday: "long", day: "numeric", month: "long" })}</b><button class="link" data-act="dashcal" data-k="${dash.day}">Open in Calendar</button></div><ul>${selD.items.slice().sort((a, b) => String(a.time || "").localeCompare(String(b.time || ""))).map(itemLine).join("")}</ul></div>` : `<p class="muted small">Tap a day to see what you taught (or have booked).</p>`}</section>`;

  const who = sid ? stu(sid) : null;
  return `<section class="card"><div class="row-b"><h2>Stats${who ? ` · ${esc(who.name)}` : ""}</h2>${who ? `<button class="link" data-act="dashsid" data-sid="">Show all students</button>` : ""}</div>${fil}</section>
    ${kpis}${calCard}${weekCard}${payCard}`;
}
// Hover (or keyboard focus) on a bar or a day shows its figures
(function tips() {
  let tip = null;
  const show = el => { if (!tip) { tip = document.createElement("div"); tip.id = "tip"; tip.setAttribute("role", "tooltip"); document.body.appendChild(tip); } tip.textContent = el.dataset.tip; tip.hidden = false;
    const r = el.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
    tip.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2)) + "px"; tip.style.top = (r.top - h - 8 < 8 ? r.bottom + 8 : r.top - h - 8) + "px"; };
  const hide = () => { if (tip) tip.hidden = true; };
  document.addEventListener("mouseover", e => { const el = e.target.closest && e.target.closest("[data-tip]"); el ? show(el) : hide(); });
  document.addEventListener("focusin", e => { const el = e.target.closest && e.target.closest("[data-tip]"); el ? show(el) : hide(); });
  document.addEventListener("scroll", hide, true);
})();

document.addEventListener("click", async e => {
  const t = e.target.closest("[data-act]"); if (!t || t.disabled) return;
  const a = t.dataset.act, D = t.dataset;
  if (t.tagName === "A") return;
  if (a === "nav") { view = D.v; sel = null; panelKind = null; render(); return scrollTo(0, 0); }
  if (a === "reload") { loadErr = ""; render(); return load(); }
  if (a === "close") { sel = null; panelKind = null; return dlg().close(); }
  if (a === "runnow") {
    t.disabled = true; const old = t.textContent; t.textContent = "Checking…";
    try { const r = await gs("api_runNow"); applyAll(r.data); toast(r.results.length ? r.results.map(x => x.result).join(" ") : "No new wages emails.", 7000); }
    catch (er) { toast("Email check failed: " + (er.message || er), 7000); }
    t.disabled = false; t.textContent = old; return;
  }
  if (a === "issues") return issuesDlg();
  if (a === "draft") return draftDlg(D.id);
  if (a === "copy") { const x = $("#dtext"); try { await navigator.clipboard.writeText(x.value); toast("Copied"); } catch { x.select(); toast("Selected. Press Ctrl+C to copy."); } return; }
  if (a === "ovr") return ovrDlg(D.k);
  if (a === "ovrsave") {
    const why = ($("#o_why").value || "").trim(); if (!why) { $("#o_why").focus(); return toast("Add a reason, so you know later why it was OK."); }
    const amt = $("#o_amt") ? $("#o_amt").value.trim() : "";
    await save("overrides", "ovr-" + uid(), { key: D.k, reason: why, amount: amt === "" ? null : +amt, at: new Date().toISOString() });
    toast("Handled. It's kept in the list with your reason."); return issuesDlg();
  }
  if (a === "ovrundo") { // back to an open flag
    const o = ovrOf(D.k);
    if (o) await remove("overrides", o.id);
    else { // older "Mark sorted" / "It's fine"
      const [gk] = D.k.split("#"), st = S.statements.find(x => x.id === gk), sl = S.payslips.find(x => "slip-" + x.id === gk);
      if (st) await save("statements", st.id, { ...strip(st), resolved: false });
      if (sl) await save("payslips", sl.id, { ...strip(sl), mismatchOk: false });
    }
    toast("Flagged again"); return issuesDlg();
  }
  if (a === "slipok") return ovrDlg(`slip-${D.pid}#gross`);
  if (a === "claimf") { claimFilter = D.k; return render(); }
  if (a === "period") { selPeriod = D.k; if (view !== "payslips") { view = "payslips"; scrollTo(0, 0); } return render(); }
  if (a === "dashsid") { dash.sid = D.sid || ""; dash.day = dash.wk = dash.pay = ""; return render(); }
  if (a === "dashunit") { dash.unit = D.k; return render(); }
  if (a === "dashoff") { dash.off = Math.max(0, dash.off + +D.n); dash.wk = ""; return render(); }
  if (a === "dashwk") { dash.wk = dash.wk === D.k ? "" : D.k; return render(); }
  if (a === "dashpay") { dash.pay = dash.pay === D.k ? "" : D.k; return render(); }
  if (a === "dashday") { dash.day = dash.day === D.k ? "" : D.k; return render(); }
  if (a === "dashcal") { view = "lessons"; weekStart = L.mondayOf(D.k); sel = null; panelKind = null; render(); scrollTo(0, 0); return loadWeek(weekStart); }
  if (a === "wk") { weekStart = +D.n === 0 ? L.mondayOf(TODAY) : L.addDays(weekStart, +D.n); sel = null; panelKind = null; return render(); }
  if (a === "fromline") {
    const g = issues().find(x => x.key === D.g), it = g && g.list[+D.i]; if (!it) return;
    const ln = it.line, looksOther = /meeting|parent|report|prep|trial/i.test(ln.label) || !it.studentId;
    sel = { fromLine: { studentId: looksOther ? "" : it.studentId, date: ln.date, time: ln.time || "", hours: ln.hours, rate: ln.rate, kind: looksOther ? (/trial/i.test(ln.label) ? "demo" : "meeting") : "class",
      label: looksOther ? ln.label.replace(/Lesson\(\d+\)-\d+\s*/, "").replace(/\b(IE\d+|T\d+)\b\s*/, "").trim() : "", number: looksOther ? null : ln.counter, notes: "Added from admin's weekly email." } };
    panelKind = null; return openPanel();
  }
  if (a === "pick") { sel = { lessonId: D.lid }; panelKind = null; return openPanel(); }
  if (a === "pickplan") { const b = weekBlocks(weekStart).blocks.find(x => x.planned && x.planned.eventId === D.eid); if (!b) return; sel = { planned: b.planned }; panelKind = null; return openPanel(); }
  if (a === "other") { sel = { other: true }; panelKind = null; return openPanel(); }
  if (a === "tagev") return tagDlg(D.series || "", D.title || "");
  if (a === "tagset") {
    const t = { series: $("#tg_series").value, title: $("#tg_title").value, tag: D.tag || "", studentId: "" };
    if (t.tag === "student") { t.studentId = $("#tg_s").value; if (!t.studentId) return toast("Choose the student first."); }
    dlg().close(); return sendTag(t);
  }
  if (a === "tagnew") { const t = { series: $("#tg_series").value, title: $("#tg_title").value }; pendingTag = t; const g = guessFromTitle(t.title); return studentDlg({ name: g.name, subject: g.subject, code: g.code, calKeyword: g.name, active: true }); }
  if (a === "addev") return addEvDlg("class");
  if (a === "addevtype") return addEvDlg(D.k);
  if (a === "addevsave") {
    const x = { type: D.k, studentId: $("#ae_s") ? $("#ae_s").value : "", name: $("#ae_name") ? dv("ae_name") : "", subject: $("#ae_sub") ? dv("ae_sub") : "", date: dv("ae_d"), time: dv("ae_t"), minutes: dn("ae_m") };
    if (x.type === "class" && !x.studentId) return toast("Choose the student.");
    if (!x.date || !x.time) return toast("Pick a date and a start time.");
    if (x.date < TODAY || Date.parse(x.date + "T" + x.time + ":00") < nowMs()) return toast("That time has passed. Use Log past work for things already done.");
    t.disabled = true; t.textContent = "Adding…";
    try { applyAll(await gs("api_addEvent", x)); dlg().close(); weekStart = L.mondayOf(x.date); await loadWeek(weekStart, true); render(); toast("Added to your Google Calendar"); }
    catch (e) { t.disabled = false; t.textContent = "Add to Google Calendar"; toast(e.message || String(e)); }
    return;
  }
  if (a === "skipopen") { $("#skipbox").hidden = false; $("#skipsave").hidden = false; $("#skipbtn").hidden = true; $("#skiphint").hidden = true; return $("#p_skip").focus(); }
  if (a === "skipsave") { // a class that won't happen: €0, no lesson number, linked to the event so the calendar doesn't log it later
    const m = panelModel(), why = ($("#p_skip").value || "").trim();
    const l = { date: m.date, time: m.time, studentId: m.studentId, kind: "cancelled", hours: m.hours, rate: m.rate, number: null, topic: "", homework: "",
      notes: why ? "Skipped: " + why : "Skipped", followups: "", eventId: m.eventId || "", source: "calendar", updatedAt: new Date().toISOString() };
    dlg().close(); sel = null; await save("lessons", "skip-" + uid(), l);
    const p = CAL.planned.find(x => x.eventId === m.eventId); if (p) p.lessonId = "pending";
    return toast("Class skipped: no pay, and the package count is unchanged");
  }
  if (a === "trialstu") { // guess the subject and name from the event title, e.g. "Applied Math Trial Class – Clodagh"
    const t = String(D.t || ""), subject = /applied/i.test(t) ? "Applied Maths" : /math/i.test(t) ? "Maths" : "";
    const name = t.replace(/\b(applied|maths?|trial|demo|class|lesson|session|online)\b/gi, " ").replace(/[–—\-\/|:·()]+/g, " ").replace(/\s+/g, " ").trim();
    dlg().close(); return studentDlg({ name, subject, active: true });
  }
  if (a === "openlesson") { const l = S.lessons.find(x => x.id === D.lid); if (!l) return; sel = { lessonId: l.id }; panelKind = null; return openPanel(); }
  if (a === "kind") {
    const prev = panelKind || panelModel()?.kind; panelKind = D.k; t.parentElement.querySelectorAll("button").forEach(b => b.classList.toggle("on", b === t));
    const h = $("#p_hours"), m = panelModel();
    if (h && m) {
      const full = m.kind === "noshow" ? (stu(m.studentId)?.hours || m.hours) : m.hours;
      if (D.k === "noshow" && prev !== "noshow") { h.value = L.round2(full / 2); $("#panel details.pay").open = true; toast("No-show set to half pay. Change the hours if admin pays differently."); }
      if (D.k !== "noshow" && prev === "noshow") h.value = full;
      h.dispatchEvent(new Event("input", { bubbles: true }));
    }
    return;
  }
  if (a === "savelesson") {
    const r = collectPanel(); if (!r) return;
    const before = S.lessons.find(x => x.id === r.id), work = k => OTHER_KINDS.includes(k);
    sel = null; panelKind = null; dlg().close(); await save("lessons", r.id, r.data);
    // Changed a calendar trial/meeting into a class (or back): tell SideQuest what the event is, so the next sync agrees
    // and the rest of a repeating event follows
    const ev = String(r.data.eventId || "");
    if (before && ev.includes("@") && work(before.kind) !== work(r.data.kind) && (r.data.kind === "class" || work(r.data.kind))) {
      const t = { series: ev.replace(/@\d{4}-\d{2}-\d{2}$/, ""), title: "", tag: r.data.kind === "class" ? "student" : r.data.kind, studentId: r.data.studentId || "" };
      return sendTag(t);
    }
    return toast("Saved");
  }
  if (a === "dellesson") {
    if (!armDelete(t, a + D.lid)) return; sel = null; dlg().close();
    const l = S.lessons.find(x => x.id === D.lid);
    if (l && String(l.eventId || "").includes("@")) { // from the calendar: remember this day didn't happen, so it isn't logged again
      try { applyAll(await gs("api_deleteLesson", D.lid)); await loadWeek(weekStart, true); render(); return toast("Deleted. It won't come back from your calendar."); }
      catch (e) { return toast("Couldn't delete: " + (e.message || e)); }
    }
    await remove("lessons", D.lid); return toast("Deleted");
  }
  if (a === "student") return studentDlg(stu(D.sid) || {});
  if (a === "newstu") return studentDlg({ active: true });
  if (a === "savestu") {
    if (!dv("s_n")) return toast("Add a name.");
    const old = stu(D.sid) || {};
    const data = { ...strip(old), name: dv("s_n"), subject: dv("s_sub"), calKeyword: dv("s_k") || dv("s_n"), code: dv("s_c").toUpperCase(), hours: dn("s_h") ?? 1, ownRate: dn("s_r"), pkgSize: dn("s_p"), notes: dv("s_notes"), active: $("#s_a").checked, priorCount: old.priorCount || 0 };
    const sid = D.sid || "s-" + uid(), pt = pendingTag; pendingTag = null; dlg().close(); await save("students", sid, data);
    if (pt && !D.sid) return sendTag({ ...pt, tag: "student", studentId: sid });
    // Re-check the calendar right away, so their classes (and any "not linked" events) update without reloading
    toast("Saved. Updating your calendar…");
    try { applyAll(await gs("api_sync")); await loadWeek(weekStart, true); render(); toast("Saved"); } catch (e) { toast("Saved. Press Sync calendar to update the calendar."); }
    return;
  }
  if (a === "delstu") { if (!armDelete(t, a + D.sid)) return; dlg().close(); return remove("students", D.sid); }
  if (a === "todo" && D.t === "slip") { const sl = S.payslips.find(x => x.id === D.pid); view = "payslips"; selPeriod = sl && sl.periodEnd ? (periods().find(p => p.end === sl.periodEnd) || {}).key || selPeriod : selPeriod; render(); return scrollTo(0, 0); }
  if (a === "todo" && D.t === "tagev") return tagDlg(D.series || "", D.etitle || "");
  if (a === "todo") {
    if (D.t === "open" || D.t === "fudone") { sel = { lessonId: D.lid }; panelKind = null; return openPanel(); }
    if (D.t === "student") return studentDlg(stu(D.sid));
    if (D.t === "slip") { const s = S.payslips.find(x => x.id === D.pid); return slipDlg(s); }
    if (D.t === "mine") return;
  }
  if (a === "fudone") { const l = S.lessons.find(x => x.id === D.lid); return save("lessons", l.id, { ...strip(l), followupsDone: true, followupsDoneAt: new Date().toISOString() }); }
  if (a === "minedone") {
    const x = S.todos.find(y => y.id === D.tid), k = x.key || x.text.trim().toLowerCase();
    const at = new Date().toISOString();
    for (const y of S.todos.filter(y => !y.done && (y.key || y.text.trim().toLowerCase()) === k)) await save("todos", y.id, { ...strip(y), done: true, doneAt: at });
    return;
  }
  if (a === "undo") { // untick something in the Done list: it goes back on the to-do list
    if (D.tid) { const x = S.todos.find(y => y.id === D.tid); if (x) await save("todos", x.id, { ...strip(x), done: false, doneAt: "" }); }
    else { const l = S.lessons.find(x => x.id === D.lid); if (l) await save("lessons", l.id, { ...strip(l), followupsDone: false, followupsDoneAt: "" }); }
    return toast("Back on your to-do list");
  }
  if (a === "showalldone") { showAllDone = true; return render(); }
  if (a === "orphankeep") { const l = S.lessons.find(x => x.id === D.lid); CAL.orphans = CAL.orphans.filter(i => i !== l.id); dlg().close(); await save("lessons", l.id, { ...strip(l), eventId: "kept" }); return toast("Kept"); }
  if (a === "orphandel") { CAL.orphans = CAL.orphans.filter(i => i !== D.lid); sel = null; dlg().close(); await remove("lessons", D.lid); return toast("Removed"); }
  if (a === "theme") { PROFILE.theme = D.k; applyTheme(); t.parentElement.querySelectorAll("button").forEach(b => b.classList.toggle("on", b === t)); try { await gs("api_saveProfile", { theme: D.k }); } catch (er) { toast("Couldn't save the theme: " + (er.message || er)); } return; }
  if (a === "nophoto") { try { applyAll(await gs("api_saveProfile", { photo: "" })); toast("Photo removed"); } catch (er) { toast("Couldn't save: " + (er.message || er)); } return; }
  if (a === "sync") {
    t.disabled = true; const old = t.textContent; t.textContent = "Syncing…";
    try { applyAll(await gs("api_sync")); Object.keys(WEEKS).forEach(k => delete WEEKS[k]); if (view === "lessons") loadWeek(weekStart, true); if (!CAL.created) toast(CAL.error ? CAL.error : `Calendar synced. ${CAL.planned.length} upcoming class${CAL.planned.length === 1 ? "" : "es"}.`); }
    catch (er) { toast("Sync failed: " + (er.message || er), 6000); }
    t.disabled = false; t.textContent = old; return;
  }
  if (a === "copyclaim") { const txt = claimTSV(); try { await navigator.clipboard.writeText(txt); toast("Copied. Paste it into Excel or an email."); } catch { toast("Your browser blocked copying."); } return; }
  if (a === "saveprofile") {
    const p = { teacherName: dv("pr_name"), adminName: dv("pr_admin"), email: dv("pr_email"), subjects: dv("pr_subj"), calendarId: dv("pr_cal") || "primary", autoLog: $("#pr_auto").checked ? "yes" : "no", emailSummary: $("#pr_mail").checked ? "yes" : "no", senders: dv("pr_from") };
    t.disabled = true; try { applyAll(await gs("api_saveProfile", p)); toast("Profile saved"); } catch (er) { toast("Couldn't save: " + (er.message || er)); } t.disabled = false; return;
  }
  if (a === "saverates") {
    const r = { from: dv("rt_from"), class: dn("rt_class"), trial: dn("rt_trial"), other: dn("rt_other") };
    if (!r.from || [r.class, r.trial, r.other].some(x => x == null)) return toast("Fill in the date and all three rates.");
    t.disabled = true; try { applyAll(await gs("api_setRates", r, $("#rt_apply").checked)); toast("Rates saved"); } catch (er) { toast("Couldn't save: " + (er.message || er)); } t.disabled = false; return;
  }
  if (a === "received") { const s = S.payslips.find(x => x.id === D.pid); await save("payslips", s.id, { ...strip(s), receivedDate: TODAY }); return toast("Marked as arrived today. Click Edit to change the date."); }
  if (a === "newslip") { const p = periods().find(x => x.key === (D.k || selPeriod)); return slipDlg({}, p); }
  if (a === "findold") {
    t.disabled = true; t.textContent = "Searching your email…";
    try {
      const r = await gs("api_findOldPayslips"); applyAll(r.data);
      if (r.error) toast("The search stopped: " + r.error, 12000);
      else { const x = r.result; toast(x.found ? `Checked ${x.emails} email${x.emails === 1 ? "" : "s"}, found ${x.found} payslip PDF${x.found > 1 ? "s" : ""}.${x.months.length ? " Added: " + x.months.join(", ") + "." : ""}${x.already.length ? " Already had: " + x.already.join(", ") + "." : ""}${x.more ? " Still going in the background." : ""}` : `Checked ${x.emails} email${x.emails === 1 ? "" : "s"}: none had a payslip PDF.`, 12000); }
    } catch (er) { toast("Couldn't search: " + (er.message || er), 12000); }
    t.disabled = false; t.textContent = "Find old payslip PDFs"; return;
  }
  if (a === "editslip") return slipDlg(S.payslips.find(x => x.id === D.pid));
  if (a === "reread") { t.disabled = true; t.textContent = "Reading…"; try { applyAll(await gs("api_rereadSlip", D.pid)); const p = S.payslips.find(x => x.id === D.pid); toast(p && !p.needsCheck ? "Read it: " + eur(p.gross) + " gross" : "Still couldn't read it. Type the amounts in instead."); } catch (er) { toast("Couldn't read it: " + (er.message || er)); } return; }
  if (a === "fillslip") {
    const r = L.parsePayslip($("#p_raw").value), set = (i, x) => { if (x != null) $("#" + i).value = x; };
    set("q_d", r.payDate); set("q_g", r.gross); set("q_n", r.net); set("q_cum", r.cumulativeGross); set("q_paye", r.paye); set("q_usc", r.usc);
    return toast(r.gross != null ? "Filled in. Check the numbers before saving." : "Couldn't read that text. Fill in the fields by hand.");
  }
  if (a === "saveslip") {
    if (!dv("q_ps") || !dv("q_pe") || dn("q_g") == null) return toast("Fill in the dates it covers and the gross pay.");
    const old = S.payslips.find(x => x.id === D.pid) || { source: "manual" };
    const data = { ...strip(old), periodStart: dv("q_ps"), periodEnd: dv("q_pe"), payDate: dv("q_d"), gross: dn("q_g"), net: dn("q_n"), paye: dn("q_paye"), usc: dn("q_usc"), cumulativeGross: dn("q_cum"), receivedDate: dv("q_rec"), pdfUrl: /^https:\/\//i.test((dv("q_pdf") || "").trim()) ? dv("q_pdf").trim() : "", needsCheck: false, ...(slipText && slipText.pid === (D.pid || "") ? { pdfText: slipText.text } : {}) };
    slipText = null; dlg().close(); await save("payslips", D.pid || "slip-" + uid(), data); return toast("Payslip saved");
  }
  if (a === "delslip") { if (!armDelete(t, a + D.pid)) return; dlg().close(); return remove("payslips", D.pid); }
  if (a === "pastecheck") {
    const raw = $("#raw").value, p = L.parseWeekly(raw);
    if (!p.lines.length) return toast("No lesson rows found. Paste the whole email, including the table and the Total line.");
    await save("statements", p.week.start, { week: p.week, lines: p.lines, totalHours: p.totalHours, totalAmount: p.totalAmount, raw, source: "manual", savedAt: new Date().toISOString(), resolved: false });
    const n = L.moneyIssues(p, S.students, S.lessons).length;
    return toast(`Week of ${fmtD(p.week.start)} added: ${n ? n + " pay problem" + (n > 1 ? "s" : "") : "matches your lessons"}.`);
  }
});
// Profile photo: cropped to a square and shrunk before it's saved in your Sheet
document.addEventListener("change", e => {
  if (e.target.id !== "pr_photo" || !e.target.files[0]) return;
  const f = e.target.files[0], img = new Image(), url = URL.createObjectURL(f);
  img.onload = async () => {
    const c = document.createElement("canvas"), n = 192, side = Math.min(img.width, img.height); c.width = c.height = n;
    c.getContext("2d").drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, n, n);
    URL.revokeObjectURL(url);
    try { applyAll(await gs("api_saveProfile", { photo: c.toDataURL("image/jpeg", 0.85) })); toast("Photo saved"); } catch (er) { toast("Couldn't save the photo: " + (er.message || er)); }
  };
  img.onerror = () => toast("That file isn't a picture I can read.");
  img.src = url;
});
document.addEventListener("submit", async e => {
  if (e.target.dataset.form !== "todo") return; e.preventDefault();
  const i = $("#newtodo"), text = i.value.trim(); if (!text) return;
  await save("todos", "t-" + uid(), { text, done: false, createdAt: new Date().toISOString() }); toast("Added");
});
document.addEventListener("keydown", e => { if (e.target.id === "newtodo" && e.key === "Enter" && !e.shiftKey) { e.preventDefault(); e.target.form.requestSubmit(); } });
document.addEventListener("keydown", e => { if (e.key === "Enter" && e.target.matches("tr[data-act]")) e.target.click(); });
document.addEventListener("input", e => {
  if (!e.target.closest("#panel") || !["p_hours", "p_rate"].includes(e.target.id)) return;
  const m = panelModel(); if (!m) return;
  const amt = L.amountOf({ kind: panelKind || m.kind || "class", hours: +$("#p_hours").value, rate: +$("#p_rate").value });
  const sm = $("#panel summary"); if (sm) sm.firstChild.textContent = `Pay: ${hrs(panelKind === "cancelled" ? 0 : $("#p_hours").value)} × ${eur($("#p_rate").value)} = `;
  const b = $("#panel summary b"); if (b) b.textContent = eur(amt);
});
let tt; function toast(m, ms = 3500) { const x = $("#toast"); x.textContent = m; x.hidden = false; clearTimeout(tt); tt = setTimeout(() => x.hidden = true, ms); }

dlg().addEventListener("close", () => { sel = null; panelKind = null; });
render(); load();
