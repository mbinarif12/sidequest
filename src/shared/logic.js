// ---- Pure logic: dates, money, parsing, matching. No DOM. ----
const L = (() => {
  const pad = n => String(n).padStart(2, "0");
  const iso = d => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  const parseISO = s => { const [y, m, d] = s.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d)); };
  const addDays = (s, n) => { const d = parseISO(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
  const weekday = s => parseISO(s).getUTCDay(); // 0 Sun..6 Sat
  const mondayOf = s => addDays(s, -((weekday(s) + 6) % 7));
  const dmyToISO = s => { const [d, m, y] = s.split("/"); return `${y}-${pad(+m)}-${pad(+d)}`; };
  const round2 = n => Math.round((n + Number.EPSILON) * 100) / 100;
  const cents = n => Math.round(n * 100);
  const amountOf = l => l.kind === "cancelled" ? 0 : round2((+l.hours || 0) * (+l.rate || 0));
  const PAID_KINDS = ["class", "noshow", "demo", "meeting", "reports", "prep", "other"];

  // 15th of the month after a given date
  const fifteenthAfter = s => { const d = parseISO(s); return iso(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 15))); };

  // ---- Weekly wages email ----
  // Rows look like: "<n> <Lesson(20)-18 | T9913> <code> <course…> <type> dd/mm/yyyy HH:MM dur hours rate subtotal <teacher>"
  function parseWeekly(raw) {
    const text = String(raw || "").replace(/ /g, " ").replace(/\s+/g, " ").trim();
    let week = null;
    const wk = text.match(/Weekly wages of (\d{1,2})\s*-\s*(\d{1,2}) (\w{3})\w* (\d{4})/i);
    let body = text;
    const h = text.search(/Subtotal Teacher/i);
    if (h >= 0) body = text.slice(h + "Subtotal Teacher".length);
    let totalHours = null, totalAmount = null;
    const tm = body.match(/\bTotal\s+([\d.]+)\s+([\d.]+)/);
    if (tm) { totalHours = +tm[1]; totalAmount = +tm[2]; body = body.slice(0, tm.index); }
    const re = /(\d+)\s+(.+?)\s+(\d{1,2}\/\d{1,2}\/\d{4})\s+(\d{1,2}:\d{2})\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+([A-Za-z][\w'-]*)/g;
    const lines = []; let m;
    while ((m = re.exec(body))) {
      const mid = m[2];
      const ctr = mid.match(/Lesson\((\d+)\)-(\d+)/i);
      const code = (mid.match(/\b(IE\d+|T\d{3,})\b/) || [])[1] || "";
      const type = (mid.match(/(Small Group|1v1 Class|Group Class|Trial class)\s*$/i) || [])[1] || "";
      lines.push({
        row: +m[1], label: mid.trim(), code,
        pkgSize: ctr ? +ctr[1] : null, counter: ctr ? +ctr[2] : null, term: termOf(mid),
        type, trial: /trial/i.test(mid),
        date: dmyToISO(m[3]), time: m[4],
        duration: +m[5], hours: +m[6], rate: +m[7], subtotal: +m[8], teacher: m[9],
      });
    }
    if (wk) {
      const months = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
      const mo = months[wk[3].toLowerCase()];
      if (mo) week = { start: `${wk[4]}-${pad(mo)}-${pad(+wk[1])}`, end: `${wk[4]}-${pad(mo)}-${pad(+wk[2])}` };
    }
    if (!week && lines.length) {
      const first = lines.map(l => l.date).sort()[0];
      const s = mondayOf(first); week = { start: s, end: addDays(s, 6) };
    }
    return { week, lines, totalHours, totalAmount };
  }

  // Problems inside the statement itself (no log needed)
  function internalChecks(p) {
    const issues = [];
    const rows = p.lines.map(l => l.row).sort((a, b) => a - b);
    if (rows.length) {
      for (let r = 1; r <= rows[rows.length - 1]; r++)
        if (!rows.includes(r)) issues.push({ sev: "warn", text: `Row ${r} is missing from the numbering (rows run ${rows.join(", ")}).` });
    }
    const sumH = round2(p.lines.reduce((a, l) => a + l.hours, 0));
    const sumA = round2(p.lines.reduce((a, l) => a + l.subtotal, 0));
    if (p.totalHours != null && cents(p.totalHours) !== cents(sumH))
      issues.push({ sev: "warn", text: `Total line says ${p.totalHours} h, but the lines add up to ${sumH} h.` });
    if (p.totalAmount != null && cents(p.totalAmount) !== cents(sumA))
      issues.push({ sev: "bad", text: `Total line says €${p.totalAmount.toFixed(2)}, but the lines add up to €${sumA.toFixed(2)}.` });
    p.lines.forEach(l => {
      if (cents(round2(l.hours * l.rate)) !== cents(l.subtotal))
        issues.push({ sev: "bad", text: `Row ${l.row}: ${l.hours} h × €${l.rate} should be €${round2(l.hours * l.rate).toFixed(2)}, not €${l.subtotal.toFixed(2)}.` });
      if (l.duration !== l.hours)
        issues.push({ sev: "warn", text: `Row ${l.row}: lesson duration ${l.duration} h but paid hours ${l.hours} h.` });
    });
    return { issues, sumH, sumA };
  }

  // Course codes: admin and your calendar don't always agree on leading zeros (IE0901 vs IE901), so compare them without
  const CODE_RE = /\b[A-Za-z]{1,3}\d{3,6}\b/g;
  const normCode = c => String(c || "").trim().toUpperCase().replace(/^([A-Z]+)0+(?=\d)/, "$1");
  // Every code a student is known by: the code field, plus any code typed into their name or calendar keyword
  const codesOf = s => [...new Set([s.code, ...(String(s.name || "") + " " + String(s.calKeyword || "")).match(CODE_RE) || []].filter(Boolean).map(normCode))];
  // The words of a student's name that are a name (not a code like IE901 or a grade like G11)
  // Generic words ("G10 group", "Small Group", "Maths class") never identify anyone: such names must match in full
  const GENERIC = /^(group|groups|class|classes|small|lesson|lessons|maths?|applied|higher|ordinary|h|o|1v1|trial|demo|students?|the|and)$/;
  const nameWords = s => {
    const all = String(s.name || "").toLowerCase().split(/[\s\-–—·,]+/).filter(Boolean);
    const w = all.filter(x => !/^[a-z]{1,3}\d{3,6}$/.test(x) && !/^g\d{1,2}$/.test(x));
    return w.some(x => !GENERIC.test(x)) ? w : all;
  };
  const escRe = w => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // "T2 Lesson(20)-1 …": admin's term number, when the line has one
  const termOf = label => { const t = String(label || "").match(/^T(\d)\s/i); return t ? +t[1] : null; };
  // Match statement lines to logged lessons
  function matchStatement(p, students, lessons) {
    const inWeek = lessons.filter(l => l.date >= p.week.start && l.date <= p.week.end && PAID_KINDS.includes(l.kind));
    const used = new Set();
    // Who a line is for. A course code is exact; otherwise the name, and when two students share a name
    // (e.g. one person taking Maths and Applied Maths) every one of them is a candidate.
    const subjWord = t => /appl/i.test(t) ? "applied" : /math/i.test(t) ? "maths" : "";
    const candidatesFor = line => {
      // Course code first, then everyone with that name (same subject first): admin sometimes puts the wrong code on a line
      const byCode = line.code ? students.filter(s => codesOf(s).includes(normCode(line.code))) : [];
      const lab = line.label.toLowerCase(), sw = subjWord(line.label);
      const byName = students.filter(s => { const w = nameWords(s); return w.length && w.every(x => new RegExp(`\\b${escRe(x)}\\b`).test(lab)) && !byCode.includes(s); })
        .sort((a, b) => (subjWord(b.subject) === sw) - (subjWord(a.subject) === sw));
      return byCode.concat(byName);
    };
    const zero = line => cents(line.subtotal) === 0;
    const order = p.lines.map((line, i) => i).sort((a, b) => zero(p.lines[a]) - zero(p.lines[b]));
    const rowsBy = {};
    order.forEach(i => { const line = p.lines[i]; rowsBy[i] = (() => {
      const cands = candidatesFor(line);
      let lesson = null, st = cands[0] || null;
      // Several things with one student on one day (a class and a parent meeting, or two classes): take the best fit,
      // scored by same length, same start time, same rate
      const fit = l => (cents(l.hours) === cents(line.hours) ? 4 : 0) + (line.time && l.time === line.time ? 2 : 0) + (cents(l.rate) === cents(line.rate) ? 1 : 0);
      for (const c of cands) {
        const opts = inWeek.filter(l => !used.has(l.id) && l.studentId === c.id && l.date === line.date).sort((a, b) => fit(b) - fit(a));
        lesson = opts[0] || null;
        if (lesson) { st = c; break; }
      }
      if (!lesson) // one-offs (trials, demos, meetings) logged without a student: same date and hours
        lesson = inWeek.find(l => !used.has(l.id) && !l.studentId && l.date === line.date && cents(l.hours) === cents(line.hours))
          || inWeek.find(l => !used.has(l.id) && !l.studentId && l.date === line.date);
      if (lesson) used.add(lesson.id);
      const diffs = [];
      if (lesson) {
        if (cents(lesson.hours) !== cents(line.hours)) diffs.push({ sev: "bad", text: `hours: you logged ${lesson.hours} h, admin paid ${line.hours} h` });
        if (cents(lesson.rate) !== cents(line.rate)) diffs.push({ sev: "bad", text: `rate: you logged €${lesson.rate}, admin used €${line.rate}` });
        if (cents(amountOf(lesson)) !== cents(line.subtotal) && !diffs.length) diffs.push({ sev: "bad", text: `amount: you logged €${amountOf(lesson).toFixed(2)}, admin paid €${line.subtotal.toFixed(2)}` });
        if (line.counter != null && lesson.number != null && lesson.number !== "" && +lesson.number !== line.counter)
          diffs.push({ sev: "info", text: `lesson count: your log says ${lesson.number}, admin says ${line.counter} of ${line.pkgSize}` });
      }
      const status = !lesson ? "extra" : diffs.some(d => d.sev === "bad") ? "diff" : diffs.length ? "note" : "ok";
      return { line, student: st, lesson, diffs, status };
    })(); });
    const rows = p.lines.map((line, i) => rowsBy[i]);
    // A double lesson logged as one (e.g. 2 h) can stand for several of admin's lines (two 1 h lessons)
    rows.filter(r => r.status === "extra").forEach(r => {
      const cands = candidatesFor(r.line).map(c => c.id);
      const host = rows.find(q => q.lesson && q !== r && q.lesson.date === r.line.date && cands.includes(q.lesson.studentId)
        && cents(q.lesson.hours) > cents((q.mergedHours || q.line.hours)) && cents((q.mergedHours || q.line.hours) + r.line.hours) <= cents(q.lesson.hours));
      if (!host) return;
      host.mergedHours = round2((host.mergedHours || host.line.hours) + r.line.hours);
      r.lesson = host.lesson; r.student = host.student; r.status = "ok"; r.diffs = []; r.mergedInto = host.line.row;
      if (cents(host.mergedHours) === cents(host.lesson.hours)) {
        const paid = rows.filter(x => x === host || x.mergedInto === host.line.row).reduce((a, x) => a + x.line.subtotal, 0);
        host.diffs = host.diffs.filter(d => !/^(hours|amount)/.test(d.text));
        if (cents(paid) !== cents(amountOf(host.lesson))) host.diffs.push({ sev: "bad", text: `amount: you logged €${amountOf(host.lesson).toFixed(2)}, admin paid €${paid.toFixed(2)} across ${rows.filter(x => x.mergedInto === host.line.row).length + 1} lines` });
        host.status = host.diffs.some(d => d.sev === "bad") ? "diff" : host.diffs.length ? "note" : "ok";
      }
    });
    const missing = inWeek.filter(l => !used.has(l.id) && amountOf(l) > 0);
    const owedPerLog = round2(inWeek.reduce((a, l) => a + amountOf(l), 0));
    return { rows, missing, owedPerLog };
  }

  // ---- Sage payslip text (best effort; the form is always reviewed) ----
  // Sage payslip text. Google's PDF conversion scrambles the column order, so this reads by arithmetic, not layout:
  // net = gross − total deductions. `hint` = the gross you expect (your logged lessons / admin's weekly emails).
  function parsePayslip(raw, hint) {
    const text = String(raw || "").replace(/ /g, " ");
    const out = {};
    const dm = text.match(/\b(\d{2}\/\d{2}\/\d{4})\b/); if (dm) out.payDate = dmyToISO(dm[1]);
    const nums = [], seen = {};
    (text.match(/-?\d{1,3}(?:,\d{3})*\.\d{2}\b|-?\d+\.\d{2}\b/g) || []).forEach(x => { const v = +x.replace(/,/g, ""); if (!seen[v]) { seen[v] = 1; nums.push(v); } });
    const C = cents, has = v => nums.some(n => C(n) === C(v));
    // 1) labelled values when the label sits next to its number
    const lab = re => { const m = text.match(re); return m ? +m[1].replace(/,/g, "") : null; };
    const salary = lab(/Salary\s+T?\s*(-?\d[\d,]*\.\d{2})/i);
    const grossLab = lab(/GROSS PAY\s+(\d[\d,]*\.\d{2})/i);
    const paye = lab(/PAYE\s+(-?\d[\d,]*\.\d{2})/i), usc = lab(/USC\s+(-?\d[\d,]*\.\d{2})/i), prsi = lab(/PRSI\s+(-?\d[\d,]*\.\d{2})/i);
    if (paye != null) out.paye = paye; if (usc != null) out.usc = usc;
    // 2) find gross G, deductions D, net N in the text with N = G − D (D is shown negative for tax taken, positive for a refund... Sage prints it signed)
    const triples = [];
    nums.forEach(G => { if (G <= 0) return; nums.forEach(D => { if (D === G || D === 0) return; const N = round2(G + D); if (N > 0 && N !== G && has(N)) triples.push({ G, D, N }); const N2 = round2(G - D); if (N2 > 0 && N2 !== G && N2 !== N && has(N2)) triples.push({ G, D: -D, N: N2 }); }); });
    const score = t => (hint != null && C(t.G) === C(hint) ? 100 : 0) + (salary != null && C(t.G) === C(salary) ? 50 : 0) + (grossLab != null && C(t.G) === C(grossLab) ? 45 : 0)
      + (paye != null || usc != null ? (C((paye || 0) + (usc || 0) + (prsi || 0)) === C(t.D) ? 40 : 0) : 0) + (t.N > t.G * 0.3 ? 5 : 0);
    triples.sort((a, b) => score(b) - score(a));
    const best = triples[0];
    if (best && score(best) >= 40) { out.gross = best.G; out.net = best.N; out.deductions = best.D; }
    else if (salary != null) { out.gross = salary; if (!nums.some(n => n !== salary && n < 0)) out.net = salary; } // no deductions at all
    else if (hint != null && has(hint)) { out.gross = hint; }
    // 3) year-to-date gross: "CUMULATIVE ... GROSS PAY 3010.25", else the largest number ≥ gross that isn't a tax threshold
    const cum = text.match(/CUMULATIVE[\s\S]{0,400}?GROSS PAY\s+(\d[\d,]*\.\d{2})/i);
    if (cum) out.cumulativeGross = +cum[1].replace(/,/g, "");
    else { const c2 = text.match(/CUMULATIVE[\s\S]{0,200}?(\d[\d,]*\.\d{2})/i); if (c2 && out.gross != null && +c2[1].replace(/,/g, "") >= out.gross) out.cumulativeGross = +c2[1].replace(/,/g, ""); }
    // 4) PAYE, PRSI and USC: Sage lists them together in that order, and they add up to the total deductions.
    //    Look for three numbers in a row that do (negative values are a refund, as printed on the payslip).
    if (out.deductions != null) {
      const seq = (text.match(/-?\d{1,3}(?:,\d{3})*\.\d{2}\b|-?\d+\.\d{2}\b/g) || []).map(x => +x.replace(/,/g, ""));
      for (let i = 0; i + 2 < seq.length; i++) {
        const [a, b, c] = seq.slice(i, i + 3);
        if ([a, b, c].some(v => C(v) === C(out.gross))) continue;
        if (C(Math.abs(a) + Math.abs(b) + Math.abs(c)) === C(Math.abs(out.deductions))) { out.paye = a; out.prsi = b; out.usc = c; break; }
      }
    }
    const per = text.match(/PAY PERIOD\s+(\d{1,2})\b/i); if (per) out.period = +per[1];
    out.nums = nums;
    return out;
  }

  // "…wages from 31 August to 27 September 2026" → {start, end}
  function parsePeriod(raw, fallbackYear) {
    const months = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
    // "from 31 August to 27 September 2026", and also "from 25 May to 28 June" (no year: use the email's year)
    const m = String(raw || "").replace(/\s+/g, " ").match(/from (\d{1,2}) ([A-Za-z]+)(?: (\d{4}))? to (\d{1,2}) ([A-Za-z]+)(?: (\d{4}))?/i);
    if (!m) return null;
    const mi = s => months.findIndex(x => x.startsWith(s.toLowerCase().slice(0, 3))) + 1;
    const m1 = mi(m[2]), m2 = mi(m[5]); if (!m1 || !m2) return null;
    const y2 = m[6] ? +m[6] : fallbackYear; if (!y2) return null;
    const y1 = m[3] ? +m[3] : (m1 > m2 ? y2 - 1 : y2);
    return { start: `${y1}-${pad(m1)}-${pad(+m[1])}`, end: `${y2}-${pad(m2)}-${pad(+m[4])}` };
  }


  // ---- Pay periods (monthly, paid around the 15th of the next month) ----
  // Whole Mon–Sun weeks; a week belongs to the month its Sunday falls in.
  // So a period runs from the day after the previous month's last Sunday to this month's last Sunday (4 or 5 weeks).
  const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const lastSunday = (y, m) => { const d = new Date(Date.UTC(y, m + 1, 0)); d.setUTCDate(d.getUTCDate() - d.getUTCDay()); return iso(d); }; // m 0-based
  function periodOfMonth(y, m) {
    const pm = m === 0 ? [y - 1, 11] : [y, m - 1];
    const start = addDays(lastSunday(pm[0], pm[1]), 1), end = lastSunday(y, m);
    return { key: `${y}-${pad(m + 1)}`, name: MONTHS[m], year: y, start, end, weeks: Math.round((parseISO(end) - parseISO(start)) / 864e5 + 1) / 7, due: iso(new Date(Date.UTC(y, m + 1, 15))) };
  }
  function periodFor(dateISO) {
    const sun = addDays(dateISO, (7 - weekday(dateISO)) % 7), d = parseISO(sun);
    return periodOfMonth(d.getUTCFullYear(), d.getUTCMonth());
  }
  // The real periods: a payslip's own dates win (e.g. an odd 5-week period), the last-Sunday rule fills the rest.
  function buildPeriods(firstDate, today, slips) {
    const dated = (slips || []).filter(s => s.periodEnd).sort((a, b) => a.periodEnd.localeCompare(b.periodEnd));
    const out = [], keys = {};
    let start = periodFor(firstDate || today).start;
    const s0 = dated.find(s => s.periodStart && s.periodStart <= (firstDate || today) && s.periodEnd >= (firstDate || today));
    if (s0 && s0.periodStart < start) start = s0.periodStart;
    while (start <= today && out.length < 120) {
      const slip = dated.find(s => s.periodEnd >= start && s.periodEnd <= addDays(start, 45) && (!s.periodStart || s.periodStart <= addDays(start, 6)));
      const end = slip ? slip.periodEnd : periodFor(start).end;
      // Named after the month most of it falls in (28 Sep – 1 Nov is "October")
      const span = Math.round((parseISO(end) - parseISO(start)) / 864e5), d = parseISO(addDays(start, Math.floor(span / 2)));
      let key = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`;
      if (keys[key]) key += "b"; keys[key] = 1;
      out.push({ key, name: MONTHS[d.getUTCMonth()], year: d.getUTCFullYear(), start, end, weeks: Math.round((parseISO(end) - parseISO(start)) / 864e5 + 1) / 7, due: fifteenthAfter(end), slip: slip || null, fromSlip: !!slip });
      start = addDays(end, 1);
    }
    return out;
  }
  const periodName = (start, end) => { if (!start) return periodFor(end).name; const span = Math.round((parseISO(end) - parseISO(start)) / 864e5); return MONTHS[parseISO(addDays(start, Math.floor(span / 2))).getUTCMonth()]; };
  const nextPeriod = p => p.key.endsWith("-12") ? periodOfMonth(p.year + 1, 0) : periodOfMonth(p.year, +p.key.slice(5) );

  // Lesson counts: admin's "Lesson(20)-9" against your lesson number, per student, using the latest email line for them.
  // Doesn't change your pay, so it's listed separately, with how long the two have been different.
  function countIssues(statements, students, lessons) {
    const byStudent = {};
    statements.filter(st => st.week && st.lines && st.lines.length).forEach(st => {
      matchStatement({ week: st.week, lines: st.lines, totalHours: st.totalHours, totalAmount: st.totalAmount }, students, lessons).rows.forEach(r => {
        if (!r.lesson || !r.lesson.studentId || r.line.counter == null) return;
        (byStudent[r.lesson.studentId] = byStudent[r.lesson.studentId] || []).push({ st, line: r.line, lesson: r.lesson });
      });
    });
    const same = x => x.lesson.kind === "class" && x.lesson.number != null && x.lesson.number !== "" && +x.lesson.number === x.line.counter;
    const out = [];
    Object.keys(byStudent).forEach(sid => {
      const xs = byStudent[sid].sort((a, b) => (a.line.date + (a.line.time || "")).localeCompare(b.line.date + (b.line.time || "")));
      const last = xs[xs.length - 1]; if (same(last)) return;
      let i = xs.length - 1; while (i > 0 && !same(xs[i - 1])) i--; // start of the current run of differences
      const term = termOf(last.line.label) || last.line.term;
      const admin = `${term ? "term " + term + ", " : ""}lesson ${last.line.counter} of ${last.line.pkgSize}`;
      const stu = students.find(s => s.id === sid) || {}, name = stu.name || sid, per = last.line.pkgSize, n = +last.lesson.number;
      // Your package can span several of admin's terms (e.g. 40 lessons = 2 terms of 20): say it in admin's terms
      const inTerms = n && per && +stu.pkgSize > per && +stu.pkgSize % per === 0
        ? `term ${Math.ceil(n / per)}, lesson ${n - (Math.ceil(n / per) - 1) * per} of ${per}` : `lesson ${n}${stu.pkgSize ? " of " + stu.pkgSize : ""}`;
      const mine = last.lesson.kind !== "class" ? `a ${last.lesson.kind === "demo" ? "trial" : last.lesson.kind === "noshow" ? "no-show" : last.lesson.kind} (no lesson number)`
        : last.lesson.number == null || last.lesson.number === "" ? "no lesson number" : inTerms;
      const day = d => `${+d.slice(8)} ${MONTHS[+d.slice(5, 7) - 1].slice(0, 3)}`;
      out.push({ sev: "count", key: `N:${sid}|${last.line.date}|${last.line.counter}`, date: last.line.date, studentId: sid, lessonId: last.lesson.id,
        admin: { counter: last.line.counter, pkgSize: last.line.pkgSize, term }, mine: last.lesson.number, adminText: admin, mineText: mine,
        text: `${name}: admin says ${admin}; your log says ${mine}` + (i < xs.length - 1 ? ` (different since ${day(xs[i].line.date)})` : "") });
    });
    return out.sort((a, b) => a.text.localeCompare(b.text));
  }
  // Problems that change what you're paid. Email cosmetics and lesson counters are left out on purpose.
  // Identifies a weekly-email line, so a manual override stays attached to it
  const lineKey = l => `${l.number || ""}|${l.date || ""}|${l.time || ""}|${l.code || ""}`;
  function moneyIssues(p, students, lessons) {
    const out = [], ic = internalChecks(p), m = matchStatement(p, students, lessons);
    ic.issues.filter(i => i.sev === "bad").forEach(i => out.push({ sev: "bad", key: "C:" + i.text, text: i.text }));
    m.rows.forEach(r => {
      const who = (r.student && r.student.name) || r.line.label.replace(/Lesson\(\d+\)-\d+\s*/, "").replace(/\b(IE\d+|T\d+)\b/, "").trim().slice(0, 40);
      // A €0 line (cancelled or moved, paid nothing) that isn't in your log changes nothing: not worth a look
      if (r.status === "extra" && cents(r.line.subtotal) === 0) return;
      // A €0 line matched to a class you logged as taught: admin says it didn't happen
      if (r.lesson && cents(r.line.subtotal) === 0 && cents(amountOf(r.lesson)) > 0) {
        const why = /cancel/i.test(r.line.label) ? "cancelled" : /chang|resched|move/i.test(r.line.label) ? "moved" : "not taught";
        out.push({ sev: "bad", key: "L:" + lineKey(r.line), date: r.line.date, line: r.line, matched: true, amount: -amountOf(r.lesson),
          text: `${who}: admin marked this class as ${why} ("${r.line.label}") and paid €0, but you logged it as taught (${r.lesson.hours} h, €${amountOf(r.lesson).toFixed(2)}). If it did happen, you're owed it.` });
        return;
      }
      if (r.status === "extra") out.push({ sev: "warn", key: "L:" + lineKey(r.line), date: r.line.date, text: /cancel/i.test(r.line.label)
        ? `Admin marked ${who}'s ${r.line.time || ""} class "${r.line.label}" as cancelled but still paid it (€${r.line.subtotal.toFixed(2)}, ${r.line.hours} h). If it was rescheduled, it shouldn't be paid twice.`
        : `Admin paid ${who} (€${r.line.subtotal.toFixed(2)}, ${r.line.hours} h × €${r.line.rate}${r.line.code ? ", code " + r.line.code : ""}) but it isn't in your lessons`, amount: r.line.subtotal, line: r.line, studentId: r.student ? r.student.id : "" });
      r.diffs.filter(d => d.sev === "bad").forEach(d => out.push({ sev: "bad", key: "L:" + lineKey(r.line), date: r.line.date, line: r.line, matched: true, text: `${who}: ${d.text}` }));
    });
    const nm = l => ((students.find(s => s.id === l.studentId) || {}).name) || l.label || "A lesson";
    m.missing.forEach(l => out.push({ sev: "bad", key: "M:" + l.id, date: l.date, lessonId: l.id, text: `${nm(l)} isn't on admin's list (€${amountOf(l).toFixed(2)})`, amount: -amountOf(l) }));
    return out;
  }

  // ---- Stats ----
  // Which bar a piece of work goes in: Maths, Applied Maths, or other work (trials, meetings, reports…)
  const WORK_KINDS = ["demo", "meeting", "reports", "prep", "other"];
  const groupOf = (l, s) => !s || WORK_KINDS.includes(l.kind) ? "other" : /applied/i.test(s.subject || "") ? "applied" : "maths";
  const GROUPS = ["applied", "maths", "other"]; // bottom to top in the stacked bars
  // Totals per bucket (a week's Monday, or a month "2026-11"): what you taught, split Maths / Applied / other work,
  // plus what's booked and estimated. Cancelled classes don't count; no-shows do (you're paid for them).
  function series(lessons, students, future, keys, keyOf, sid) {
    const byId = {}, out = {}, z = () => ({ h: 0, eur: 0 }); students.forEach(s => byId[s.id] = s);
    keys.forEach(k => out[k] = { key: k, h: 0, eur: 0, g: { maths: z(), applied: z(), other: z() }, taught: z(), teach: z(), work: z(), items: [] });
    const add = (b, h, e) => { b.h = round2(b.h + h); b.eur = round2(b.eur + e); };
    lessons.forEach(l => {
      if (l.kind === "cancelled" || !l.date || (sid && l.studentId !== sid)) return;
      const b = out[keyOf(l.date)]; if (!b) return;
      const h = +l.hours || 0, e = amountOf(l);
      add(b.g[groupOf(l, byId[l.studentId])], h, e); add(b.taught, h, e); add(b, h, e); b.items.push({ ...l, from: "taught" });
    });
    (future || []).forEach(i => {
      if (sid && i.studentId !== sid) return;
      const b = out[keyOf(i.date)]; if (!b) return;
      const h = +i.hours || 0; add(b[i.from], h, i.amount); add(b, h, i.amount); b.items.push(i);
    });
    return keys.map(k => out[k]);
  }
  const weekKeys = (from, to) => { const k = []; for (let d = mondayOf(from); d <= to; d = addDays(d, 7)) k.push(d); return k; };
  const monthKeys = (from, to) => { const k = []; let [y, m] = from.split("-").map(Number); while (`${y}-${pad(m)}` <= to.slice(0, 7)) { k.push(`${y}-${pad(m)}`); if (++m > 12) { m = 1; y++; } } return k; };
  // The usual gap between a student's classes: the median of the gaps between their recent class dates (default a week)
  function typicalGap(dates) {
    const d = [...new Set(dates)].sort().slice(-7), gaps = [];
    for (let i = 1; i < d.length; i++) gaps.push(Math.round((parseISO(d[i]) - parseISO(d[i - 1])) / 864e5));
    if (!gaps.length) return 7;
    gaps.sort((a, b) => a - b); const m = gaps.length % 2 ? gaps[(gaps.length - 1) / 2] : Math.round((gaps[gaps.length / 2 - 1] + gaps[gaps.length / 2]) / 2);
    return Math.min(14, Math.max(2, m));
  }
  // Lessons left in a package that aren't in the calendar yet, on the student's usual gap after their last one (never before tomorrow)
  function restOfPackage(o) {
    const out = []; if (!(o.count > 0) || !o.after) return out;
    let d = o.after;
    while (out.length < o.count) { d = addDays(d, o.gap); if (d > o.today) out.push({ studentId: o.studentId, date: d, hours: o.hours, rate: o.rate, amount: round2(o.hours * o.rate), from: "teach" }); }
    return out;
  }
  // Money still to come, grouped by the payday it lands on: taught but not paid, booked in the calendar, estimated
  function byPayday(items) {
    const m = {};
    items.forEach(i => {
      const per = i.due ? null : periodFor(i.date), due = i.due || per.due;
      const p = m[due] = m[due] || { due, name: i.pname || per.name, taught: 0, teach: 0, work: 0, items: [] };
      p[i.from] = round2(p[i.from] + i.amount); p.items.push(i);
    });
    return Object.values(m).sort((a, b) => a.due.localeCompare(b.due)).map(p => ({ ...p, total: round2(p.taught + p.teach + p.work) }));
  }
  // A round top for a chart axis, and the steps up to it
  function niceScale(max, steps = 4) {
    if (!(max > 0)) return { top: steps, ticks: [...Array(steps + 1).keys()] };
    const raw = max / steps, mag = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / mag;
    const step = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * mag;
    const n = Math.ceil(max / step - 1e-9); return { top: round2(step * n), ticks: [...Array(n + 1).keys()].map(i => round2(i * step)) };
  }

  return { iso, parseISO, addDays, weekday, mondayOf, dmyToISO, round2, cents, amountOf, fifteenthAfter, parseWeekly, internalChecks, matchStatement, parsePayslip, parsePeriod, periodFor, periodOfMonth, nextPeriod, buildPeriods, periodName, moneyIssues, countIssues, lineKey, normCode, codesOf, nameWords, PAID_KINDS, MONTHS, groupOf, GROUPS, series, weekKeys, monthKeys, typicalGap, restOfPackage, byPayday, niceScale };
})();
if (typeof module !== "undefined") module.exports = L;
