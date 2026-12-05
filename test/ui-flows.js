// Walks through real situations in the browser and checks what SideQuest shows and sends.
// Invented demo data, pretend server (see ui-fixture.js). Run: node test/ui-flows.js   (needs Playwright)
const { chromium } = require("playwright");
const assert = require("assert");
const { page0 } = require("./ui-fixture.js");
const T = s => console.log("✓ " + s);

(async () => {
  const b = await chromium.launch(), ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
  const open = async view => {
    const pg = await ctx.newPage(), errs = [];
    pg.on("pageerror", e => errs.push(e.message));
    await pg.clock.setFixedTime(new Date("2026-11-06T15:00:00Z")); // the demo data's "now"
    await pg.goto("file://" + page0); await pg.waitForSelector("nav"); await pg.waitForTimeout(100);
    if (view) { await pg.click(`nav >> text=${view}`); await pg.waitForTimeout(250); }
    pg.errs = errs; return pg;
  };
  const calls = (pg, name) => pg.evaluate(n => window.calls.filter(c => c[0] === n).map(c => c.slice(1)), name);
  const toastText = pg => pg.locator("#toast, .toast").last().innerText().catch(() => "");
  try {
    // 1) A new student's first class in the calendar (IE901 - Orla G11): shown as "looks like a class", fixable in two clicks
    let pg = await open("Calendar");
    const unk = pg.locator(".ev.unk", { hasText: "IE901" });
    assert.strictEqual(await unk.count(), 1, "the IE901 event is highlighted"); assert.match(await unk.innerText(), /Not linked/);
    await unk.click(); await pg.waitForSelector("dialog[open] .tagopts");
    await pg.click("dialog[open] [data-act=tagnew]"); await pg.waitForTimeout(150);
    assert.strictEqual(await pg.inputValue("#s_n"), "Orla"); assert.strictEqual(await pg.inputValue("#s_c"), "IE901"); assert.strictEqual(await pg.inputValue("#s_sub"), "G11 Maths");
    await pg.fill("#s_p", "10"); await pg.click("dialog[open] [data-act=savestu]"); await pg.waitForTimeout(300);
    const st = (await calls(pg, "api_save")).find(c => c[0] === "students"), tg = (await calls(pg, "api_tagEvent"))[0];
    assert.ok(st && tg, "student saved, then the event linked"); assert.strictEqual(tg[0].tag, "student"); assert.strictEqual(tg[0].studentId, st[1]); assert.strictEqual(tg[0].series, "unk1");
    T("unknown class (IE901 - Orla G11) → Add student, pre-filled from the title (Orla, IE901, G11 Maths) → the event is linked to her");
    await pg.close();

    pg = await open("Calendar"); // cancelling "new student" must not link the next, unrelated student to that event
    await pg.locator(".ev.unk").first().click(); await pg.waitForSelector("dialog[open] .tagopts");
    await pg.click("dialog[open] [data-act=tagnew]"); await pg.waitForTimeout(100); await pg.keyboard.press("Escape"); await pg.waitForTimeout(100);
    await pg.click("nav >> text=Students"); await pg.waitForTimeout(150); await pg.click("[data-act=newstu]"); await pg.waitForTimeout(100);
    await pg.fill("#s_n", "Someone Else"); await pg.click("dialog[open] [data-act=savestu]"); await pg.waitForTimeout(250);
    assert.strictEqual((await calls(pg, "api_tagEvent")).length, 0); T("cancelling \"new student\" from an event doesn't link the next student you add");
    await pg.close();

    pg = await open("Calendar");
    await pg.locator(".ev.unk").first().click(); await pg.waitForSelector("dialog[open] .tagopts");
    await pg.click("dialog[open] [data-act=tagset][data-tag=student]"); await pg.waitForTimeout(100);
    assert.match(await toastText(pg), /Choose the student/);
    await pg.selectOption("#tg_s", { index: 1 }); await pg.click("dialog[open] [data-act=tagset][data-tag=student]"); await pg.waitForTimeout(250);
    assert.ok((await calls(pg, "api_tagEvent"))[0][0].studentId); T("…or link it to a student you already have (asks you to pick one first)");
    await pg.close();

    for (const [tag, what] of [["demo", "a trial"], ["meeting", "a meeting"], ["ignore", "not teaching"]]) {
      pg = await open("Calendar"); await pg.locator(".ev.other", { hasText: "Lunch" }).first().click(); await pg.waitForSelector("dialog[open] .tagopts");
      await pg.click(`dialog[open] [data-act=tagset][data-tag=${tag}]`); await pg.waitForTimeout(250);
      assert.strictEqual((await calls(pg, "api_tagEvent"))[0][0].tag, tag); await pg.close();
    }
    T("any grey event can be marked as a trial, a meeting or not teaching");
    pg = await open("Calendar"); await pg.locator(".ev.other", { hasText: "Gym" }).first().click(); await pg.waitForSelector("dialog[open] .tagopts");
    await pg.click("dialog[open] [data-act=tagset][data-tag='']"); await pg.waitForTimeout(250);
    assert.strictEqual((await calls(pg, "api_tagEvent"))[0][0].tag, ""); T("an event you tagged before shows \"Forget what I said\"");
    await pg.close();

    pg = await open(); const todo = pg.locator("[data-act=todo][data-t=tagev]");
    assert.strictEqual(await todo.count(), 1); await todo.click(); await pg.waitForSelector("dialog[open] .tagopts");
    assert.match(await pg.locator("dialog[open] h2").innerText(), /IE901/); T("Home lists \"IE901 - Orla G11 isn't linked to a student\" as a to-do that opens the same choice");
    await pg.close();

    // 2) Adding something in the future from SideQuest
    pg = await open("Calendar");
    await pg.click("[data-act=addev]"); await pg.waitForSelector("dialog[open] #ae_d");
    await pg.click("dialog[open] [data-act=addevsave]"); await pg.waitForTimeout(100);
    assert.match(await toastText(pg), /Choose the student/); T("+ Add to calendar: a class needs a student");
    await pg.selectOption("#ae_s", { index: 1 }); await pg.fill("#ae_d", "2026-11-01"); await pg.click("dialog[open] [data-act=addevsave]"); await pg.waitForTimeout(100);
    assert.match(await toastText(pg), /passed/);
    await pg.fill("#ae_d", "2026-11-06"); await pg.fill("#ae_t", "09:00"); await pg.click("dialog[open] [data-act=addevsave]"); await pg.waitForTimeout(100);
    assert.match(await toastText(pg), /passed/); assert.strictEqual((await calls(pg, "api_addEvent")).length, 0);
    T("…a date or time that has passed (even earlier today) is refused, pointing to Log past work");
    await pg.fill("#ae_d", "2026-11-20"); await pg.fill("#ae_t", "17:00"); await pg.click("dialog[open] [data-act=addevsave]"); await pg.waitForTimeout(300);
    let add = (await calls(pg, "api_addEvent"))[0][0];
    assert.strictEqual(add.type, "class"); assert.ok(add.studentId); assert.strictEqual(add.date, "2026-11-20"); assert.strictEqual(add.time, "17:00");
    assert.ok(!(await pg.locator("dialog[open]").count()), "dialog closes"); T("…a future class goes to Google Calendar with the right student, date and time");
    await pg.click("[data-act=addev]"); await pg.waitForSelector("dialog[open]"); await pg.click("dialog[open] [data-act=addevtype][data-k=demo]"); await pg.waitForTimeout(100);
    assert.strictEqual(await pg.inputValue("#ae_m"), "30"); await pg.fill("#ae_name", "Orla"); await pg.fill("#ae_d", "2026-11-28"); await pg.fill("#ae_t", "11:00");
    await pg.click("dialog[open] [data-act=addevsave]"); await pg.waitForTimeout(300);
    add = (await calls(pg, "api_addEvent"))[1][0]; assert.strictEqual(add.type, "demo"); assert.strictEqual(add.name, "Orla"); assert.strictEqual(add.minutes, 30);
    T("…a trial for someone who isn't a student yet: 30 minutes by default, sent with their name");
    await pg.close();

    // 3) A class you wrote notes for whose event was deleted: clearly marked, not "needs notes"
    pg = await open("Calendar");
    const gone = pg.locator(".ev.gone"); assert.strictEqual(await gone.count(), 1); assert.match(await gone.innerText(), /Not in your calendar/);
    await gone.click(); await pg.waitForSelector("dialog[open]");
    assert.match(await pg.locator("dialog[open]").innerText(), /no longer in your calendar/); assert.ok(await pg.locator("dialog[open] [data-act=orphankeep]").count());
    T("a written-up class whose event you deleted shows as \"Not in your calendar now\" and asks Keep or Delete");
    await pg.close();

    // Deleting a class that came from the calendar: remembered, so it doesn't come back
    pg = await open("Calendar"); await pg.locator(".ev.cw", { hasText: "Paren" }).first().click(); await pg.waitForSelector("dialog[open]");
    await pg.click("dialog[open] [data-act=dellesson]"); await pg.waitForTimeout(80); await pg.click("dialog[open] [data-act=dellesson]"); await pg.waitForTimeout(300);
    const dl = await calls(pg, "api_deleteLesson"); assert.strictEqual(dl.length, 1); assert.match(await toastText(pg), /won't come back/);
    T("deleting a class that came from the calendar asks to confirm, then is remembered so the next sync doesn't bring it back");
    await pg.close();

    // A student's trial/meeting logged from the calendar: can be changed to a class (two ways), and stays linked to the student
    pg = await open("Calendar"); await pg.locator(".ev.cw", { hasText: "Paren" }).first().click(); await pg.waitForSelector("dialog[open]");
    assert.ok(await pg.locator("dialog[open] #p_kind").count(), "opens in the trial/meeting view, not the class view");
    assert.match(await pg.locator("dialog[open] .eyebrow").innerText(), /Sadhbh/i);
    const link = pg.locator("dialog[open] [data-act=tagev]"); assert.strictEqual(await link.count(), 1);
    await link.click(); await pg.waitForSelector("dialog[open] .tagopts"); T("a student's meeting or trial opens in its own view, with \"Change what this event is\"");
    await pg.close();
    pg = await open("Calendar"); await pg.locator(".ev.cw", { hasText: "Paren" }).first().click(); await pg.waitForSelector("dialog[open] #p_kind");
    await pg.selectOption("#p_kind", "class"); await pg.click("dialog[open] [data-act=savelesson]"); await pg.waitForTimeout(300);
    const saved = (await calls(pg, "api_save")).find(c => c[0] === "lessons")[2], tag = (await calls(pg, "api_tagEvent"))[0];
    assert.strictEqual(saved.kind, "class"); assert.strictEqual(saved.studentId, "sadhbh", "still linked to the student"); assert.ok(+saved.number > 0, "gets a lesson number");
    assert.strictEqual(tag[0].tag, "student"); assert.strictEqual(tag[0].series, "pm1"); assert.strictEqual(tag[0].studentId, "sadhbh");
    T("…or Type → Taught class: it becomes a numbered lesson, stays with the student, and the event (and its repeats) is updated to match");
    await pg.close();

    // Skipping a future class still works
    pg = await open("Calendar"); await pg.click("[data-act=wk][data-n='7']"); await pg.waitForTimeout(250);
    const fut = pg.locator(".ev.plan", { hasText: "Darragh" }); await fut.first().click(); await pg.waitForSelector("dialog[open]");
    await pg.click("dialog[open] [data-act=skipopen]"); await pg.fill("#p_skip", "Away"); await pg.click("dialog[open] [data-act=skipsave]"); await pg.waitForTimeout(250);
    const sk = (await calls(pg, "api_save")).find(c => c[0] === "lessons")[2];
    assert.strictEqual(sk.kind, "cancelled"); assert.strictEqual(sk.number, null); assert.match(sk.notes, /Away/);
    T("skipping a future class saves it as cancelled with your reason and no lesson number");
    await pg.close();

    // Pay check: the cancelled-but-paid line explains itself and can be handled with an amount
    pg = await open(); await pg.click("button[data-act=issues]"); await pg.waitForSelector("dialog[open]");
    const li = pg.locator("dialog[open] li", { hasText: "cancelled" });
    assert.match(await li.innerText(), /still paid it/); await li.locator("[data-act=ovr]").click(); await pg.waitForSelector("#o_why");
    await pg.click("dialog[open] [data-act=ovrsave]"); await pg.waitForTimeout(100); assert.match(await toastText(pg), /reason/);
    await pg.fill("#o_why", "Rescheduled"); await pg.fill("#o_amt", "0"); await pg.click("dialog[open] [data-act=ovrsave]"); await pg.waitForTimeout(250);
    const ov = (await calls(pg, "api_save")).find(c => c[0] === "overrides")[2]; assert.strictEqual(ov.amount, 0); assert.strictEqual(ov.reason, "Rescheduled");
    T("a paid-but-cancelled line says so, needs a reason to handle, and saves the amount you set");
    await pg.close();

    // Stats: numbers add up, every chart follows the student you pick, taps show details
    pg = await open("Stats");
    const money = t => +t.replace(/[^\d.]/g, "");
    const kpi = async k => money(await pg.locator(".kpi", { hasText: k }).locator("b").innerText());
    const [kT, kB, kE] = [await kpi("not paid"), await kpi("Booked in calendar"), await kpi("Estimated")];
    const inAll = money((await pg.locator(".card", { hasText: "Money still to come" }).locator(".row-b .muted").first().innerText()).split("·")[1]);
    assert.ok(Math.abs(kT + kB + kE - inAll) < 0.01, `${kT}+${kB}+${kE} = ${inAll}`);
    const exp = await pg.evaluate(() => { const r = { trial: 35, other: 20, class: 35 }; let b = 0; CAL.planned.filter(p => !p.lessonId && p.date >= TODAY).forEach(p => b += p.hours * (p.kind === "demo" ? 35 : p.kind ? 20 : 35)); return Math.round(b * 100) / 100; });
    assert.strictEqual(kB, exp); T(`stats: taught-not-paid + booked + estimated = the "in all" total (€${inAll}); booked = your calendar's future classes × rate (€${exp})`);
    const payTot = await pg.evaluate(() => [...document.querySelectorAll("[data-act=dashpay]")].length);
    for (let i = 0; i < payTot; i++) {
      await pg.locator("[data-act=dashpay]").nth(i).click(); await pg.waitForTimeout(80);
      const head = money((await pg.locator(".dsel b").first().innerText()).split("·").pop());
      const rows = await pg.locator(".dsel li .num").allInnerTexts();
      assert.ok(Math.abs(rows.reduce((a, t) => a + money(t), 0) - head) < 0.01, "a payday's students add up to its total");
    }
    T(`stats: each of the ${payTot} paydays splits into students that add up to its total`);
    // A week: tap the last bar, its classes match the log
    await pg.locator("[data-act=dashwk]").last().click(); await pg.waitForTimeout(80);
    const wkK = await pg.locator("[data-act=dashwk].on").getAttribute("data-k");
    const wkExp = await pg.evaluate(ws => { const we = L.addDays(ws, 6); const ls = S.lessons.filter(l => l.date >= ws && l.date <= we && l.kind !== "cancelled"); return [ls.length, ls.reduce((a, l) => a + L.amountOf(l), 0)]; }, wkK);
    assert.strictEqual(await pg.locator(".card", { hasText: "Taught each week" }).locator(".dsel li").count(), wkExp[0]);
    assert.match(await pg.locator(".card", { hasText: "Taught each week" }).locator(".dsel b").first().innerText(), new RegExp("€" + wkExp[1].toFixed(2)));
    T("stats: tapping a week lists exactly that week's logged work (skipped classes left out) with the right total");
    await pg.click("[data-act=dashunit][data-k=h]"); await pg.waitForTimeout(80);
    assert.match(await pg.locator(".card", { hasText: "Taught each week" }).locator(".gl span").last().innerText(), / h$/); T("stats: the Hours switch redraws the weekly bars in hours");
    // Pick one student
    const nDays = await pg.locator("[data-act=dashday]").count();
    await pg.click("[data-act=dashsid][data-sid=tom]"); await pg.waitForTimeout(100);
    assert.strictEqual(await pg.locator("[data-act=dashsid][data-sid=tom]").getAttribute("aria-pressed"), "true");
    assert.ok(await pg.locator("[data-act=dashday]").count() < nDays, "fewer days light up");
    await pg.locator("[data-act=dashwk]").last().click().catch(() => {}); await pg.waitForTimeout(80);
    const who = await pg.locator(".card", { hasText: "Taught each week" }).locator(".dsel li b").allInnerTexts();
    assert.ok(who.length && who.every(n => n === "Tom"), who.join());
    const tomEst = await kpi("Estimated");
    const tomExp = await pg.evaluate(() => { const s = stu("tom"), left = packageInfo(s).left, bk = CAL.planned.filter(p => p.studentId === "tom" && !p.lessonId && !p.kind && p.date >= TODAY).length; return Math.max(0, left - bk) * (+s.hours || 1) * 35; });
    assert.strictEqual(tomEst, tomExp); T(`stats: picking Tom filters every chart to Tom; his estimate = lessons left not booked × his class (€${tomExp})`);
    await pg.click("text=Show all students"); await pg.waitForTimeout(80);
    assert.strictEqual(await pg.locator("[data-act=dashsid][data-sid='']").getAttribute("aria-pressed"), "true"); T("stats: Show all students clears the filter");
    // A day, then open it in the calendar
    const d0 = await pg.locator("[data-act=dashday]").first().getAttribute("data-k");
    await pg.locator("[data-act=dashday]").first().click(); await pg.waitForTimeout(80);
    const dayN = await pg.evaluate(d => S.lessons.filter(l => l.date === d && l.kind !== "cancelled").length, d0);
    assert.strictEqual(await pg.locator(".card", { hasText: "Teaching calendar" }).locator(".dsel li").count(), dayN);
    await pg.locator(".card", { hasText: "Teaching calendar" }).locator("[data-act=dashcal]").click(); await pg.waitForTimeout(200);
    assert.strictEqual(await pg.evaluate(() => [view, weekStart].join()), ["lessons", await pg.evaluate(d => L.mondayOf(d), d0)].join());
    T("stats: tapping a day lists that day's classes; Open in Calendar goes to that week");
    // No calendar: still draws, says why
    await pg.evaluate(() => { CAL.error = "No access"; view = "stats"; render(); }); await pg.waitForTimeout(80);
    assert.match(await pg.locator(".kpi", { hasText: "Booked in calendar" }).innerText(), /not connected/); assert.strictEqual(await kpi("Estimated"), 0);
    T("stats: without calendar access nothing is guessed, and it says the calendar isn't connected");
    await pg.close();

    const errs = []; for (const p of ctx.pages()) errs.push(...p.errs);
    assert.strictEqual(errs.length, 0, errs.join("\n"));
    console.log("all browser flows pass");
  } catch (e) { console.error(e); process.exitCode = 1; }
  await b.close();
})();
