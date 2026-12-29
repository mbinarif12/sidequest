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
    // Email admin about that week: your note goes in, nothing is sent without a second click, the text you edit is what's sent
    await pg.waitForSelector("dialog[open] .grp"); // the pay check is open again after saving
    await pg.locator("dialog[open] .grp", { hasText: "Rescheduled" }).locator("[data-act=draft]").click(); await pg.waitForSelector("#dtext");
    assert.match(await pg.inputValue("#dtext"), /my note: Rescheduled; should count as €0\.00/);
    await pg.waitForSelector("dialog[open] [data-act=mailask]:not([disabled])"); assert.match(await pg.locator("#dinfo").innerText(), /Reply all.*admin@example\.com>, office@example\.com/s);
    await pg.fill("#dtext", "Hi,\n\nJust this one thing.\n\nThanks");
    await pg.click("dialog[open] [data-act=mailask]"); await pg.waitForTimeout(80);
    assert.strictEqual((await calls(pg, "api_emailAdmin")).length, 0, "Send alone doesn't send"); assert.match(await pg.locator("#dacts").innerText(), /Send this to Admin <admin@example\.com>, office@example\.com\?/);
    await pg.click("dialog[open] [data-act=mailno]"); await pg.waitForTimeout(80);
    assert.strictEqual(await pg.inputValue("#dtext"), "Hi,\n\nJust this one thing.\n\nThanks"); assert.strictEqual((await calls(pg, "api_emailAdmin")).length, 0);
    await pg.waitForSelector("dialog[open] [data-act=mailask]:not([disabled])"); await pg.click("dialog[open] [data-act=mailask]"); await pg.click("dialog[open] [data-act=mailgo][data-k=send]"); await pg.waitForTimeout(250);
    const em = (await calls(pg, "api_emailAdmin"))[0]; assert.strictEqual(em[1], "Hi,\n\nJust this one thing.\n\nThanks"); assert.strictEqual(em[2], "send"); assert.strictEqual(em[4], true); assert.ok(em[3].length >= 1);
    assert.match(await toastText(pg), /Sent to/); assert.match(await pg.locator("dialog[open] .grp", { hasText: "Rescheduled" }).innerText(), /Emailed 6 Nov[\s\S]*emailed 6 Nov/);
    T("email admin: your notes go in the draft, Send asks once more (Cancel keeps your edits), and exactly the edited text is sent as reply all; the week and item are marked emailed");
    await pg.locator("dialog[open] .grp", { hasText: "Rescheduled" }).locator("[data-act=draft]").click(); await pg.waitForSelector("dialog[open] [data-act=mailgo][data-k=draft]:not([disabled])");
    await pg.click("dialog[open] [data-act=mailgo][data-k=draft]"); await pg.waitForTimeout(250);
    assert.strictEqual((await calls(pg, "api_emailAdmin"))[1][2], "draft"); assert.match(await toastText(pg), /Gmail drafts/);
    T("Save as Gmail draft saves it without the extra step (nothing is sent)");
    await pg.close();

    // Stats: numbers add up across widgets, every widget opens its full history, the filter follows you
    pg = await open("Stats");
    const money = t => +String(t).replace(/[^\d.-]/g, "");
    const kpi = k => pg.locator(".kpi").filter({ has: pg.locator(".k", { hasText: k }) });
    const tile = async k => money(await kpi(k).locator("b").innerText());
    const tileSub = async k => kpi(k).locator(".s").innerText();
    // Worked out separately from the raw data: lessons left in each package (calendar date if booked, else at the usual slot), classes of students
    // without a package, trials and meetings in the calendar; calendar classes beyond a package don't count
    const expTeach = () => pg.evaluate(() => {
      const fut = CAL.error ? [] : CAL.planned.filter(p => !p.lessonId && p.date >= TODAY); let teach = 0, work = 0; const pk = {};
      S.students.filter(s => s.active && s.pkgSize).forEach(s => { pk[s.id] = 1; const left = Math.max(0, packageInfo(s).left), cal = fut.filter(p => p.studentId === s.id && !p.kind).sort((a, b) => a.date.localeCompare(b.date)).slice(0, left);
        teach += cal.reduce((a, p) => a + p.hours * 35, 0) + (left - cal.length) * (+s.hours || 1) * 35; });
      fut.forEach(p => { if (p.kind) work += p.hours * (p.kind === "demo" ? 35 : 20); else if (!pk[p.studentId]) teach += p.hours * 35; });
      return { teach, work, all: teach + work };
    });
    const exp = await pg.evaluate(() => {
      const unpaid = periods().filter(p => p.status !== "paid").reduce((a, p) => a + p.logged, 0);
      const m = TODAY.slice(0, 7), soFar = S.lessons.filter(l => l.date.startsWith(m) && l.date <= TODAY && l.kind !== "cancelled").reduce((a, l) => a + L.amountOf(l), 0);
      return { unpaid, soFar };
    });
    const tt = await expTeach();
    assert.strictEqual(await tile("Still to teach"), tt.all, `still to teach ${tt.all}`);
    assert.strictEqual(await tile("so far"), exp.soFar);
    assert.ok(Math.abs(await tile("in total") - await tile("so far") - money(await tileSub("in total"))) < 0.01, "month in total = so far + still to teach");
    const payTotal = money((await pg.locator(".w[data-k=pay] .wsub b").innerText()));
    assert.ok(Math.abs(payTotal - (exp.unpaid + tt.all)) < 0.01, `paydays ${payTotal} = unpaid ${exp.unpaid} + to teach ${tt.all}`);
    T(`stats tiles: still to teach €${tt.all} = lessons left in packages (€${tt.teach}) + trials/meetings in the calendar (€${tt.work}); this month so far from the log; paydays add up to unpaid + still to teach (€${payTotal})`);
    // Calendar classes beyond a package: not counted, flagged
    await pg.evaluate(() => { const s = stu("tom"), last = CAL.planned.filter(p => p.studentId === "tom").map(p => p.date).sort().pop() || TODAY;
      for (let i = 1; i <= 12; i++) { const d = L.addDays(last, 7 * i); CAL.planned.push({ studentId: "tom", date: d, start: d + "T11:00:00", time: "11:00", hours: 1.5, eventId: "x" + i }); } render(); });
    await pg.waitForTimeout(100);
    assert.strictEqual(await tile("Still to teach"), tt.all, "extra calendar classes beyond Tom's package don't add money");
    await pg.click(".w[data-k=runway]"); await pg.waitForSelector("dialog.sheet[open]");
    assert.match(await pg.locator("dialog tr[data-sid=tom]").innerText(), /booked beyond package · renewed\?/);
    T("classes in the calendar beyond a student's package aren't counted; the runway flags them (\"booked beyond package · renewed?\")");
    await pg.close(); pg = await open("Stats");
    // Week history: tap a past week; its list matches the log
    await pg.click(".w[data-k=week]"); await pg.waitForSelector("dialog.sheet[open]");
    const past = await pg.evaluate(() => [...document.querySelectorAll("dialog [data-act=dashsel]")].map(b => b.dataset.k).filter(k => k < L.mondayOf(TODAY)).pop());
    await pg.click(`dialog [data-act=dashsel][data-k="${past}"]`); await pg.waitForTimeout(100);
    const wkExp = await pg.evaluate(ws => { const ls = S.lessons.filter(l => l.date >= ws && l.date <= L.addDays(ws, 6) && l.kind !== "cancelled"); return [ls.length, ls.reduce((a, l) => a + L.amountOf(l), 0)]; }, past);
    assert.strictEqual(await pg.locator("dialog .dsel li").count(), wkExp[0]); assert.match(await pg.locator("dialog .dsel b").first().innerText(), new RegExp("€" + wkExp[1].toFixed(2)));
    T("week history: tapping a past week lists exactly that week's logged work, skipped classes left out, with the right total");
    const tableSum = async () => (await pg.locator("dialog table.dt tbody tr td:nth-child(3)").allInnerTexts()).reduce((a, t) => a + money(t), 0);
    const weeksTotal = await tableSum();
    await pg.click("dialog [data-act=dashper][data-k=month]"); await pg.waitForTimeout(150);
    const monthsTotal = await tableSum();
    assert.ok(weeksTotal > 0 && Math.abs(weeksTotal - monthsTotal) < 0.01, `weeks ${weeksTotal} vs months ${monthsTotal}`);
    T(`week and month views add up to the same total (€${weeksTotal.toFixed(2)}: taught + still to teach)`);
    await pg.click("dialog [data-act=dashunit][data-k=h]"); await pg.waitForTimeout(100);
    assert.match(await pg.locator("dialog .bc-ax span").last().innerText(), / h$/); T("the Hours switch redraws the history in hours");
    await pg.click("dialog [data-act=dashsid][data-sid=tom]"); await pg.waitForTimeout(120);
    await pg.locator("dialog [data-act=dashsel]").first().click(); await pg.waitForTimeout(100);
    const who = await pg.locator("dialog .dsel li b").allInnerTexts();
    assert.ok(who.length && who.every(n => n === "Tom"), who.join()); T("picking Tom inside the history shows only Tom");
    await pg.keyboard.press("Escape"); await pg.waitForTimeout(100);
    assert.strictEqual(await pg.locator("[data-act=dashsid][data-sid=tom]").first().getAttribute("aria-pressed"), "true"); T("…and the page behind stays on Tom");
    await pg.click("main [data-act=dashsid][data-sid='']"); await pg.waitForTimeout(100);
    // Runway: tap a student → only them
    await pg.click(".w[data-k=runway]"); await pg.waitForSelector("dialog.sheet[open]");
    const firstRow = pg.locator("dialog tr[data-act=dashstu]").first(), rsid = await firstRow.getAttribute("data-sid");
    const left = await pg.evaluate(id => packageInfo(stu(id)).left, rsid);
    assert.strictEqual(money(await firstRow.locator("td").nth(1).innerText()), left);
    await firstRow.click(); await pg.waitForTimeout(150);
    assert.ok(!(await pg.locator("dialog.sheet[open]").count()), "sheet closed"); assert.strictEqual(await pg.locator(`main [data-act=dashsid][data-sid="${rsid}"]`).getAttribute("aria-pressed"), "true");
    T("runway: lessons left match the package count; tapping a student closes it and shows only them");
    await pg.click("main [data-act=dashsid][data-sid='']"); await pg.waitForTimeout(100);
    // Tax: year totals = payslips
    await pg.click(".w[data-k=tax]"); await pg.waitForSelector("dialog.sheet[open]");
    const g = await pg.evaluate(() => S.payslips.reduce((a, p) => a + (+p.gross || 0), 0));
    assert.match(await pg.locator("dialog h3.ty").first().innerText(), new RegExp("gross €" + g.toLocaleString("en-IE", { minimumFractionDigits: 2 }).replace(".", "\\.")));
    T("tax year: gross is the sum of that year's payslips"); await pg.keyboard.press("Escape");
    // Calendar: tap a day, open it in the Calendar
    await pg.locator(".w[data-k=cal]").focus(); await pg.keyboard.press("Enter"); await pg.waitForSelector("dialog.sheet[open]");
    const d0 = await pg.locator("dialog button.hm").first().getAttribute("data-k");
    await pg.locator("dialog button.hm").first().click(); await pg.waitForTimeout(100);
    assert.strictEqual(await pg.locator("dialog .dsel li").count(), await pg.evaluate(d => S.lessons.filter(l => l.date === d && l.kind !== "cancelled").length, d0));
    await pg.click("dialog [data-act=dashcal]"); await pg.waitForTimeout(200);
    assert.strictEqual(await pg.evaluate(() => [view, weekStart].join()), ["lessons", await pg.evaluate(d => L.mondayOf(d), d0)].join());
    T("calendar: opens with the keyboard too; tapping a day lists its classes; Open in Calendar goes to that week");
    // No calendar: nothing guessed
    await pg.evaluate(() => { CAL.error = "No access"; view = "stats"; render(); }); await pg.waitForTimeout(80);
    const noCal = await expTeach();
    assert.match(await tileSub("Still to teach"), /not connected/); assert.strictEqual(await tile("Still to teach"), noCal.all); assert.strictEqual(noCal.work, 0);
    T("without calendar access, the lessons left in packages still count (on each student's usual slot), and it says the calendar isn't connected");
    await pg.close();
    const errs = []; for (const p of ctx.pages()) errs.push(...p.errs);
    assert.strictEqual(errs.length, 0, errs.join("\n"));
    console.log("all browser flows pass");
  } catch (e) { console.error(e); process.exitCode = 1; }
  await b.close();
})();
