// Integration check for Phase 2 (building structure) against the REAL Supabase project.
// Usage: node --env-file=.env.local scripts/verify-structure.mjs
import { admin, check, finish, makeOrg, makeUser, addMember, signIn } from "./lib/harness.mjs";

try {
  const orgA = await makeOrg("a");
  const orgB = await makeOrg("b");
  const [ownerA, mgrA, staffA, ownerB] = await Promise.all([makeUser("ownera"), makeUser("mgra"), makeUser("staffa"), makeUser("ownerb")]);
  await addMember(orgA, ownerA, "Owner");
  const mgrMember = await addMember(orgA, mgrA, "Manager");
  const staffMember = await addMember(orgA, staffA, "Staff");
  await addMember(orgB, ownerB, "Owner");

  const cOwner = await signIn(ownerA);
  const cMgr = await signIn(mgrA);
  const cStaff = await signIn(staffA);
  const cOwnerB = await signIn(ownerB);

  // catalogue seeded for new organizations
  const { data: cats } = await cOwner.from("catalog_items").select("id, kind, name, bed_limit").eq("organization_id", orgA);
  check("default room categories and area types are seeded", (cats ?? []).some((c) => c.kind === "room_category") && (cats ?? []).some((c) => c.kind === "area_type"));
  const category = cats.find((c) => c.kind === "room_category" && c.name === "Four sharing").id;

  // UNEVEN layout: floor 1 has 2 rooms (3 and 1 beds), floor 2 has 1 room with 5 beds, floor 3 is empty
  const layout = {
    floors: [
      { label: "Ground", rooms: [{ label: "101", category_id: category, beds: ["A", "B", "C"] }, { label: "102", beds: ["A"] }] },
      { label: "First", rooms: [{ label: "201", beds: ["1", "2", "3", "4", "5"] }] },
      { label: "Terrace", rooms: [] },
    ],
  };

  const created = await cMgr.rpc("create_building_with_layout", { p_org: orgA, p_name: "Block One", p_code: "B1", p_address: "", p_layout: layout });
  check("manager can create a building with an uneven layout", !created.error && !!created.data, created.error?.message);
  const b1 = created.data;

  const { data: stats } = await cMgr.from("building_stats").select("*").eq("building_id", b1).single();
  check("stats are derived from real rows (3 floors, 3 rooms, 9 beds)", stats?.floors == 3 && stats?.rooms == 3 && stats?.beds == 9, JSON.stringify(stats));
  check("manager automatically gets access to the building they created", (await cMgr.from("buildings").select("id").eq("id", b1)).data?.length === 1);
  check("owner also sees it", (await cOwner.from("buildings").select("id").eq("id", b1)).data?.length === 1);

  // permissions
  const s1 = await cStaff.rpc("create_building_with_layout", { p_org: orgA, p_name: "Nope", p_code: "", p_address: "", p_layout: { floors: [] } });
  check("staff (no buildings.manage) cannot create buildings", s1.error?.code === "42501", s1.error?.code);
  const s2 = await cOwnerB.rpc("add_layout_to_building", { p_building: b1, p_layout: { floors: [{ label: "Hack", rooms: [] }] } });
  check("another organization's owner cannot add floors", s2.error?.code === "42501", s2.error?.code);

  // atomic rollback: duplicate room label => nothing is created
  const dup = await cOwner.rpc("create_building_with_layout", {
    p_org: orgA, p_name: "Block Dup", p_code: "", p_address: "",
    p_layout: { floors: [{ label: "G", rooms: [{ label: "1", beds: ["A"] }, { label: "1", beds: ["A"] }] }] },
  });
  check("duplicate room label in one building is rejected", dup.error?.code === "23505", dup.error?.code);
  const { data: leftovers } = await admin.from("buildings").select("id").eq("organization_id", orgA).eq("name", "Block Dup");
  check("failed layout creation rolls back completely (no half-built building)", (leftovers ?? []).length === 0);

  // limits
  const big = await cOwner.rpc("create_building_with_layout", {
    p_org: orgA, p_name: "Too Big", p_code: "", p_address: "",
    p_layout: { floors: [{ label: "G", rooms: [{ label: "1", beds: Array.from({ length: 101 }, (_, i) => `b${i}`) }] }] },
  });
  check("more than 100 beds in a room is rejected", big.error?.code === "22023", big.error?.code);

  // cross-building / cross-org integrity (as service role, i.e. even a server bug cannot break it)
  const { data: b2row } = await admin.from("buildings").insert({ organization_id: orgA, name: "Block Two" }).select("id").single();
  const { data: rooms } = await admin.from("rooms").select("id, label").eq("building_id", b1);
  const room101 = rooms.find((r) => r.label === "101");
  const badBed = await admin.from("beds").insert({ organization_id: orgA, building_id: b2row.id, room_id: room101.id, label: "X" });
  check("a bed cannot reference a room from a different building", badBed.error?.code === "23503", badBed.error?.code);
  const { data: floorsB1 } = await admin.from("floors").select("id").eq("building_id", b1).limit(1);
  const badRoom = await admin.from("rooms").insert({ organization_id: orgA, building_id: b2row.id, floor_id: floorsB1[0].id, label: "Z1" });
  check("a room cannot reference a floor from a different building", badRoom.error?.code === "23503", badRoom.error?.code);
  const badOrg = await admin.from("floors").insert({ organization_id: orgB, building_id: b1, label: "Evil" });
  check("a floor cannot be attached to another organization's building", badOrg.error?.code === "23503", badOrg.error?.code);

  // duplicate bed label in a room
  const dupBed = await cOwner.from("beds").insert({ organization_id: orgA, building_id: b1, room_id: room101.id, label: "a" });
  check("duplicate bed name in the same room is rejected (case-insensitive)", dupBed.error?.code === "23505", dupBed.error?.code);

  // a room type limits the beds: Single 1, Double 2, Triple 3, Four 4, Dormitory any number
  const type = (name) => cats.find((c) => c.name === name).id;
  check("each room type knows its number of beds", ["Single sharing", "Double sharing", "Triple sharing", "Four sharing", "Dormitory"].map((n) => cats.find((c) => c.name === n)?.bed_limit ?? "any").join() === "1,2,3,4,any");
  const tooMany = await cOwner.rpc("create_building_with_layout", { p_org: orgA, p_name: "Too Full", p_code: "", p_address: "", p_layout: { floors: [{ label: "G", rooms: [{ label: "1", category_id: type("Double sharing"), beds: ["A", "B", "C"] }] }] } });
  check("a double sharing room with 3 beds is refused, and nothing is created", tooMany.error?.code === "23514" && /only 2 beds/.test(tooMany.error.message) && (await admin.from("buildings").select("id").eq("organization_id", orgA).eq("name", "Too Full")).data.length === 0, tooMany.error?.message);
  const limits = await cOwner.rpc("create_building_with_layout", { p_org: orgA, p_name: "Limits", p_code: "", p_address: "", p_layout: { floors: [{ label: "G", rooms: [
    { label: "D", category_id: type("Double sharing"), beds: ["A", "B"] }, { label: "N", beds: ["A", "B", "C"] }, { label: "H", category_id: type("Double sharing"), beds: ["A"] }, { label: "DORM", category_id: type("Dormitory"), beds: ["A", "B", "C", "D", "E", "F"] }] }] } });
  check("rooms at or under their limit, and a dormitory with many beds, are fine", !limits.error, limits.error?.message);
  const lr = Object.fromEntries((await admin.from("rooms").select("id, label").eq("building_id", limits.data)).data.map((r) => [r.label, r.id]));
  const addBed = (room, label) => cOwner.from("beds").insert({ organization_id: orgA, building_id: limits.data, room_id: lr[room], label }).select("id").single();
  const third = await addBed("D", "C");
  check("a third bed cannot be added to a double sharing room", third.error?.code === "23514", third.error?.message);
  const race = await Promise.all([addBed("H", "B"), addBed("H", "C")]);
  check("two people adding the last bed at the same moment: only one succeeds", race.filter((r) => !r.error).length === 1);
  const setType = (room, name) => cOwner.from("rooms").update({ category_id: name ? type(name) : null }).eq("id", lr[room]);
  const small = await setType("N", "Double sharing");
  check("a room with 3 beds cannot become double sharing", small.error?.code === "23514" && /Remove 1 bed first/.test(small.error.message), small.error?.message);
  check("...but can become triple sharing", !(await setType("N", "Triple sharing")).error);
  await setType("D", "Triple sharing");
  const extra = await addBed("D", "C");
  check("after choosing a bigger type the bed can be added", !extra.error, extra.error?.message);
  await cOwner.from("beds").update({ archived_at: new Date().toISOString() }).eq("id", extra.data.id);
  check("after removing a bed the smaller type fits again", !(await setType("D", "Double sharing")).error);
  const back = await admin.from("beds").update({ archived_at: null }).eq("id", extra.data.id);
  check("a removed bed cannot come back into a full room", back.error?.code === "23514", back.error?.message);
  check("renaming a bed in a full room still works", !(await cOwner.from("beds").update({ label: "Z" }).eq("room_id", lr.D).eq("label", "A")).error);

  // archive guards
  const floors = (await cOwner.from("floors").select("id, label").eq("building_id", b1)).data;
  const ground = floors.find((f) => f.label === "Ground");
  const a1 = await cOwner.from("floors").update({ archived_at: new Date().toISOString() }).eq("id", ground.id);
  check("cannot archive a floor that still has rooms", a1.error?.code === "23514", a1.error?.code);
  const a2 = await cOwner.from("rooms").update({ archived_at: new Date().toISOString() }).eq("id", room101.id);
  check("cannot archive a room that still has beds", a2.error?.code === "23514", a2.error?.code);
  const bedsOf101 = (await cOwner.from("beds").select("id").eq("room_id", room101.id)).data;
  for (const b of bedsOf101) await cOwner.from("beds").update({ archived_at: new Date().toISOString() }).eq("id", b.id);
  const a3 = await cOwner.from("rooms").update({ archived_at: new Date().toISOString() }).eq("id", room101.id);
  check("a room can be archived once its beds are archived", !a3.error);
  const { data: stats2 } = await cOwner.from("building_stats").select("rooms, beds").eq("building_id", b1).single();
  check("stats update after archiving (2 rooms, 6 beds)", stats2?.rooms == 2 && stats2?.beds == 6, JSON.stringify(stats2));
  // label can be reused after archiving
  const reuse = await cOwner.from("rooms").insert({ organization_id: orgA, building_id: b1, floor_id: ground.id, label: "101" });
  check("an archived room's name can be reused", !reuse.error, reuse.error?.message);

  // hard deletes are not possible for clients
  const del = await cOwner.from("rooms").delete().eq("id", room101.id).select();
  check("clients cannot hard-delete rooms", !!del.error || (del.data ?? []).length === 0);

  // building access for managers is per building and atomic
  const set1 = await cOwner.rpc("set_member_buildings", { p_member: mgrMember, p_buildings: [b2row.id] });
  check("owner can reassign a manager's buildings", !set1.error, set1.error?.message);
  const mgrSees = (await cMgr.from("buildings").select("id")).data.map((b) => b.id);
  check("manager now sees exactly the newly assigned building", mgrSees.length === 1 && mgrSees[0] === b2row.id);
  const set2 = await cOwner.rpc("set_member_buildings", { p_member: mgrMember, p_buildings: [b1, b2row.id] });
  check("one manager can have several buildings", !set2.error && (await cMgr.from("buildings").select("id")).data.length === 2);
  const { data: bOther } = await admin.from("buildings").insert({ organization_id: orgB, name: "Other org" }).select("id").single();
  const set3 = await cOwner.rpc("set_member_buildings", { p_member: mgrMember, p_buildings: [bOther.id] });
  check("cannot assign a building from another organization", set3.error?.code === "23503", set3.error?.code);
  const stillTwo = (await cMgr.from("buildings").select("id")).data.length === 2;
  check("a failed reassignment leaves access unchanged", stillTwo);
  const set4 = await cMgr.rpc("set_member_buildings", { p_member: staffMember, p_buildings: [b1] });
  check("a manager without members.manage cannot grant access", set4.error?.code === "42501", set4.error?.code);
  await finish();
} catch (e) {
  await finish(e);
}
