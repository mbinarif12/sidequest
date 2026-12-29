// Money scenarios: admin's weekly email lines against your log, for the situations that actually happen.
// Invented students only. Run: node test/money.test.js
const fs = require("fs"), vm = require("vm"), assert = require("assert"), path = require("path");
const T = s => console.log("✓ " + s);
const ctx = {}; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "src", "shared", "logic.js"), "utf8") + "\nthis.L = L;", ctx);
const L = ctx.L;
const week = { start: "2026-11-02", end: "2026-11-08" };
const stu = (id, name, code, subject = "G12 Maths") => ({ id, name, code, subject, active: true });
const les = (id, studentId, date, time, hours, extra = {}) => ({ id, studentId, date, time, hours, rate: 35, kind: "class", ...extra });
const line = (n, label, code, date, time, hours, rate = 35) => ({ row: n, number: n, label, course: `${code} x`, code, date, time, hours, rate, subtotal: L.round2(hours * rate) });
const issues = (lines, students, lessons) => L.moneyIssues({ week, lines, totalHours: lines.reduce((a, l) => a + l.hours, 0), totalAmount: lines.reduce((a, l) => a + l.subtotal, 0) }, students, lessons);

{ // Class and a parent meeting with the same student on the same day
  const S = [stu("fionn", "Fionn", "IE7702")];
  const Ls = [les("m", "fionn", "2026-11-07", "13:00", 0.25, { kind: "meeting", rate: 20 }), les("c", "fionn", "2026-11-07", "12:00", 1)];
  const lines = [line(1, "Lesson(20)-9", "IE7702", "2026-11-07", "12:00", 1), line(2, "Parent teacher meeting", "IE7702", "2026-11-07", "13:00", 0.25, 20)];
  const out = issues(lines, S, Ls);
  assert.strictEqual(out.length, 0, JSON.stringify(out));
  T("a class and a parent meeting with the same student on the same day each match their own line (no false hours problem)");
}
{ // Rescheduled: admin lists the cancelled original (paid) and the make-up
  const S = [stu("tom", "Tom", "IE880001", "G12 Applied Maths")];
  const Ls = [les("mu", "tom", "2026-11-08", "11:00", 1.5)];
  const lines = [line(1, "Lesson(14)-9 make up", "IE880001", "2026-11-08", "11:00", 1.5), line(3, "Lesson(14)-9 sc>4 cancelled", "IE880001", "2026-11-07", "13:30", 1.5)];
  const out = issues(lines, S, Ls);
  assert.strictEqual(out.length, 1); assert.strictEqual(out[0].sev, "warn"); assert.ok(out[0].key && /cancelled/.test(out[0].text));
  T("a rescheduled class: the make-up matches, the cancelled-but-paid line is one amber \"paid more\" item you can handle by hand");
}
{ // No-show paid at 0.25 h
  const S = [stu("rory", "Rory", "IE7701")];
  const Ls = [les("n", "rory", "2026-11-05", "18:00", 0.25, { kind: "noshow" })];
  assert.strictEqual(issues([line(1, "Lesson -3 no show", "IE7701", "2026-11-05", "18:00", 0.25)], S, Ls).length, 0);
  T("a no-show you logged at 0.25 h matches admin's 0.25 h line");
}
{ // A skipped (cancelled) class that admin rightly leaves out
  const S = [stu("niamh", "Niamh", "IE7703")];
  const Ls = [les("x", "niamh", "2026-11-06", "15:15", 1.5, { kind: "cancelled", notes: "Skipped: away" }), les("y", "niamh", "2026-11-03", "18:00", 1.5)];
  assert.strictEqual(issues([line(1, "Lesson(20)-11", "IE7703", "2026-11-03", "18:00", 1.5)], S, Ls).length, 0);
  T("a class you skipped isn't reported as missing from admin's email");
}
{ // A trial logged without a student, admin lists it under a new course code
  const S = [stu("rory", "Rory", "IE7701")];
  const Ls = [les("t", "", "2026-11-04", "17:00", 0.5, { kind: "demo", label: "Applied Maths Trial class" })];
  assert.strictEqual(issues([line(1, "Trial class", "IE0999", "2026-11-04", "17:00", 0.5)], S, Ls).length, 0);
  T("a trial logged with no student matches admin's line by date and length");
}
{ // Two classes with the same student on one day (e.g. 15:00 and 18:00), admin lists both
  const S = [stu("leah", "Leah", "IE0700")];
  const Ls = [les("a", "leah", "2026-11-04", "18:00", 1), les("b", "leah", "2026-11-04", "15:00", 1.5)];
  const lines = [line(1, "Lesson 3", "IE0700", "2026-11-04", "15:00", 1.5), line(2, "Lesson 4", "IE0700", "2026-11-04", "18:00", 1)];
  assert.strictEqual(issues(lines, S, Ls).length, 0);
  T("two classes with one student on the same day each match their own line (by time and length)");
}
{ // Admin forgot a class: that's the real problem
  const S = [stu("leah", "Leah", "IE0700")];
  const out = issues([], S, [les("a", "leah", "2026-11-04", "18:00", 1)]);
  assert.strictEqual(out.length, 1); assert.strictEqual(out[0].sev, "bad");
  T("a class admin left out is a red problem");
}
{ // Admin paid fewer hours than taught
  const S = [stu("leah", "Leah", "IE0700")];
  const out = issues([line(1, "Lesson 3", "IE0700", "2026-11-04", "18:00", 1)], S, [les("a", "leah", "2026-11-04", "18:00", 1.5)]);
  assert.strictEqual(out.length, 1); assert.strictEqual(out[0].sev, "bad"); assert.ok(/hours/.test(out[0].text));
  T("admin paying 1 h for a 1.5 h class is a red problem");
}
{ // Payslip reading for each real layout we've seen: refund month (net > gross)
  const p = L.parsePayslip("Gross Pay 747.50 TOTAL DEDS -188.48 NET PAY 935.98 PAYE PRSI USC -184.80 0.00 -3.68", null);
  assert.strictEqual(p.gross, 747.5); assert.strictEqual(p.net, 935.98); assert.strictEqual(p.paye, -184.8); assert.strictEqual(p.usc, -3.68);
  T("payslip with a tax refund: gross, net, PAYE and USC read correctly");
}
{ // Pay periods: classes after the period's last Sunday belong to the next payment
  assert.strictEqual(L.periodFor("2026-10-25").end, "2026-10-25"); assert.strictEqual(L.periodFor("2026-10-26").end, "2026-11-29");
  T("pay periods: Sun 25 Oct is October's last day, Mon 26 Oct starts November's period");
}
{ // A real case (invented names and codes): admin writes IE0901, you wrote IE901, and the code is typed into the student's name
  const S = [{ id: "orla", name: "IE901 Orla G11", subject: "Applied Maths", code: "", active: true }];
  const Ls = [les("o", "orla", "2026-11-07", "11:00", 1.5, { kind: "demo", label: "IE901 - Orla G11 - Applied Math" })];
  const out = issues([line(4, "Lesson(15)-1 IE0901 Orla G11 Applied Maths 1v1 Class", "IE0901", "2026-11-07", "11:00", 1.5)], S, Ls);
  assert.strictEqual(out.length, 0, JSON.stringify(out));
  T("admin's IE0901 matches your IE901 (leading zeros ignored), even when the code is typed into the student's name");
  assert.strictEqual(issues([line(4, "Lesson(15)-1 IE0901 Orla G11 Applied Maths 1v1 Class", "IE0901", "2026-11-07", "11:00", 1.5)], [{ id: "orla", name: "Orla", subject: "G11 Applied Maths", code: "IE901", active: true }], Ls).length, 0);
  T("…and the same with the code in its own field");
}
{ // A paid trial that never happened: flagged so you can tell admin
  const out = issues([line(1, "TA9901 G11 Maths Trial class(Teacher) Small Group", "", "2026-11-08", "12:00", 0.5)], [], []);
  assert.strictEqual(out.length, 1); assert.strictEqual(out[0].sev, "warn"); assert.ok(/isn't in your lessons/.test(out[0].text));
  const g = issues([line(1, "TA9901 G11 Maths Trial class(Teacher) Small Group", "", "2026-11-08", "12:00", 0.5)], [{ id: "g10", name: "G10 group", subject: "Applied Maths", code: "", active: true }], []);
  assert.ok(!g[0].studentId, "not pinned on a student called \"G10 group\" just because the line says \"Small Group\"");
  T("a trial admin paid that isn't in your log (e.g. cancelled last minute) is flagged for you to raise with admin");
}
{ // Lesson counts: admin's "Lesson(20)-n" against your numbers
  const S = [stu("ciara", "Ciara", "IE7801"), stu("dan", "Dan", "IE7802")];
  const wk = (start, lines) => ({ week: { start, end: L.addDays(start, 6) }, lines, totalHours: 0, totalAmount: 0 });
  const cl = (n, code, date, ctr, pre = "") => ({ ...line(n, `${pre}Lesson(20)-${ctr} ${code} x 1v1 Class`, code, date, "18:00", 1), counter: ctr, pkgSize: 20 });
  const Ls = [les("a1", "ciara", "2026-11-03", "18:00", 1, { number: 15 }), les("a2", "ciara", "2026-11-10", "18:00", 1, { number: 16 }), les("a3", "ciara", "2026-11-17", "18:00", 1, { number: 17 }),
    les("b1", "dan", "2026-11-03", "18:00", 1, { number: 4 }), les("b2", "dan", "2026-11-10", "18:00", 1, { number: 5 })];
  const sts = [wk("2026-11-02", [cl(1, "IE7801", "2026-11-03", 12), cl(2, "IE7802", "2026-11-04".replace("04", "03"), 4)]),
    wk("2026-11-09", [cl(1, "IE7801", "2026-11-10", 13), cl(2, "IE7802", "2026-11-10", 5)]),
    wk("2026-11-16", [cl(1, "IE7801", "2026-11-17", 1, "T2 ")])];
  const out = L.countIssues(sts, S, Ls);
  assert.strictEqual(out.length, 1, JSON.stringify(out)); assert.strictEqual(out[0].sev, "count");
  assert.ok(/Ciara: admin says term 2, lesson 1 of 20; your log says lesson 17 \(different since 3 Nov\)/.test(out[0].text), out[0].text);
  T("lesson counts: admin restarting at \"T2 lesson 1\" while you're on lesson 17 is flagged, with how long they've differed; a student whose counts match isn't");
  const iss = issues([cl(1, "IE7801", "2026-11-03", 12)].map(l => ({ ...l, date: "2026-11-03" })), S, Ls.slice(0, 1));
  assert.strictEqual(iss.length, 0); T("…and a different lesson count is never a pay problem");
}
{ // Admin lists cancelled classes at €0
  const S = [stu("fionn", "Fionn", "IE7702"), stu("orla", "Orla", "IE7703")];
  const z = (n, label, code, date) => ({ ...line(n, label, code, date, "18:00", 0), hours: 0, subtotal: 0 });
  assert.strictEqual(issues([z(1, "Lesson -9SC>4h cancelled IE7702 Fionn", "IE7702", "2026-11-03"), z(2, "Lesson(15)-5TC>4h cancelled IE7703 Orla", "IE7703", "2026-11-07")], S, []).length, 0);
  T("a cancelled class admin lists at €0 that isn't in your log is not a \"paid more\" item");
  const skipped = [les("x", "fionn", "2026-11-03", "18:00", 1, { kind: "cancelled", notes: "Skipped: away" })];
  assert.strictEqual(issues([z(1, "Lesson -9SC>4h cancelled IE7702 Fionn", "IE7702", "2026-11-03")], S, skipped).length, 0);
  T("…nor when you marked that class cancelled too");
  const taught = [les("t", "orla", "2026-11-05", "18:00", 1.5)];
  const out = issues([z(1, "T2 Lesson(20)-4changed IE7703 Orla", "IE7703", "2026-11-05")], S, taught);
  assert.strictEqual(out.length, 1); assert.strictEqual(out[0].sev, "bad"); assert.ok(/marked this class as moved .* paid €0, but you logged it as taught \(1.5 h, €52.50\)/.test(out[0].text), out[0].text);
  T("a class admin marked moved/cancelled at €0 but you logged as taught is a red problem, saying exactly that");
  const both = [z(1, "Lesson(20)-15SC>4h cancelled IE7702 Fionn", "IE7702", "2026-11-04"), line(2, "Lesson(20)-14 IE7702 Fionn", "IE7702", "2026-11-04", "18:00", 1)];
  assert.strictEqual(issues(both, S, [les("c", "fionn", "2026-11-04", "18:00", 1)]).length, 0);
  T("…and a €0 cancelled line never takes the place of the paid line for the same day");
}
console.log("all money scenarios pass");
