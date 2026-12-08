import { test } from "node:test";
import assert from "node:assert/strict";
import { eq } from "drizzle-orm";

process.env.DATABASE_MEMORY = "1";
delete process.env.DATABASE_URL;

import { getDb } from "@/db";
import { activity, claims, items } from "@/db/schema";
import * as d from "@/lib/domain";
import * as it from "@/lib/items";

async function setup() {
  const db = await getDb();
  const tag = Math.random().toString(36).slice(2, 8);
  const owner = await d.signup(db, `o${tag}@example.com`, "password-1");
  const bob = await d.signup(db, `b${tag}@example.com`, "password-2");
  const outsider = await d.signup(db, `x${tag}@example.com`, "password-3");
  const ev = await d.createEvent(db, owner.id, { name: "Trip" });
  await d.joinWithInvite(db, bob.id, ev.inviteToken);
  return { db, owner, bob, outsider, ev };
}

test("single item: take, conflict, reassign, done, release", async () => {
  const { db, owner, bob, outsider, ev } = await setup();
  const stove = await it.addItem(db, owner.id, ev.id, { title: "Stove", type: "buy" });
  await assert.rejects(it.addItem(db, outsider.id, ev.id, { title: "Hack" }), /not part/);

  const c = await it.takeItem(db, owner.id, stove.id);
  await assert.rejects(it.takeItem(db, bob.id, stove.id), /Already taken/);

  const moved = await it.reassignClaim(db, bob.id, c.id, bob.id); // any member can reassign
  assert.equal(moved.userId, bob.id);
  await assert.rejects(it.reassignClaim(db, bob.id, c.id, outsider.id), /not part/);

  await assert.rejects(it.setClaimDone(db, outsider.id, c.id, true), /not part/);
  const done = await it.setClaimDone(db, bob.id, c.id, true);
  assert.equal(done.status, "done");
  const [row] = (await it.itemsWithClaims(db, ev.id)).filter((r) => r.item.id === stove.id);
  assert.equal(row.status, "done");

  // moving a done claim reopens it
  const back = await it.reassignClaim(db, owner.id, c.id, owner.id);
  assert.equal(back.status, "todo");

  await it.releaseClaim(db, owner.id, c.id);
  assert.equal((await it.itemsWithClaims(db, ev.id)).find((r) => r.item.id === stove.id)!.status, "unclaimed");

  const acts = await db.select().from(activity).where(eq(activity.eventId, ev.id));
  for (const a of ["added", "taken", "reassigned", "done", "released"]) assert.ok(acts.some((x) => x.action === a), a);
});

test("per_person: everyone gets a claim, late joiners too, own done only", async () => {
  const { db, owner, bob, ev } = await setup();
  const tent = await it.addItem(db, owner.id, ev.id, { title: "Tent", mode: "per_person" });
  const cs = await db.select().from(claims).where(eq(claims.itemId, tent.id));
  assert.equal(cs.length, 2);

  const bobs = cs.find((c) => c.userId === bob.id)!;
  await assert.rejects(it.reassignClaim(db, owner.id, bobs.id, owner.id), /their own/);
  await it.setClaimDone(db, bob.id, bobs.id, true);
  const mine = cs.find((c) => c.userId === owner.id)!;
  await assert.rejects(it.setClaimDone(db, bob.id, mine.id, true), /holder or the owner/);
  await it.setClaimDone(db, owner.id, bobs.id, false); // owner may

  const late = await d.signup(db, `l${Math.random().toString(36).slice(2, 8)}@example.com`, "password-4");
  await d.joinWithInvite(db, late.id, ev.inviteToken);
  assert.equal((await db.select().from(claims).where(eq(claims.itemId, tent.id))).length, 3);
  assert.equal((await it.itemsWithClaims(db, ev.id))[0].status, "claimed");
});

test("quantity: partial coverage, cap, merge on reassign", async () => {
  const { db, owner, bob, ev } = await setup();
  const water = await it.addItem(db, owner.id, ev.id, { title: "Water", type: "buy", mode: "quantity", quantityTotal: 12 });
  await assert.rejects(it.addItem(db, owner.id, ev.id, { title: "Bad", mode: "quantity", quantityTotal: 0 }), /at least 1/);
  const status = async () => (await it.itemsWithClaims(db, ev.id)).find((r) => r.item.id === water.id)!.status;

  assert.equal(await status(), "unclaimed");
  const a = await it.takeItem(db, owner.id, water.id, 4);
  assert.equal(await status(), "partial");
  await assert.rejects(it.takeItem(db, bob.id, water.id, 9), /Only 8 left/);
  const b = await it.takeItem(db, bob.id, water.id, 8);
  assert.equal(await status(), "claimed");
  await assert.rejects(it.takeItem(db, bob.id, water.id, 1), /fully covered/);

  const merged = await it.reassignClaim(db, owner.id, a.id, bob.id);
  assert.equal(merged.quantity, 12);
  assert.equal(merged.id, b.id);
  assert.equal((await db.select().from(claims).where(eq(claims.itemId, water.id))).length, 1);
});

test("concurrent take of a single item: exactly one winner", async () => {
  const { db, owner, bob, ev } = await setup();
  const item = await it.addItem(db, owner.id, ev.id, { title: "Cooler" });
  const res = await Promise.allSettled([it.takeItem(db, owner.id, item.id), it.takeItem(db, bob.id, item.id)]);
  assert.equal(res.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal((await db.select().from(claims).where(eq(claims.itemId, item.id))).length, 1);
});

test("update/delete rules and cascade", async () => {
  const { db, owner, bob, ev } = await setup();
  const item = await it.addItem(db, owner.id, ev.id, { title: "Pot" });
  const c = await it.takeItem(db, bob.id, item.id);
  assert.equal((await it.updateItem(db, bob.id, item.id, { title: "Big pot", notes: "5L" })).title, "Big pot");
  await assert.rejects(it.updateItem(db, bob.id, item.id, { title: " " }), /required/);
  await assert.rejects(it.deleteItem(db, bob.id, item.id), /Only the owner/);
  await it.deleteItem(db, owner.id, item.id);
  assert.equal((await db.select().from(claims).where(eq(claims.id, c.id))).length, 0);
});

test("camping template", async () => {
  const { db, owner, bob, ev } = await setup();
  await it.addCampingTemplate(db, owner.id, ev.id);
  const all = await it.itemsWithClaims(db, ev.id);
  assert.equal(all.length, it.CAMPING_TEMPLATE.length);
  const perPerson = all.filter((r) => r.item.mode === "per_person");
  assert.ok(perPerson.length >= 4);
  assert.ok(perPerson.every((r) => r.claims.some((c) => c.userId === bob.id)));
});

test("edit: change kind, notes, title freely", async () => {
  const { db, owner, bob, ev } = await setup();
  const item = await it.addItem(db, owner.id, ev.id, { title: "Wood", type: "buy" });
  const u = await it.updateItem(db, bob.id, item.id, { title: "Firewood", notes: "dry", type: "task" });
  assert.deepEqual([u.title, u.notes, u.type, u.mode], ["Firewood", "dry", "task", "single"]);
  await assert.rejects(it.updateItem(db, bob.id, item.id, { title: "" }), /required/);
});

test("edit: everyone -> one person clears 2+ assignments, keeps a lone one", async () => {
  const { db, owner, bob, ev } = await setup();
  const tent = await it.addItem(db, owner.id, ev.id, { title: "Tent", mode: "per_person" });
  assert.equal((await db.select().from(claims).where(eq(claims.itemId, tent.id))).length, 2);
  const u = await it.updateItem(db, owner.id, tent.id, { mode: "single" });
  assert.equal(u.mode, "single");
  assert.equal((await db.select().from(claims).where(eq(claims.itemId, tent.id))).length, 0);
  const acts = await db.select().from(activity).where(eq(activity.eventId, ev.id));
  assert.ok(acts.some((a) => a.action === "assignments cleared"));
  // now anyone can take it again
  await it.takeItem(db, bob.id, tent.id);
  // one claim survives a switch back and forth
  const stove = await it.addItem(db, owner.id, ev.id, { title: "Stove" });
  await it.takeItem(db, bob.id, stove.id);
  await it.updateItem(db, owner.id, stove.id, { mode: "single", type: "task" });
  assert.equal((await db.select().from(claims).where(eq(claims.itemId, stove.id))).length, 1);
});

test("edit: one person -> everyone adds a claim for every member, keeps the holder's", async () => {
  const { db, owner, bob, ev } = await setup();
  const mat = await it.addItem(db, owner.id, ev.id, { title: "Mat" });
  const c = await it.takeItem(db, bob.id, mat.id);
  await it.setClaimDone(db, bob.id, c.id, true);
  await it.updateItem(db, owner.id, mat.id, { mode: "per_person" });
  const cs = await db.select().from(claims).where(eq(claims.itemId, mat.id));
  assert.equal(cs.length, 2);
  assert.equal(cs.find((x) => x.userId === bob.id)!.status, "done"); // kept as it was
  assert.equal(cs.find((x) => x.userId === owner.id)!.status, "todo");
  // reassign is disabled for per-person items
  await assert.rejects(it.reassignClaim(db, owner.id, cs[0].id, bob.id), /their own/);
});

test("edit: quantity rules", async () => {
  const { db, owner, bob, ev } = await setup();
  const water = await it.addItem(db, owner.id, ev.id, { title: "Water", mode: "quantity", quantityTotal: 10 });
  await it.takeItem(db, owner.id, water.id, 4);
  await it.takeItem(db, bob.id, water.id, 3);
  await assert.rejects(it.updateItem(db, owner.id, water.id, { quantityTotal: 6 }), /lower than the 7/);
  assert.equal((await it.updateItem(db, owner.id, water.id, { quantityTotal: 7 })).quantityTotal, 7);
  assert.equal((await it.itemsWithClaims(db, ev.id)).find((r) => r.item.id === water.id)!.status, "claimed");
  await assert.rejects(it.updateItem(db, owner.id, water.id, { mode: "quantity", quantityTotal: 0 }), /at least 1/);

  // single -> quantity needs an amount; keeps the holder
  const pot = await it.addItem(db, owner.id, ev.id, { title: "Pot" });
  await it.takeItem(db, bob.id, pot.id);
  await assert.rejects(it.updateItem(db, owner.id, pot.id, { mode: "quantity" }), /at least 1/);
  await it.updateItem(db, owner.id, pot.id, { mode: "quantity", quantityTotal: 3 });
  const row = (await it.itemsWithClaims(db, ev.id)).find((r) => r.item.id === pot.id)!;
  assert.equal(row.status, "partial");
  // quantity -> single with several holders clears them; quantity of a lone holder resets to 1
  await it.takeItem(db, owner.id, pot.id, 2);
  await it.updateItem(db, owner.id, pot.id, { mode: "single" });
  assert.equal((await db.select().from(claims).where(eq(claims.itemId, pot.id))).length, 0);
  const jug = await it.addItem(db, owner.id, ev.id, { title: "Jug", mode: "quantity", quantityTotal: 5 });
  await it.takeItem(db, bob.id, jug.id, 4);
  await it.updateItem(db, owner.id, jug.id, { mode: "single" });
  const [only] = await db.select().from(claims).where(eq(claims.itemId, jug.id));
  assert.equal(only.quantity, 1);
  assert.equal((await db.select().from(items).where(eq(items.id, jug.id)))[0].quantityTotal, null);
});

test("importItems: adds valid rows, skips problems and duplicates, creates claims for everyone, logs each", async () => {
  const { db, owner, ev } = await setup();
  const csv = "title;kind;who;amount\nTent;bring;everyone;\nTENT;bring;one;\nWater;bring;split;12\n;bring;one;\nBad;wizard;one;\nBook;task;one;\n";
  const r = await it.importItems(db, owner.id, ev.id, csv);
  assert.deepEqual(r, { added: 3, duplicates: 1, invalid: 2 });
  const rows = await it.itemsWithClaims(db, ev.id);
  assert.deepEqual(rows.map((x) => x.item.title).sort(), ["Book", "Tent", "Water"]);
  const tent = rows.find((x) => x.item.title === "Tent")!;
  assert.equal(tent.item.mode, "per_person");
  assert.equal(tent.claims.length, 2); // owner + bob
  assert.equal(rows.find((x) => x.item.title === "Water")!.item.quantityTotal, 12);
  const logged = await db.select().from(activity).where(eq(activity.eventId, ev.id));
  assert.equal(logged.filter((a) => a.action === "added").length, 3);
  assert.deepEqual(await it.importItems(db, owner.id, ev.id, csv), { added: 0, duplicates: 4, invalid: 2 });
  assert.equal((await it.importItems(db, owner.id, ev.id, "Tent", false)).added, 1);
});

test("importItems: non-members cannot import; empty, oversized and huge input is rejected", async () => {
  const { db, owner, outsider, ev } = await setup();
  await assert.rejects(it.importItems(db, outsider.id, ev.id, "Tent"), /not part/);
  await assert.rejects(it.importItems(db, owner.id, ev.id, "  \n "), /No items/);
  await assert.rejects(it.importItems(db, owner.id, ev.id, "x".repeat(200_001)), /too big/);
  await assert.rejects(it.importItems(db, owner.id, ev.id, Array.from({ length: 201 }, (_, i) => "i" + i).join("\n")), /Too many/);
});
