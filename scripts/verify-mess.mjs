// Food menu: shared and per-building menus, meal times, the weekly menu, changes for one day, who may change what, and
// what residents see. Database rules first, then the real screens. Uses temporary organizations and removes them.
// Usage: APP_URL=http://localhost:3100 node --env-file=.env.local scripts/verify-mess.mjs   (SHOTS=folder also saves pictures)
import { chromium } from "playwright";
import "./_playwright-ready.mjs";
import { admin, check, finish, makeOrg, makeUser, addMember, signIn, password, tag } from "./lib/harness.mjs";

const APP = process.env.APP_URL ?? "http://localhost:3100";
let browser;
try {
  // ---- set up ---------------------------------------------------------------------------------------------------------------
  const org = await makeOrg("mess"), other = await makeOrg("messb"); const slug = `${tag}-mess`.toLowerCase();
  const [owner, mgr, staff, resU, resBU, stranger] = await Promise.all(["own", "mgr", "stf", "res", "resb", "oth"].map((s) => makeUser(s)));
  await addMember(org, owner, "Owner"); await addMember(other, stranger, "Owner");
  const mgrId = await addMember(org, mgr, "Manager"), stfId = await addMember(org, staff, "Staff");
  const [o, m, st, r, rb, x] = await Promise.all([owner, mgr, staff, resU, resBU, stranger].map(signIn));
  const layout = { floors: [{ label: "G", rooms: [{ label: "101", beds: ["A"] }] }] };
  const mkB = async (n) => (await o.rpc("create_building_with_layout", { p_org: org, p_name: n, p_code: "", p_address: "", p_layout: layout })).data;
  const A = await mkB("Alpha Boys"), B = await mkB("Bravo Girls");
  await admin.from("building_access").insert([mgrId, stfId].map((member_id) => ({ organization_id: org, member_id, building_id: A })));
  const type = (await o.from("resident_types").select("id").eq("organization_id", org).limit(1)).data[0].id;
  for (const [b, name, u] of [[A, "Asha Alpha", resU], [B, "Bina Bravo", resBU]]) {
    const { data } = await o.from("residents").insert({ organization_id: org, building_id: b, resident_type_id: type, full_name: name }).select("id").single();
    await admin.from("resident_logins").insert({ profile_id: u.id, organization_id: org, building_id: b, resident_id: data.id });
  }
  const no = (res, re) => Boolean(res.error) && (!re || re.test(`${res.error.code} ${res.error.message}`));
  const days = async (c, b) => (await c.rpc("mess_days", { p_org: org, p_building: b, p_from: null, p_days: 8 })).data;
  const meal = (d, name, i = 0) => d.days[i].meals.find((z) => z.name === name);
  const change = (c, slot, b, date, v = {}) => c.rpc("save_mess_change", { p_slot: slot, p_building: b, p_date: date, p_items: v.items ?? null, p_closed: v.closed ?? false, p_starts: v.starts ?? null, p_ends: v.ends ?? null, p_note: v.note ?? null });

  // ---- the shared menu -------------------------------------------------------------------------------------------------------
  check("before a menu exists residents see nothing", (await r.rpc("my_mess")).data.days[0].meals.length === 0);
  check("a manager of one building cannot create the shared menu", no(await m.rpc("start_mess_menu", { p_org: org, p_building: null }), /42501/));
  const menu = (await o.rpc("start_mess_menu", { p_org: org, p_building: null })).data;
  let d = await days(o, null);
  const today = d.today, D = d.days.map((z) => z.date);
  check("the owner's new menu starts with four meals in time order", d.days[0].meals.map((z) => z.name).join() === "Breakfast,Lunch,Snacks,Dinner");
  check("a second shared menu is refused", no(await o.rpc("start_mess_menu", { p_org: org, p_building: null }), /already exists/));
  const [bf, lu, sn, di] = d.days[0].meals.map((z) => z.slot);
  await o.rpc("save_mess_day", { p_menu: menu, p_weekdays: [1, 2, 3, 4, 5, 6, 7], p_entries: [{ slot: bf, items: "Idli, sambar" }, { slot: lu, items: "Rice, dal" }, { slot: sn, items: "", closed: true }, { slot: di, items: "Chapati, paneer" }] });
  d = await days(o, null);
  check("one save fills every weekday", d.days.every((z) => z.meals[0].items === "Idli, sambar" && z.meals[2].closed));
  await o.rpc("save_mess_day", { p_menu: menu, p_weekdays: [d.days[1].weekday], p_entries: [{ slot: di, items: " " }] });
  d = await days(o, null);
  check("clearing one day's food leaves the other days alone", meal(d, "Dinner", 1).items === null && meal(d, "Dinner", 2).items === "Chapati, paneer");

  // ---- meals and times ---------------------------------------------------------------------------------------------------------
  const slot = (c, id, name, a, b) => c.rpc("save_mess_slot", { p_menu: menu, p_slot: id, p_name: name, p_starts: a, p_ends: b });
  const late = await slot(o, null, "Midnight  tea", "23:00", "00:30");
  check("any meal at any time can be added, even past midnight", !late.error && meal(await days(o, null), "Midnight tea").ends === "00:30");
  check("two meals cannot share a name", no(await slot(o, null, "lunch", "10:00", "11:00"), /already has/));
  check("start and end cannot be equal", no(await slot(o, null, "Zero", "10:00", "10:00"), /cannot be the same/));
  await slot(o, lu, "Lunch", "13:00", "15:00");
  check("a meal's time can be changed", meal(await days(o, null), "Lunch").starts === "13:00");
  check("a manager of one building cannot change the shared times", no(await slot(m, lu, "Lunch", "09:00", "10:00"), /42501/));

  // ---- changes for one day -------------------------------------------------------------------------------------------------------
  await change(o, lu, null, today, { items: "Lemon rice" });
  let a = await days(o, A);
  check("a shared change shows in every building, with the usual food beside it", meal(a, "Lunch").items === "Lemon rice" && meal(a, "Lunch").usual_items === "Rice, dal" && meal(await days(o, B), "Lunch").items === "Lemon rice");
  check("tomorrow is back to the usual food by itself", meal(a, "Lunch", 1).items === "Rice, dal" && meal(a, "Lunch", 7).items === "Rice, dal" && !meal(a, "Lunch", 7).change);
  const mine = await change(m, lu, A, today, { items: "Curd rice", starts: "13:30", ends: "15:30", note: "Dal finished" });
  a = await days(m, A);
  check("a manager can change one day for their own building, and it wins there", !mine.error && meal(a, "Lunch").items === "Curd rice" && meal(a, "Lunch").starts === "13:30");
  check("...while other buildings keep the shared change", meal(await days(o, B), "Lunch").items === "Lemon rice");
  check("a manager cannot change another building or everyone's food", no(await change(m, lu, B, today, { items: "x" }), /42501/) && no(await change(m, lu, null, today, { items: "x" }), /42501/));
  await change(o, bf, null, D[1], { closed: true, items: "ignored", note: "Cook on leave" });
  a = await days(o, A);
  check("a meal can be called off for a day, with a reason", meal(a, "Breakfast", 1).closed && meal(a, "Breakfast", 1).items === null && meal(a, "Breakfast", 1).note === "Cook on leave" && !meal(a, "Breakfast", 2).closed);
  await change(o, sn, null, today, { items: "Samosa" });
  check("a meal that is normally not served can be served once", !meal(await days(o, A), "Snacks").closed && meal(await days(o, A), "Snacks").items === "Samosa");
  const past = new Date(Date.parse(today) - 86400000).toISOString().slice(0, 10), far = new Date(Date.parse(today) + 91 * 86400000).toISOString().slice(0, 10);
  check("yesterday, 91 days ahead, and an empty change are refused", no(await change(o, lu, null, past, { items: "x" }), /today or a later/) && no(await change(o, lu, null, far, { items: "x" }), /90 days/) && no(await change(o, lu, null, D[3]), /what changes/));
  check("a start without an end is refused", no(await change(o, lu, null, D[3], { starts: "10:00" }), /both the start and end/));

  // ---- residents, staff, strangers -------------------------------------------------------------------------------------------------
  const seenA = (await r.rpc("my_mess")).data, seenB = (await rb.rpc("my_mess")).data;
  check("each resident sees their own building's food for 7 days", meal(seenA, "Lunch").items === "Curd rice" && meal(seenB, "Lunch").items === "Lemon rice" && seenA.days.length === 7);
  check("a resident cannot change food or read the staff view", no(await change(r, lu, A, today, { items: "Pizza" }), /42501/) && no(await r.rpc("mess_days", { p_org: org, p_building: B }), /42501/));
  check("a staff login can see the menu but not change it", meal(await days(st, A), "Lunch").items === "Curd rice" && no(await change(st, lu, A, today, { items: "x" }), /42501/));
  check("staff of one building cannot read another building's menu", no(await st.rpc("mess_days", { p_org: org, p_building: B }), /42501/));
  check("another organization sees and changes nothing", no(await x.rpc("mess_days", { p_org: org, p_building: null }), /42501/) && no(await change(x, lu, null, today, { items: "x" }), /42501/) && (await x.from("mess_slots").select("id").eq("organization_id", org)).data.length === 0);
  check("nobody can write the tables directly", no(await o.from("mess_changes").delete().eq("organization_id", org)) && no(await o.from("mess_slots").update({ name: "x" }).eq("id", lu)));
  await admin.from("resident_portal_permissions").update({ visible: false }).eq("organization_id", org).eq("field_key", "section:mess");
  check("turning the food menu off in Settings hides it from residents", (await r.rpc("my_mess")).data === null);
  await admin.from("resident_portal_permissions").update({ visible: true }).eq("organization_id", org).eq("field_key", "section:mess");

  // ---- a building with its own menu ----------------------------------------------------------------------------------------------------
  const own = (await m.rpc("start_mess_menu", { p_org: org, p_building: A })).data;
  a = await days(m, A);
  check("a building's own menu starts as a copy, today's changes included", a.own && a.menu_id === own && a.days[0].meals.length === 5 && meal(a, "Lunch").items === "Curd rice" && meal(a, "Breakfast", 1).closed && meal(a, "Dinner", 2).items === "Chapati, paneer");
  await o.rpc("save_mess_day", { p_menu: menu, p_weekdays: [d.days[2].weekday], p_entries: [{ slot: di, items: "Shared only" }] });
  await m.rpc("save_mess_day", { p_menu: own, p_weekdays: [d.days[2].weekday], p_entries: [{ slot: meal(a, "Dinner").slot, items: "Alpha only" }] });
  check("from then on the two menus are independent", meal(await days(o, A), "Dinner", 2).items === "Alpha only" && meal(await days(o, B), "Dinner", 2).items === "Shared only");
  check("the shared menu can no longer be changed for that building", no(await change(o, lu, A, today, { items: "x" }), /own menu/));
  check("a meal of one menu cannot be saved through the other", no(await m.rpc("save_mess_day", { p_menu: own, p_weekdays: [1], p_entries: [{ slot: di, items: "x" }] }), /removed/));
  await m.rpc("remove_building_mess_menu", { p_building: A });
  a = await days(m, A);
  check("going back to the shared menu works, with this building's earlier change", !a.own && meal(a, "Lunch").items === "Curd rice" && meal(a, "Dinner", 2).items === "Shared only");
  await o.rpc("delete_mess_slot", { p_slot: late.data });
  check("removing a meal removes only that meal", (await days(o, null)).days[0].meals.length === 4);
  await admin.from("mess_changes").delete().eq("organization_id", org);

  // ---- the screens -----------------------------------------------------------------------------------------------------------------------
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const errors = [];
  const open = async (u, viewport) => {
    const ctx = await browser.newContext({ viewport }); const p = await ctx.newPage(); p.setDefaultTimeout(20000);
    p.on("pageerror", (e) => errors.push(e.message));
    await p.goto(`${APP}/login`); await p.getByLabel("Login ID or phone number").fill(u.loginId); await p.getByLabel("Password", { exact: true }).fill(password);
    await p.getByRole("button", { name: "Sign in" }).click(); await p.waitForURL(/\/o\/|\/me/); return p;
  };
  const shot = async (p, n) => { if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/mess-${n}.png`, fullPage: true }); };
  const [po, pr] = await Promise.all([open(owner, { width: 1280, height: 900 }), open(resU, { width: 390, height: 844 })]);
  await po.goto(`${APP}/o/${slug}/mess`);
  check("the owner starts on the shared menu, with every building to choose from", (await po.locator('nav[aria-label="Whose menu"] a[aria-current]').innerText()) === "Shared menu" && await po.getByRole("link", { name: "Bravo Girls" }).count() === 1);
  const first = po.locator("section").filter({ has: po.getByRole("heading", { name: /^Today/ }) }).locator("li").filter({ hasText: "Lunch" });
  await first.getByRole("button", { name: "Change for this day" }).click();
  await first.getByLabel("Food on this day").fill("Veg biryani, raita");
  await first.getByLabel("Note for residents").fill("Festival special");
  await first.getByRole("button", { name: "Save change" }).click();
  await first.getByText("Residents see it now.").waitFor();
  check("changing food without touching the time does not count as a time change", (await admin.from("mess_changes").select("items, starts_at").eq("organization_id", org).single()).data.starts_at === null);
  await shot(po, "owner");
  await pr.goto(`${APP}/me`);
  const home = await pr.locator("main").innerText();
  check("the resident's Home shows today's changed food, the note and the usual food", /Food Today/.test(home) && /Veg biryani, raita/.test(home) && /Festival special/.test(home) && /Usually: Rice, dal/.test(home) && /Changed/.test(home));
  await shot(pr, "resident-home");
  await pr.locator('nav[aria-label="Quick links"] a', { hasText: "Food" }).click(); await pr.waitForURL(/\/me\/food/); await pr.getByRole("heading", { name: "Food", exact: true }).waitFor();
  check("the Food page lists 7 days", await pr.locator("main section").count() === 7);
  await shot(pr, "resident-food");
  await pr.getByRole("button", { name: /^Notifications/ }).click();
  check("the notification button says today's food changed", /Food changed today/.test(await pr.getByRole("dialog").innerText()));
  await first.getByRole("button", { name: "Use the usual menu" }).click(); await first.getByText("Back to the usual menu.").waitFor();
  await pr.goto(`${APP}/me/food`);
  check("undoing it brings the usual food back for residents", !/biryani/.test(await pr.locator("main").innerText()));

  const monday = po.locator("section").filter({ has: po.getByRole("button", { name: /^Monday/ }) }).last();
  await monday.getByRole("button", { name: /^Monday/ }).click();
  await monday.locator("textarea").first().fill("Dosa\nChutney"); await monday.getByLabel("Tuesday").check();
  await monday.getByRole("button", { name: "Save Monday" }).click(); await monday.getByText("Saved for 2 days.").waitFor();
  const wk = (await admin.from("mess_weekly").select("weekday, items").eq("slot_id", bf).in("weekday", [1, 2, 3]).order("weekday")).data;
  check("the weekly menu saves to the chosen days only", wk[0].items === "Dosa\nChutney" && wk[1].items === "Dosa\nChutney" && wk[2].items === "Idli, sambar");
  const add = po.locator("form").filter({ has: po.getByRole("button", { name: "Add meal" }) });
  await add.getByLabel("Meal").fill("Evening juice"); await add.getByLabel("From").fill("16:00"); await add.getByLabel("To", { exact: true }).fill("16:30");
  await add.getByRole("button", { name: "Add meal" }).click(); await po.getByText(/Meal added/).waitFor();
  check("a new meal is added from the screen", (await days(o, null)).days[0].meals.some((z) => z.name === "Evening juice" && z.starts === "16:00"));

  const pm = await open(mgr, { width: 390, height: 844 });
  await pm.goto(`${APP}/o/${slug}/mess`);
  check("a one-building manager starts on their own building and is offered its own menu", /Alpha Boys uses the shared menu/.test(await pm.locator("main").innerText()) && await pm.getByRole("button", { name: "Give this building its own menu" }).count() === 1);
  check("...and cannot edit the shared weekly menu", await pm.getByRole("heading", { name: "Weekly menu" }).count() === 0);
  await pm.getByRole("button", { name: "Give this building its own menu" }).click(); await pm.getByRole("heading", { name: "Weekly menu" }).waitFor();
  check("after one tap the building has its own editable menu", /has its own menu/.test(await pm.locator("main").innerText()));
  await shot(pm, "manager");
  for (const [p, path] of [[pm, `/o/${slug}/mess`], [pr, "/me/food"], [pr, "/me"]]) {
    await p.goto(APP + path); const w = await p.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
    check(`390px, no sideways scrolling: ${path.split("/").pop()}`, w[0] <= w[1], w.join("/"));
  }
  await po.goto(`${APP}/o/${slug}/activity?group=food`);
  check("the activity log describes menu changes in words", /food changed to Veg biryani/.test(await po.locator("main").innerText()));
  check("no page errors", errors.length === 0, errors[0] ?? "");
  await browser.close(); await finish();
} catch (e) { await browser?.close().catch(() => {}); await finish(e); }
