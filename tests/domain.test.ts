import { test } from "node:test";
import assert from "node:assert/strict";
import { eq } from "drizzle-orm";

process.env.DATABASE_MEMORY = "1";
delete process.env.DATABASE_URL;

import { getDb } from "@/db";
import { activity, claims, events, items, memberships } from "@/db/schema";
import * as d from "@/lib/domain";

test("signup/login/session", async () => {
  const db = await getDb();
  const u = await d.signup(db, "Alice", "correct horse");
  assert.equal(u.username, "alice");
  await assert.rejects(d.signup(db, "alice", "correct horse"), /taken/);
  await assert.rejects(d.signup(db, "bob", "short"), /8 characters/);
  await assert.rejects(d.signup(db, "bob@gmail.com", "long-enough-1"), /not allowed: @/);
  await assert.rejects(d.signup(db, "bo b", "long-enough-1"), /not allowed: space/);
  await assert.rejects(d.signup(db, "ab", "long-enough-1"), /3-32/);
  await assert.rejects(d.checkLogin(db, "alice", "wrong password"), /Wrong/);
  await assert.rejects(d.checkLogin(db, "nobody", "whatever1"), /Wrong/);
  const again = await d.checkLogin(db, "ALICE", "correct horse");
  const { token } = await d.createSession(db, again.id);
  assert.equal((await d.userForSession(db, token))?.id, u.id);
  await d.destroySession(db, token);
  assert.equal(await d.userForSession(db, token), null);
});

test("event creation, invite join, per_person claims, caps, revoke", async () => {
  const db = await getDb();
  const owner = await d.signup(db, "owner1", "password-1");
  const ev = await d.createEvent(db, owner.id, { name: "Camping" });
  assert.equal((await d.getMembership(db, owner.id, ev.id))?.role, "owner");

  const [tent] = await db
    .insert(items)
    .values({ eventId: ev.id, title: "Tent", mode: "per_person" })
    .returning();

  const bob = await d.signup(db, "bob1", "password-2");
  const r = await d.joinWithInvite(db, bob.id, ev.inviteToken);
  assert.equal(r.alreadyMember, false);
  assert.equal((await d.getMembership(db, bob.id, ev.id))?.role, "collaborator");
  const bobClaims = await db.select().from(claims).where(eq(claims.userId, bob.id));
  assert.equal(bobClaims.length, 1);
  assert.equal(bobClaims[0].itemId, tent.id);

  // idempotent
  assert.equal((await d.joinWithInvite(db, bob.id, ev.inviteToken)).alreadyMember, true);
  assert.equal((await db.select().from(claims).where(eq(claims.userId, bob.id))).length, 1);

  // token never appears in the activity feed
  const feed = await db.select().from(activity).where(eq(activity.eventId, ev.id));
  assert.ok(feed.some((a) => a.action === "joined via invite link"));
  assert.ok(!JSON.stringify(feed).includes(ev.inviteToken));

  // only owner regenerates; old link dies
  await assert.rejects(d.regenerateInvite(db, bob.id, ev.id), /Only the owner/);
  const fresh = await d.regenerateInvite(db, owner.id, ev.id);
  assert.notEqual(fresh.inviteToken, ev.inviteToken);
  const carol = await d.signup(db, "carol1", "password-3");
  await assert.rejects(d.joinWithInvite(db, carol.id, ev.inviteToken), /not valid/);

  // expiry
  await db.update(events).set({ inviteExpiresAt: new Date(Date.now() - 1000) }).where(eq(events.id, ev.id));
  await assert.rejects(d.joinWithInvite(db, carol.id, fresh.inviteToken), /expired/);

  // member cap
  await db.update(events).set({ inviteExpiresAt: new Date(Date.now() + 1e6), inviteMaxMembers: 2 }).where(eq(events.id, ev.id));
  await assert.rejects(d.joinWithInvite(db, carol.id, fresh.inviteToken), /full/);
  assert.equal((await db.select().from(memberships).where(eq(memberships.eventId, ev.id))).length, 2);
});
