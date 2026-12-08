import { test } from "node:test";
import assert from "node:assert/strict";
import { buildFeed, type RawActivity } from "@/lib/activity-text";

const NAMES: Record<string, string> = { a: "alice", b: "bob", c: "carol" };
const ctx = { meId: "a", nameOf: (id: string) => NAMES[id] ?? "someone" };
let t = 1_700_000_000_000;
const row = (actorId: string, entity: string, action: string, before: unknown, after: unknown, entityId: string | null = null, dt = 5000): RawActivity => ({
  id: `r${t}`, at: new Date((t -= dt)), actorId, entity, entityId, action, before, after,
});
const text = (rs: RawActivity[]) => buildFeed(rs, ctx).map((e) => `${e.actorName} ${e.text}`);

test("claims: take, release, reassign, done", () => {
  const out = text([
    row("b", "claim", "taken", null, { itemId: "i1", title: "Gas stove", quantity: 1 }),
    row("b", "claim", "taken", null, { itemId: "i2", title: "Water", quantity: 4 }),
    row("b", "claim", "taken", { quantity: 4 }, { itemId: "i2", title: "Water", quantity: 6 }),
    row("a", "claim", "released", { itemId: "i1", title: "Gas stove", userId: "a" }, null),
    row("a", "claim", "released", { itemId: "i1", title: "Gas stove", userId: "b" }, null),
    row("a", "claim", "reassigned", { itemId: "i3", title: "Pot", userId: "a" }, { userId: "b" }),
    row("b", "claim", "reassigned", { itemId: "i3", title: "Pot", userId: "a" }, { userId: "b" }),
    row("c", "claim", "reassigned", { itemId: "i3", title: "Pot", userId: "a" }, { userId: "b" }),
    row("b", "claim", "done", { status: "todo" }, { status: "done", itemId: "i4", title: "Tent", userId: "b" }),
    row("a", "claim", "done", { status: "todo" }, { status: "done", itemId: "i4", title: "Tent", userId: "b" }),
    row("b", "claim", "done", { status: "todo" }, { status: "done", itemId: "i4", title: "Tent", userId: "a" }),
    row("b", "claim", "reopened", { status: "done" }, { status: "todo", itemId: "i4", title: "Tent", userId: "b" }),
  ]);
  assert.deepEqual(out, [
    "bob took “Gas stove”",
    "bob took 4 of “Water”",
    "bob took more of “Water” (now ×6)",
    "You released “Gas stove”",
    "You removed bob from “Gas stove”",
    "You gave “Pot” to bob",
    "bob took over “Pot” from You",
    "carol moved “Pot” from You to bob",
    "bob marked “Tent” done",
    "You marked bob's “Tent” done",
    "bob marked your “Tent” done",
    "bob reopened “Tent”",
  ]);
});

test("items: added, edited (title/kind/mode/amount/note), cleared, deleted", () => {
  const out = text([
    row("a", "item", "added", null, { title: "Tent", mode: "per_person" }, "i1"),
    row("a", "item", "added", null, { title: "Water", mode: "quantity", quantityTotal: 12 }, "i2", 600_000),
    row("b", "item", "updated", { title: "Tent", type: "buy", mode: "per_person", notes: null, quantityTotal: null }, { title: "Big tent", type: "buy", mode: "per_person", notes: null, quantityTotal: null }, "i1"),
    row("b", "item", "updated", { title: "Pot", type: "buy", mode: "single" }, { title: "Pot", type: "task", mode: "single" }, "i3"),
    row("b", "item", "updated", { title: "Tent", type: "buy", mode: "per_person", quantityTotal: null }, { title: "Tent", type: "buy", mode: "single", quantityTotal: null }, "i1"),
    row("b", "item", "updated", { title: "Water", type: "buy", mode: "quantity", quantityTotal: 12 }, { title: "Water", type: "buy", mode: "quantity", quantityTotal: 20 }, "i2"),
    row("b", "item", "updated", { title: "Mat", type: "buy", mode: "single", notes: null }, { title: "Mat", type: "buy", mode: "single", notes: "blue" }, "i4"),
    row("b", "item", "updated", { title: "Old", notes: "x" }, { title: "Old", notes: "x" }, "i5"), // legacy row
    row("b", "item", "assignments cleared", { title: "Tent", userIds: ["a", "b", "c"], done: 1 }, null, "i1"),
    row("a", "item", "deleted", { title: "Water" }, null, "i2"),
  ]);
  assert.deepEqual(out, [
    "You added “Tent” (everyone brings their own)",
    "You added “Water” (12 needed)",
    "bob renamed “Tent” to “Big tent”",
    "bob changed “Pot” to Task",
    "bob changed “Tent” to one person",
    "bob changed the amount of “Water” from 12 to 20",
    "bob edited the note on “Mat”",
    "bob edited “Old”",
    "bob removed 3 assignments from “Tent” (1 already done)",
    "You deleted “Water”",
  ]);
});

test("a template run collapses into one line, item ids kept for history", () => {
  // newest first, like the database query: Lamp was added last, Tent first
  const rs = ["Lamp", "Beer", "Mat", "Bag", "Tent"].map((title, i) => row("a", "item", "added", null, { title }, `i${i}`, 50));
  rs.push(row("b", "claim", "taken", null, { itemId: "i4", title: "Tent", quantity: 1 }, null, 60000));
  const feed = buildFeed(rs, ctx);
  assert.equal(feed.length, 2);
  assert.equal(feed[0].text, "added 5 items: “Tent”, “Bag”, “Mat” and 2 more");
  assert.equal(feed[0].itemIds.length, 5);
  assert.equal(feed[0].kind, "item/added");
  assert.equal(feed[1].text, "took “Tent”");
  // far apart "added" lines are not merged
  const far = buildFeed([row("a", "item", "added", null, { title: "X" }, "x", 0), row("a", "item", "added", null, { title: "Y" }, "y", 300000)], ctx);
  assert.equal(far.length, 2);
});

test("misc: joins, invites, unknown rows, item ids", () => {
  const feed = buildFeed(
    [
      row("c", "membership", "joined via invite link", null, null, "c"),
      row("a", "invite", "regenerated", null, null),
      row("a", "event", "created", null, { name: "Trip" }),
      row("b", "claim", "taken", null, { itemId: "iX", title: "Pot", quantity: 1 }),
      row("b", "mystery", "happened", null, null),
    ],
    ctx,
  );
  assert.deepEqual(feed.map((e) => e.text), ["joined the event", "made a new invite link", "created the event", "took “Pot”", "mystery happened"]);
  assert.deepEqual(feed[3].itemIds, ["iX"]);
  assert.equal(feed[0].mine, false);
  assert.equal(feed[1].mine, true);
  assert.equal(feed[1].actorName, "You");
});
