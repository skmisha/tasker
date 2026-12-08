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
  const u = await d.signup(db, "Alice@Example.com", "correct horse");
  assert.equal(u.username, "alice@example.com");
  await assert.rejects(d.signup(db, "alice@example.com", "correct horse"), /already exists/);
  await assert.rejects(d.signup(db, "bob@example.com", "short"), /8 characters/);
  for (const bad of ["bob", "bob@", "@example.com", "bo b@example.com", "bob@example"]) {
    await assert.rejects(d.signup(db, bad, "long-enough-1"), /valid email/, bad);
  }
  await assert.rejects(d.checkLogin(db, "alice@example.com", "wrong password"), /Wrong email/);
  await assert.rejects(d.checkLogin(db, "nobody@example.com", "whatever1"), /Wrong email/);
  const again = await d.checkLogin(db, "ALICE@EXAMPLE.COM", "correct horse");
  const { token } = await d.createSession(db, again.id);
  assert.equal((await d.userForSession(db, token))?.id, u.id);
  await d.destroySession(db, token);
  assert.equal(await d.userForSession(db, token), null);
});

test("event creation, invite join, per_person claims, caps, revoke", async () => {
  const db = await getDb();
  const owner = await d.signup(db, "owner1@example.com", "password-1");
  const ev = await d.createEvent(db, owner.id, { name: "Camping" });
  assert.equal((await d.getMembership(db, owner.id, ev.id))?.role, "owner");

  const [tent] = await db
    .insert(items)
    .values({ eventId: ev.id, title: "Tent", mode: "per_person" })
    .returning();

  const bob = await d.signup(db, "bob1@example.com", "password-2");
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
  const carol = await d.signup(db, "carol1@example.com", "password-3");
  await assert.rejects(d.joinWithInvite(db, carol.id, ev.inviteToken), /not valid/);

  // expiry
  await db.update(events).set({ inviteExpiresAt: new Date(Date.now() - 1000) }).where(eq(events.id, ev.id));
  await assert.rejects(d.joinWithInvite(db, carol.id, fresh.inviteToken), /expired/);

  // member cap
  await db.update(events).set({ inviteExpiresAt: new Date(Date.now() + 1e6), inviteMaxMembers: 2 }).where(eq(events.id, ev.id));
  await assert.rejects(d.joinWithInvite(db, carol.id, fresh.inviteToken), /full/);
  assert.equal((await db.select().from(memberships).where(eq(memberships.eventId, ev.id))).length, 2);
});

test("presence: touched viewers are 'here', stale ones are not, and it is per event", async () => {
  const { touchPresence, whoIsHere, createEvent, signup } = d;
  const db = await getDb();
  const tag = Math.random().toString(36).slice(2, 8);
  const a = await signup(db, `pa${tag}@example.com`, "password-1");
  const b = await signup(db, `pb${tag}@example.com`, "password-1");
  const e1 = await createEvent(db, a.id, { name: "One" });
  const e2 = await createEvent(db, a.id, { name: "Two" });
  assert.deepEqual(await whoIsHere(db, e1.id), []);
  await touchPresence(db, e1.id, a.id);
  await touchPresence(db, e1.id, a.id); // repeated heartbeats are one row
  await touchPresence(db, e1.id, b.id);
  assert.deepEqual(await whoIsHere(db, e1.id), [a.id, b.id].sort());
  assert.deepEqual(await whoIsHere(db, e2.id), []);
  const { presence } = await import("@/db/schema");
  const { and, eq } = await import("drizzle-orm");
  await db.update(presence).set({ seenAt: new Date(Date.now() - 60_000) }).where(and(eq(presence.eventId, e1.id), eq(presence.userId, b.id)));
  assert.deepEqual(await whoIsHere(db, e1.id), [a.id]);
});

test("display names: cleaned, limited, fall back to the email's first part", async () => {
  const { nameFor, cleanName } = await import("@/lib/names");
  assert.equal(cleanName("  Misha   K  "), "Misha K");
  assert.equal(cleanName("<b>Bob</b>"), "bBob/b"); // angle brackets are dropped
  assert.equal(cleanName(""), null);
  assert.equal(cleanName("   "), null);
  assert.equal(cleanName("x".repeat(31)), null);
  assert.equal(cleanName("Анна 🏕"), "Анна 🏕");
  assert.equal(nameFor({ displayName: null, username: "mike@example.com" }), "mike");
  assert.equal(nameFor({ displayName: " Mike ", username: "mike@example.com" }), "Mike");
  const db = await getDb();
  const u = await d.signup(db, `n${Math.random().toString(36).slice(2, 8)}@example.com`, "password-1");
  await assert.rejects(d.setDisplayName(db, u.id, "  "), /Name/);
  assert.equal(await d.setDisplayName(db, u.id, "  Misha "), "Misha");
});

test("password reset: needs Telegram, one use, expires, signs out everywhere, same code cannot be guessed", async () => {
  const db = await getDb();
  const n = await import("@/lib/notify");
  const email = `r${Math.random().toString(36).slice(2, 8)}@example.com`;
  const u = await d.signup(db, email, "old-password-1");
  const session = await d.createSession(db, u.id);
  assert.equal(await d.startPasswordReset(db, email), null, "no Telegram = no reset");
  assert.equal(await d.startPasswordReset(db, "nobody@example.com"), null, "unknown email = same null");
  const t = await n.startTelegramLink(db, u.id);
  await n.completeTelegramLink(db, t, "5551");

  const r = await d.startPasswordReset(db, email.toUpperCase());
  assert.ok(r && r.chatId === "5551" && r.token.length >= 20);
  assert.equal(await d.resetTokenValid(db, r.token), true);
  assert.equal(await d.resetTokenValid(db, "x".repeat(32)), false);
  await assert.rejects(d.completePasswordReset(db, r.token, "short"), /8 characters/);
  await d.completePasswordReset(db, r.token, "brand-new-pass");
  await assert.rejects(d.checkLogin(db, email, "old-password-1"), /Wrong/);
  assert.equal((await d.checkLogin(db, email, "brand-new-pass")).id, u.id);
  assert.equal(await d.userForSession(db, session.token), null, "old sessions are gone");
  await assert.rejects(d.completePasswordReset(db, r.token, "another-pass-1"), /expired or was already used/);

  const r2 = await d.startPasswordReset(db, email);
  const { users } = await import("@/db/schema");
  await db.update(users).set({ passwordResetExpires: new Date(Date.now() - 1000) }).where(eq(users.id, u.id));
  await assert.rejects(d.completePasswordReset(db, r2!.token, "another-pass-1"), /expired/);
});
