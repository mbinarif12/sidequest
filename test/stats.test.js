// Stats page numbers: weekly totals, the usual gap between classes, estimates for the rest of a package, money by payday.
// Invented students only. Run: node test/stats.test.js
const fs = require("fs"), vm = require("vm"), assert = require("assert"), path = require("path");
const T = s => console.log("✓ " + s);
const ctx = {}; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "src", "shared", "logic.js"), "utf8") + "\nthis.L = L;", ctx);
const L = ctx.L, J = x => JSON.parse(JSON.stringify(x));
const S = [{ id: "kai", name: "Kai", subject: "G12 Maths (H)" }, { id: "ella", name: "Ella", subject: "G12 Applied Maths (H)" }];
const les = (id, studentId, date, hours, kind = "class") => ({ id, studentId, date, hours, rate: 35, kind });

{ // Totals per week and per month
  const ls = [les("a", "kai", "2026-11-02", 1.5), les("b", "ella", "2026-11-03", 1), les("c", "kai", "2026-11-04", 1.5, "cancelled"),
    les("d", "kai", "2026-11-05", 0.25, "noshow"), { ...les("e", "kai", "2026-11-06", 0.25, "meeting"), rate: 20 }, les("f", "", "2026-11-08", 0.5, "demo"),
    les("g", "kai", "2026-11-09", 1), les("h", "kai", "2026-10-26", 1)];
  const fut = [{ studentId: "kai", date: "2026-11-12", hours: 1.5, amount: 52.5, from: "booked" }, { studentId: "ella", date: "2026-11-30", hours: 1, amount: 35, from: "est" }];
  const keys = J(L.weekKeys("2026-11-04", "2026-11-12")); assert.deepStrictEqual(keys, ["2026-11-02", "2026-11-09"]);
  const w = J(L.series(ls, S, fut, keys, L.mondayOf, ""));
  assert.deepStrictEqual(w[0].g.maths, { h: 1.75, eur: 61.25 }); assert.deepStrictEqual(w[0].g.applied, { h: 1, eur: 35 }); assert.deepStrictEqual(w[0].g.other, { h: 0.75, eur: 22.5 });
  assert.strictEqual(w[0].h, 3.5); assert.strictEqual(w[0].eur, 118.75); assert.deepStrictEqual(w[0].booked, { h: 0, eur: 0 });
  assert.deepStrictEqual(w[1].taught, { h: 1, eur: 35 }); assert.deepStrictEqual(w[1].booked, { h: 1.5, eur: 52.5 }); assert.strictEqual(w[1].eur, 87.5);
  T("weekly: Maths / Applied / other work split, a skipped class counts nothing, a no-show counts (you're paid), Sunday is in its week; a week can mix taught and booked");
  const k = J(L.series(ls, S, fut, keys, L.mondayOf, "kai"))[0];
  assert.strictEqual(k.h, 2); assert.strictEqual(k.g.applied.h, 0); assert.strictEqual(k.items.length, 3);
  T("…picking one student shows only their classes, meetings and bookings");
  const mk = J(L.monthKeys("2026-10-26", "2027-01-05")); assert.deepStrictEqual(mk, ["2026-10", "2026-11", "2026-12", "2027-01"]);
  const m = J(L.series(ls, S, fut, mk, d => d.slice(0, 7), ""));
  assert.strictEqual(m[0].eur, 35); assert.strictEqual(m[1].taught.eur, 153.75); assert.strictEqual(m[1].booked.eur, 52.5); assert.strictEqual(m[1].est.eur, 35); assert.strictEqual(m[2].eur, 0);
  T("monthly: each month's taught, booked and estimated money, across the new year");
}
{ // The usual gap
  assert.strictEqual(L.typicalGap(["2026-10-06", "2026-10-13", "2026-10-20", "2026-10-27"]), 7);
  assert.strictEqual(L.typicalGap(["2026-10-06", "2026-10-09", "2026-10-13", "2026-10-16", "2026-10-20"]), 4); // Tue+Fri: gaps 3,4,3,4 → 4
  assert.strictEqual(L.typicalGap(["2026-10-06"]), 7); assert.strictEqual(L.typicalGap([]), 7);
  assert.strictEqual(L.typicalGap(["2026-06-01", "2026-09-01", "2026-12-01"]), 14);
  assert.strictEqual(L.typicalGap(["2026-10-06", "2026-10-13", "2026-10-13", "2026-10-20", "2026-11-17"]), 7); // a one-off break doesn't change the usual gap
  T("usual gap: weekly is 7 days, twice a week about 4, one class or none means weekly, long breaks are capped at 2 weeks, one missed week doesn't change it");
}
{ // Estimates for the rest of a package
  const e = J(L.estimateRest({ studentId: "kai", after: "2026-11-10", gap: 7, count: 3, hours: 1.5, rate: 35, today: "2026-11-06" }));
  assert.deepStrictEqual(e.map(x => x.date), ["2026-11-17", "2026-11-24", "2026-12-01"]); assert.ok(e.every(x => x.amount === 52.5 && x.from === "est"));
  const late = J(L.estimateRest({ studentId: "kai", after: "2026-10-20", gap: 7, count: 2, hours: 1, rate: 35, today: "2026-11-06" }));
  assert.deepStrictEqual(late.map(x => x.date), ["2026-11-10", "2026-11-17"]);
  assert.strictEqual(L.estimateRest({ studentId: "kai", after: "2026-11-10", gap: 7, count: 0, hours: 1, rate: 35, today: "2026-11-06" }).length, 0);
  T("estimates: the lessons left go on at the usual gap after the last booked class, never in the past, none when the package is booked out");
}
{ // Money by payday
  const items = [{ date: "2026-11-04", amount: 35, from: "taught", due: "2026-12-15", pname: "November" }, { date: "2026-11-29", amount: 52.5, from: "booked" },
    { date: "2026-11-30", amount: 52.5, from: "est" }, { date: "2026-12-27", amount: 10, from: "est" }, { date: "2026-12-28", amount: 20, from: "est" }];
  const p = J(L.byPayday(items));
  assert.deepStrictEqual(p.map(x => [x.due, x.name, x.taught, x.booked, x.est, x.total]), [["2026-12-15", "November", 35, 52.5, 0, 87.5], ["2027-01-15", "December", 0, 0, 62.5, 62.5], ["2027-02-15", "January", 0, 0, 20, 20]]);
  T("money by payday: Sun 29 Nov is paid with November (15 Dec), Mon 30 Nov with December (15 Jan); the last Sunday of December closes December");
}
{ // Axis
  assert.deepStrictEqual(J(L.niceScale(173)), { top: 200, ticks: [0, 50, 100, 150, 200] });
  assert.deepStrictEqual(J(L.niceScale(7.5)).top, 8); assert.strictEqual(J(L.niceScale(0)).top, 4);
  T("chart axis: rounded tops (€173 → €200 in steps of 50), an empty chart still draws");
}
console.log("all stats scenarios pass");
