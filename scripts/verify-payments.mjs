// Checks the direct payment rules against the real database, as real signed-in people: who may do what, what counts as money, and what
// happens when several people act at the same moment. Uses temporary organizations that are deleted at the end.
// Usage:  npm run verify:payments
import { admin, check, finish, makeOrg, makeUser, addMember, signIn } from "./lib/harness.mjs";

const today = new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
const add = (n) => new Date(Date.parse(`${today}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const uid = () => crypto.randomUUID();
let seq = 100000 + Math.floor(Math.random() * 800000);
const utr = () => `4${String(Date.now()).slice(-5)}${++seq}`;
const msg = (r) => r.error?.message ?? "";
let err;

try {
  const [org, org2] = await Promise.all([makeOrg("pay1"), makeOrg("pay2")]);
  const people = Object.fromEntries(await Promise.all(["own", "mga", "mgb", "stf", "own2", "ra", "rb", "rc", "rx"].map(async (n) => [n, await makeUser(`pay-${n}`)])));
  const [, mA, mB] = await Promise.all([addMember(org, people.own, "Owner"), addMember(org, people.mga, "Manager"), addMember(org, people.mgb, "Manager"), addMember(org2, people.own2, "Owner")]);
  const mS = await addMember(org, people.stf, "Staff");
  const c = Object.fromEntries(await Promise.all(Object.entries(people).map(async ([n, u]) => [n, await signIn(u)])));
  const layout = { floors: [{ label: "G", rooms: [{ label: "1", beds: ["A", "B"] }] }] };
  const house = async (cl, o, name) => (await cl.rpc("create_building_with_layout", { p_org: o, p_name: name, p_code: "", p_address: "", p_layout: layout })).data;
  const A = await house(c.own, org, "Alpha"), B = await house(c.own, org, "Bravo"), X = await house(c.own2, org2, "Xray");
  await admin.from("building_access").insert([{ organization_id: org, member_id: mA, building_id: A }, { organization_id: org, member_id: mB, building_id: B }, { organization_id: org, member_id: mS, building_id: A }]);
  const type = async (o) => (await admin.from("resident_types").select("id").eq("organization_id", o).eq("includes_stay", true).limit(1).single()).data.id;
  const [t1, t2] = await Promise.all([type(org), type(org2)]);
  const resident = async (cl, o, b, t, name, login, fees) => {
    const { data, error } = await cl.from("residents").insert({ organization_id: o, building_id: b, resident_type_id: t, full_name: name, phone: "9876543210", join_date: add(-70) }).select("id").single();
    if (error) throw new Error(error.message);
    await admin.from("resident_logins").insert({ profile_id: login.id, organization_id: o, building_id: b, resident_id: data.id });
    for (const [label, amount, start] of fees) {
      const f = await cl.rpc("create_fee_assignment", { p_resident: data.id, p_plan: null, p_label: label, p_amount: amount, p_start: start, p_terms: 1, p_options: { cycle: "once" } });
      if (f.error) throw new Error(f.error.message);
    }
    return data.id;
  };
  const three = [["Oldest", 5000, add(-60)], ["Middle", 5000, add(-30)], ["Now", 5000, today]];
  const ra = await resident(c.own, org, A, t1, "Asha Alpha", people.ra, three), rb = await resident(c.own, org, B, t1, "Bala Bravo", people.rb, three), rc = await resident(c.own, org, A, t1, "Chitra Alpha", people.rc, three);
  const rx = await resident(c.own2, org2, X, t2, "Xavier", people.rx, three);
  const bal = async (id) => { const { data } = await admin.from("due_balances").select("label, paid, outstanding").eq("resident_id", id).order("due_date"); const p = (await admin.from("payments").select("amount").eq("resident_id", id).is("reversed_at", null)).data;
    const left = data.reduce((s, d) => s + Number(d.outstanding), 0), paid = data.reduce((s, d) => s + Number(d.paid), 0), money = p.reduce((s, x) => s + Number(x.amount), 0); return { left, paid, money, advance: money - paid, dues: data, count: p.length }; };

  console.log("--- where to pay");
  const save = (cl, o, b, p, id = uid()) => cl.rpc("save_payment_account", { p_org: o, p_building: b, p_id: id, p }).then((r) => ({ ...r, id }));
  const shared = await save(c.own, org, null, { kind: "upi", label: "Shared UPI", upi_id: "alpha@okaxis" });
  const own = await save(c.mga, org, A, { kind: "phone", label: "Alpha phone", phone: "98765 43210" });
  const bank = await save(c.own, org, null, { kind: "bank", label: "Bank", holder_name: "PG Trust", account_number: "1234 5678 90", ifsc: "hdfc0001234" });
  const other2 = await save(c.own2, org2, null, { kind: "upi", label: "Other org", upi_id: "xray@ybl" });
  check("owner and manager can add methods", !shared.error && !own.error && !bank.error && !other2.error, [shared, own, bank, other2].map(msg).join());
  check("a manager cannot change the shared ones", (await save(c.mga, org, null, { kind: "upi", label: "x", upi_id: "evil@upi" })).error?.code === "42501" && (await save(c.mga, org, null, { label: "Shared UPI", upi_id: "evil@upi" }, shared.id)).error?.code === "42501");
  check("a manager cannot change another building", (await save(c.mga, org, B, { kind: "upi", label: "x", upi_id: "evil@upi" })).error?.code === "42501" && (await c.mgb.rpc("change_payment_account", { p_id: own.id, p_do: "off" })).error?.code === "42501" && (await c.mgb.rpc("set_building_shared_methods", { p_building: A, p_on: false })).error?.code === "42501");
  check("staff, residents and another owner cannot", (await Promise.all([c.stf, c.ra, c.own2].map((x) => save(x, org, A, { kind: "upi", label: "x", upi_id: "evil@upi" })))).every((r) => r.error?.code === "42501"));
  check("the owner's id cannot be used from another organization", (await save(c.own2, org2, null, { label: "x", upi_id: "evil@upi" }, shared.id)).error?.code === "42501");
  check("owners are told when a manager changes one", (await admin.from("notifications").select("id").eq("recipient", people.own.id).eq("kind", "payment_method")).data.length === 1);
  const mine = async (n) => (await c[n].rpc("my_payments_page")).data;
  const names = async (n) => (await mine(n)).methods.map((m) => m.label).join();
  check("each building sees its own first, then the shared ones", (await names("ra")) === "Alpha phone,Shared UPI,Bank" && (await names("rb")) === "Shared UPI,Bank" && (await names("rx")) === "Other org", `${await names("ra")} | ${await names("rb")}`);
  await c.mga.rpc("set_building_shared_methods", { p_building: A, p_on: false });
  check("a building can show only its own, without touching the others", (await names("ra")) === "Alpha phone" && (await names("rb")) === "Shared UPI,Bank");
  await c.mga.rpc("set_building_shared_methods", { p_building: A, p_on: true });
  await Promise.all(Array.from({ length: 6 }, (_, i) => save(c.own, org, B, { kind: "other", label: `Way ${i}`, instructions: "Ask the office" })));
  const order = (await admin.from("payment_accounts").select("sort_order").eq("building_id", B)).data.map((x) => x.sort_order).sort();
  check("many can be added at once, each with its own place", order.join() === "0,1,2,3,4,5", order.join());

  console.log("--- sending");
  const send = (n, o = {}) => { const id = o.id ?? uid(); return c[n].rpc("submit_my_payment", { p_id: id, p_account: o.account ?? shared.id, p_amount: o.amount ?? 1000, p_utr: o.utr ?? utr(), p_paid_on: o.on ?? today, p_purpose: "custom", p_note: null, p_advance_ok: o.advance ?? false, p_proof: o.proof }).then((r) => ({ ...r, id })); };
  check("wrong UTRs are refused", (await Promise.all(["", "12345678901", "1234567890123", "abcdefghijkl", "111111111111"].map((u) => send("ra", { utr: u })))).every((r) => /12-digit/.test(msg(r))));
  check("a bank transfer accepts its longer number", !(await send("rc", { account: bank.id, utr: "HDFCN52026122712" })).error);
  check("wrong amounts and dates are refused", (await Promise.all([{ amount: 0 }, { amount: -1 }, { amount: 10.001 }, { on: add(1) }, { on: add(-91) }].map((o) => send("ra", o)))).every((r) => r.error?.code === "23514"));
  check("another building's or organization's method is refused", /Choose how/.test(msg(await send("rb", { account: own.id }))) && /Choose how/.test(msg(await send("ra", { account: other2.id }))));
  check("staff cannot send as a resident", (await send("own")).error?.code === "42501");
  const before = await bal(ra);
  const s1 = await send("ra", { amount: 7000, proof: { id: uid(), mime: "image/png", size: 100, name: "s.png" } });
  const after = await bal(ra);
  check("a waiting payment is not money", !s1.error && JSON.stringify(before) === JSON.stringify(after), msg(s1));
  const ov = async () => (await c.own.rpc("fees_overview", { p_org: org, p_today: today, p_month_start: `${today.slice(0, 7)}-01` })).data;
  const ov0 = await ov();
  check("paying more than what is left needs a yes, counting what is waiting", /more than what is left/.test(msg(await send("ra", { amount: 8000.01 }))));
  const [d1, d2, d3] = await Promise.all((() => { const id = uid(), u = utr(); return [1, 2, 3].map(() => send("rb", { id, utr: u })); })());
  check("three taps at once are one payment", !d1.error && !d2.error && !d3.error && (await mine("rb")).submissions.length === 1, [d1, d2, d3].map(msg).join());
  const same = utr();
  const two = await Promise.all([send("rb", { utr: same }), send("rc", { utr: same })]);
  check("two residents with one UTR at the same moment: one wins", two.filter((r) => !r.error).length === 1 && two.some((r) => /already used/.test(msg(r))), two.map(msg).join(" | "));
  check("the same UTR is fine in another organization", !(await send("rx", { account: other2.id, utr: same })).error);

  console.log("--- what is asked");
  {
    const q = (label, type, required, options = []) => ({ id: uid(), label, type, required, options });
    const list = [q("Paid by", "text", true), q("Why", "textarea", false), q("Room", "number", false), q("Joined", "date", false), q("Own account?", "boolean", true), q("App", "select", false, ["PhonePe", "GPay"])];
    const ask = await save(c.own2, org2, null, { kind: "upi", label: "Asks", upi_id: "ask@ybl", proof_rule: "required", questions: list });
    const [by, why, room, joined, own1, app] = list.map((x) => x.id), full = { [by]: "Father", [own1]: "No", [app]: "GPay", [room]: "12", other: "x" };
    const png = () => ({ id: uid(), mime: "image/png", size: 100, name: "s.png" });
    const go = (answers, proof = png(), id = uid()) => c.rx.rpc("submit_my_payment", { p_id: id, p_account: ask.id, p_amount: 10, p_utr: utr(), p_paid_on: today, p_purpose: "custom", p_note: null, p_advance_ok: false, p_proof: proof, p_answers: answers });
    check("the resident is told what is asked", (await mine("rx")).methods.find((m) => m.id === ask.id)?.questions.length === 6, msg(ask));
    check("a mandatory screenshot cannot be skipped", /Add the screenshot/.test(msg(await go(full, null))));
    check("a mandatory question cannot be skipped", /Please answer: Paid by/.test(msg(await go({ ...full, [by]: "  " }))) && /Please answer: Own account/.test(msg(await go({ [by]: "Me" }))));
    check("each type is checked", (await Promise.all([[room, "twelve"], [joined, "2026-02-30"], [own1, "Maybe"], [app, "Paytm"], [why, "x".repeat(1001)]].map(([k, v]) => go({ ...full, [k]: v })))).every((r) => r.error?.code === "23514"));
    const sent = uid(), ok = await go(full, png(), sent);
    const row = async () => (await c.own2.rpc("payment_submissions_page", { p_org: org2, p_status: "pending" })).data.rows.find((r) => r.id === sent);
    const said = (await row())?.answers.map((a) => `${a.label}=${a.value}`).join();
    check("the answers reach the manager, and nothing that was not asked", said === "Paid by=Father,Room=12,Own account?=No,App=GPay", msg(ok) || said);
    await save(c.own2, org2, null, { label: "Asks", upi_id: "ask@ybl", proof_rule: "off", questions: [] }, ask.id);
    check("changing the questions later keeps the old answers", (await row()).answers.length === 4 && !(await go({}, null)).error);
    check("answers cannot be edited", /cannot be edited/.test(msg(await admin.from("payment_submissions").update({ answers: [] }).eq("id", sent))));
    check("bad questions are refused", (await Promise.all([[q("A", "file", true)], [q("A", "text", true), q("a", "text", true)], [q("A", "select", true, ["one"])], [q("", "text", true)], Array.from({ length: 21 }, (_, i) => q(`Q${i}`, "text", false))]
      .map((questions) => save(c.own2, org2, null, { kind: "upi", label: "bad", upi_id: "b1@upi", questions })))).every((r) => r.error?.code === "23514"));
  }

  console.log("--- who may see and decide");
  const read = async (n) => (await c[n].from("payment_submissions").select("id, resident_id")).data ?? [];
  check("managers see only their building", (await read("mga")).every((s) => s.resident_id !== rb) && (await read("mga")).length >= 2 && (await read("mgb")).every((s) => s.resident_id === rb) && (await read("own")).length > (await read("mga")).length);
  check("staff, residents and other organizations see nothing", (await read("stf")).length === 0 && (await read("ra")).length === 0 && (await read("own2")).every((s) => s.resident_id === rx));
  const proof = async (n) => ((await c[n].from("attachments").select("id").eq("entity_id", s1.id)).data ?? []).length;
  check("a waiting screenshot is only for people who check it, and its sender", (await proof("mga")) === 1 && (await proof("stf")) === 0 && (await proof("mgb")) === 0 && (await c.ra.rpc("my_payment_proof", { p_id: s1.id })).data !== null && (await c.rc.rpc("my_payment_proof", { p_id: s1.id })).data === null);
  const approve = (n, id) => c[n].rpc("approve_payment_submission", { p_id: id }), reject = (n, id, r = "Not in the bank") => c[n].rpc("reject_payment_submission", { p_id: id, p_reason: r });
  check("nobody else can approve or reject", (await Promise.all(["mgb", "stf", "ra", "own2"].flatMap((n) => [approve(n, s1.id), reject(n, s1.id)]))).every((r) => r.error?.code === "42501"));
  const w = await Promise.all([c.own.from("payment_submissions").update({ status: "approved" }).eq("id", s1.id), c.own.from("payment_submissions").delete().eq("id", s1.id), c.ra.from("payment_submissions").insert({ id: uid() }), c.own.from("payment_accounts").update({ upi_id: "evil@upi" }).eq("id", shared.id)]);
  check("the tables cannot be written directly", w.every((r) => r.error?.code === "42501"), w.map(msg).join());
  check("not even the server key can edit what was sent", /cannot be edited/.test(msg(await admin.from("payment_submissions").update({ amount: 1 }).eq("id", s1.id))));

  console.log("--- approving");
  const ap = await Promise.all([approve("own", s1.id), approve("mga", s1.id), approve("mga", s1.id)]);
  const b1 = await bal(ra);
  check("three approvals at once make one payment", ap.every((r) => !r.error) && new Set(ap.map((r) => r.data.payment_id)).size === 1 && ap.filter((r) => r.data.already).length === 2 && b1.count === 1, ap.map(msg).join());
  check("oldest first: 5,000 on the first, 2,000 on the second, none on the third", b1.dues.map((d) => Number(d.paid)).join() === "5000,2000,0" && b1.left === 8000 && b1.advance === 0, JSON.stringify(b1.dues));
  const ov1 = await ov();
  check("the owner's totals move by exactly that amount", Number(ov0.outstanding) - Number(ov1.outstanding) === 7000 && Number(ov1.collected_month) - Number(ov0.collected_month) === 7000, JSON.stringify([ov0.outstanding, ov1.outstanding]));
  const rec = (await mine("ra")).submissions.find((s) => s.id === s1.id);
  check("the resident sees it approved, with a receipt that lists both fees", rec.status === "approved" && (await c.ra.rpc("resident_receipt", { p_receipt_no: rec.receipt_no })).data?.lines.length === 2);
  check("the receipt carries the screenshot and prints the building's UPI ID", (await c.stf.from("attachments").select("id").eq("entity_type", "payment").eq("entity_id", ap[0].data.payment_id)).data.length === 1 && (await c.ra.rpc("resident_receipt", { p_receipt_no: rec.receipt_no })).data.org.upi_id === "alpha@okaxis");
  check("a decided one cannot be changed", /already approved/.test(msg(await reject("own", s1.id))) && /already checked/.test(msg(await c.ra.rpc("withdraw_my_payment", { p_id: s1.id }))));

  console.log("--- at the same moment");
  const race = async (acts) => { const s = await send("ra", { amount: 100 }); const r = await Promise.all(acts(s.id)); const st = (await admin.from("payment_submissions").select("status, payment_id").eq("id", s.id).single()).data; return { r, st }; };
  for (let i = 0; i < 3; i++) {
    const b = await bal(ra);
    const { r, st } = await race((id) => i % 2 ? [approve("own", id), reject("mga", id)] : [approve("mga", id), c.ra.rpc("withdraw_my_payment", { p_id: id })]);
    const a = await bal(ra);
    check(`approve against ${i % 2 ? "reject" : "take back"}: exactly one happens (${st.status})`, r.filter((x) => !x.error).length === 1 && b.left - a.left === (st.status === "approved" ? 100 : 0) && a.count - b.count === (st.status === "approved" ? 1 : 0), r.map(msg).join(" | "));
  }
  {
    const u = utr(), s = await send("ra", { amount: 200, utr: u }), b = await bal(ra);
    const typed = () => c.own.rpc("record_payment", { p_resident: ra, p_amount: 200, p_method: "upi", p_reference: u, p_paid_on: today, p_note: null, p_idempotency: uid(), p_due_ids: null });
    const r = await Promise.all([approve("mga", s.id), typed()]);
    const again = await approve("mga", s.id), a = await bal(ra);
    check("approved and typed in by hand at once: counted once", b.left - a.left === 200 && a.count - b.count === 1 && !again.error, r.map(msg).join(" | "));
    check("the same UTR cannot be typed in for anyone", /already on receipt/.test(msg(await typed())));
  }
  {
    const list = await Promise.all([300, 400, 500].map((amount) => send("ra", { amount })));
    const b = await bal(ra);
    await Promise.all(list.map((s) => approve("own", s.id)));
    const a = await bal(ra);
    check("three different payments approved at once all land correctly", b.left - a.left === 1200 && a.count - b.count === 3 && a.advance === 0, JSON.stringify([b.left, a.left]));
    check("no fee ever has more paid than it is", a.dues.every((d) => Number(d.outstanding) >= 0));
  }

  console.log("--- rejecting, sending again, reversing");
  const u2 = utr(), s2 = await send("rb", { amount: 5000, utr: u2 });
  check("a reason is needed", /why it is rejected/.test(msg(await reject("mgb", s2.id, " "))));
  const bb = await bal(rb);
  await reject("mgb", s2.id, "Amount is different");
  check("rejecting changes no money and the resident sees why", JSON.stringify(bb) === JSON.stringify(await bal(rb)) && (await mine("rb")).submissions.find((s) => s.id === s2.id).reject_reason === "Amount is different");
  const s3 = await send("rb", { amount: 4500, utr: u2 });
  const page = (await c.mgb.rpc("payment_submissions_page", { p_org: org, p_status: "pending" })).data;
  check("it can be sent again, and the manager is told it was rejected before", !s3.error && page.rows.find((r) => r.id === s3.id)?.before?.same_resident === true, msg(s3));
  const ok3 = await approve("mgb", s3.id);
  const s3b = await bal(rb);
  await c.own.rpc("reverse_payment", { p_payment: ok3.data.payment_id, p_reason: "Bank took it back" });
  const s3c = await bal(rb);
  check("reversing brings the pending fee back and shows as reversed", s3c.left - s3b.left === 4500 && (await mine("rb")).submissions.find((s) => s.id === s3.id).reversed === true);
  check("after a reversal the same transfer can be sent again", !(await send("rb", { amount: 4500, utr: u2 })).error);

  console.log("--- advance, leaving, moving");
  const left = (await bal(rc)).left - (await mine("rc")).waiting;
  const s4 = await send("rc", { amount: left + 750.5, advance: true, account: own.id });
  for (const s of (await mine("rc")).submissions.filter((x) => x.status === "pending")) await approve("mga", s.id);
  const r4 = await bal(rc);
  check("everything paid, the extra is an advance", !s4.error && r4.left === 0 && r4.advance === 750.5, `${msg(s4)} ${JSON.stringify([r4.left, r4.advance])}`);
  await c.own.rpc("create_fee_assignment", { p_resident: rc, p_plan: null, p_label: "Next", p_amount: 1000, p_start: today, p_terms: 1, p_options: { cycle: "once" } });
  const r5 = await bal(rc);
  check("the advance pays the next fee by itself", r5.left === 249.5 && r5.advance === 0, JSON.stringify([r5.left, r5.advance]));
  const s5 = await send("rc", { amount: 249.5 });
  check("check-out waits until it is decided", /waiting to be checked/.test(msg(await c.own.rpc("check_out", { p_resident: rc, p_date: today, p_waive_remaining: true, p_reason: "leaving" }))));
  const mv = await c.own.rpc("move_resident", { p_resident: rc, p_building: B, p_on: today });
  check("after a move the new building's manager decides, not the old one", !mv.error && (await approve("mga", s5.id)).error?.code === "42501" && !(await approve("mgb", s5.id)).error && (await bal(rc)).left === 0, msg(mv));
  check("with everything decided, check-out works", !(await c.own.rpc("check_out", { p_resident: rc, p_date: today, p_waive_remaining: false, p_reason: null })).error);
  await c.own.rpc("change_payment_account", { p_id: bank.id, p_do: "remove" });
  check("a removed method is hidden, but a payment already made to it is accepted", !(await names("rb")).includes("Bank") && !(await send("rb", { account: bank.id, utr: utr() })).error);

  console.log("--- limits, switches, history");
  let refused; for (let i = 0; i < 7 && !refused; i++) { const r = await send("rb", { amount: 1 }); if (r.error) refused = msg(r); }
  check("no more than 5 can wait at once", /5 payments waiting/.test(refused ?? ""), refused);
  await admin.from("resident_portal_permissions").update({ visible: false }).eq("organization_id", org2).eq("field_key", "section:payments");
  check("a property can turn it off", (await c.rx.rpc("my_payments_page")).data === null && (await send("rx", { account: other2.id })).error?.code === "42501");
  await admin.from("role_permissions").delete().eq("organization_id", org).eq("permission_key", "payment_methods.manage").neq("role_id", (await admin.from("roles").select("id").eq("organization_id", org).eq("is_owner", true).single()).data.id);
  check("the owner can take the right to change methods away from managers", (await save(c.mga, org, A, { kind: "upi", label: "x", upi_id: "a1@upi" })).error?.code === "42501");
  const { data: log } = await c.own.from("audit_logs").select("action, actor, new_data").eq("table_name", "payment_submissions").eq("row_id", s1.id).order("id");
  check("the history says who sent it and who approved it", log.length === 2 && log[0].actor === people.ra.id && log[1].new_data.status === "approved" && [people.own.id, people.mga.id].includes(log[1].actor), JSON.stringify(log.map((l) => l.action)));
  const { data: pays } = await admin.from("payments").select("id, amount, payment_allocations(amount)").eq("organization_id", org).is("reversed_at", null);
  const { data: subs } = await admin.from("payment_submissions").select("payment_id, amount, status").eq("organization_id", org);
  const by = new Map(pays.map((p) => [p.id, p]));
  check("every live payment is fully accounted for, and every approval has exactly its own payment", pays.every((p) => p.payment_allocations.reduce((s, a) => s + Math.round(a.amount * 100), 0) <= Math.round(p.amount * 100))
    && subs.filter((s) => s.status === "approved" && by.has(s.payment_id)).every((s) => Number(by.get(s.payment_id).amount) === Number(s.amount)) && subs.filter((s) => s.status !== "approved").every((s) => s.payment_id === null));
} catch (e) { err = e; }
await finish(err);
