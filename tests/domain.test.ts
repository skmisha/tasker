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

test("member icons: everyone in an event gets a different one; changing is refused when taken", async () => {
  const { ICONS } = await import("@/lib/icons");
  const { memberships } = await import("@/db/schema");
  const db = await getDb();
  const tag = Math.random().toString(36).slice(2, 8);
  const owner = await d.signup(db, `io${tag}@example.com`, "password-1");
  const ev = await d.createEvent(db, owner.id, { name: "Icons" });
  const ids = [owner.id];
  for (let i = 0; i < 7; i++) {
    const u = await d.signup(db, `i${i}${tag}@example.com`, "password-1");
    await d.joinWithInvite(db, u.id, ev.inviteToken);
    ids.push(u.id);
  }
  const rows = await db.select().from(memberships).where(eq(memberships.eventId, ev.id));
  const icons = rows.map((r) => r.icon);
  assert.equal(icons.length, 8);
  assert.ok(icons.every((i) => i && (ICONS as readonly string[]).includes(i)), "all valid icons");
  assert.equal(new Set(icons).size, 8, "all different");

  const mine = rows.find((r) => r.userId === ids[0])!.icon!;
  const theirs = rows.find((r) => r.userId === ids[1])!.icon!;
  await assert.rejects(d.setMemberIcon(db, ids[0], ev.id, theirs), /already has that icon/);
  await assert.rejects(d.setMemberIcon(db, ids[0], ev.id, "💩"), /Pick an icon/);
  const free = ICONS.find((i) => !icons.includes(i))!;
  await d.setMemberIcon(db, ids[0], ev.id, free);
  await d.setMemberIcon(db, ids[0], ev.id, free); // choosing your own again is fine
  await d.setMemberIcon(db, ids[1], ev.id, mine); // and the released one is free for others
  const stranger = await d.signup(db, `st${tag}@example.com`, "password-1");
  await assert.rejects(d.setMemberIcon(db, stranger.id, ev.id, ICONS[20]), /not part/);
  // another event can reuse the same icons
  const ev2 = await d.createEvent(db, owner.id, { name: "Other" });
  const [m2] = await db.select().from(memberships).where(eq(memberships.eventId, ev2.id));
  assert.ok(m2.icon);
});

test("migration 0005 gives existing members distinct icons per event, in joining order", async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  const fs = await import("node:fs");
  const pg = new PGlite();
  const files = fs.readdirSync("drizzle").filter((f) => f.endsWith(".sql")).sort();
  const run = async (f: string) => {
    for (const stmt of fs.readFileSync(`drizzle/${f}`, "utf8").split("--> statement-breakpoint")) if (stmt.trim()) await pg.exec(stmt);
  };
  for (const f of files.filter((f) => f < "0005")) await run(f);
  const U = (n: number) => `00000000-0000-0000-0000-00000000000${n}`;
  const E = (n: number) => `10000000-0000-0000-0000-00000000000${n}`;
  for (let n = 1; n <= 3; n++) await pg.exec(`INSERT INTO users (id, username, password_hash) VALUES ('${U(n)}','u${n}@x.com','h')`);
  for (let e = 1; e <= 2; e++) await pg.exec(`INSERT INTO events (id, name, owner_id, invite_token, invite_expires_at, invite_max_members) VALUES ('${E(e)}','e${e}','${U(1)}','t${e}', now(), 8)`);
  await pg.exec(`INSERT INTO memberships (user_id, event_id, role, joined_at) VALUES ('${U(1)}','${E(1)}','owner', now() - interval '3 day'), ('${U(2)}','${E(1)}','collaborator', now() - interval '2 day'), ('${U(3)}','${E(1)}','collaborator', now() - interval '1 day'), ('${U(1)}','${E(2)}','owner', now())`);
  await run(files.find((f) => f.startsWith("0005"))!);
  const r = await pg.query<{ user_id: string; event_id: string; icon: string }>(`SELECT user_id, event_id, icon FROM memberships ORDER BY event_id, joined_at`);
  assert.deepEqual(r.rows.map((x) => x.icon), ["🦊", "🐻", "🦉", "🦊"]);
  await assert.rejects(pg.exec(`UPDATE memberships SET icon = '🦊' WHERE user_id = '${U(2)}' AND event_id = '${E(1)}'`), /unique|duplicate/i);
});

test("every member icon has a drawing, all different, all real files", async () => {
  const { ICONS, iconSrc } = await import("@/lib/icons");
  const fs = await import("node:fs");
  const srcs = ICONS.map((i) => iconSrc(i));
  assert.ok(srcs.every((s) => s && fs.existsSync(`public${s}`) && fs.statSync(`public${s}`).size > 1000), "files exist");
  assert.equal(new Set(srcs).size, ICONS.length);
  assert.equal(iconSrc("💩"), null);
  assert.equal(iconSrc(null), null);
});
