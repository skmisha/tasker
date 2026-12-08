import { test } from "node:test";
import assert from "node:assert/strict";
import { eq } from "drizzle-orm";

process.env.DATABASE_MEMORY = "1";
delete process.env.DATABASE_URL;

import { getDb } from "@/db";
import { activity, users } from "@/db/schema";
import * as d from "@/lib/domain";
import * as it from "@/lib/items";
import * as n from "@/lib/notify";

async function setup() {
  const db = await getDb();
  const tag = Math.random().toString(36).slice(2, 8);
  const owner = await d.signup(db, `owner${tag}@example.com`, "password-1");
  const bob = await d.signup(db, `bob${tag}@example.com`, "password-2");
  const carol = await d.signup(db, `carol${tag}@example.com`, "password-3");
  const ev = await d.createEvent(db, owner.id, { name: "Trip" });
  await d.joinWithInvite(db, bob.id, ev.inviteToken);
  await d.joinWithInvite(db, carol.id, ev.inviteToken);
  // everything so far is "old news"
  await db.update(activity).set({ notified: true }).where(eq(activity.eventId, ev.id));
  const sent: { chat: string; text: string }[] = [];
  const send: n.Send = async (chat, text) => (sent.push({ chat, text }), { ok: true });
  const link = async (u: { id: string }, chat: string) => {
    const t = await n.startTelegramLink(db, u.id);
    await n.completeTelegramLink(db, t, chat);
  };
  return { db, owner, bob, carol, ev, sent, send, link };
}

test("linking: one-time code, expiry, wrong code, one chat per account, disconnect", async () => {
  const { db, owner, bob } = await setup();
  const t = await n.startTelegramLink(db, owner.id);
  assert.equal(await n.completeTelegramLink(db, "nope-nope-nope", "1"), null);
  assert.equal(await n.completeTelegramLink(db, t, "111"), owner.username);
  assert.equal(await n.completeTelegramLink(db, t, "111"), null, "a code works once");
  assert.deepEqual(await n.telegramStatus(db, owner.id), { linked: true, pending: false });
  // the same chat moves to another account
  const t2 = await n.startTelegramLink(db, bob.id);
  await n.completeTelegramLink(db, t2, "111");
  assert.equal((await n.telegramStatus(db, owner.id)).linked, false);
  assert.equal((await n.telegramStatus(db, bob.id)).linked, true);
  // expiry
  const t3 = await n.startTelegramLink(db, owner.id);
  await db.update(users).set({ telegramLinkExpires: new Date(Date.now() - 1000) }).where(eq(users.id, owner.id));
  assert.equal(await n.completeTelegramLink(db, t3, "222"), null);
  await n.unlinkTelegram(db, bob.id);
  assert.equal((await n.telegramStatus(db, bob.id)).linked, false);
});

test("webhook handler: /start <code> links, bad code explains, /stop unlinks, groups ignored", async () => {
  const { db, owner } = await setup();
  const replies: string[] = [];
  const reply = async (_: string, t: string) => void replies.push(t);
  const t = await n.startTelegramLink(db, owner.id);
  await n.handleTelegramUpdate(db, { message: { text: `/start ${t}`, chat: { id: 777, type: "private" } } }, reply);
  assert.match(replies[0], /Connected to/);
  await n.handleTelegramUpdate(db, { message: { text: "/start whatever1234", chat: { id: 777, type: "private" } } }, reply);
  assert.match(replies[1], /expired/);
  await n.handleTelegramUpdate(db, { message: { text: "/start", chat: { id: 777, type: "private" } } }, reply);
  assert.match(replies[2], /press “Connect Telegram”/);
  await n.handleTelegramUpdate(db, { message: { text: `/start ${t}`, chat: { id: 5, type: "group" } } }, reply);
  assert.equal(replies.length, 3, "group chats are ignored");
  await n.handleTelegramUpdate(db, { message: { text: "/stop@tasker_bot", chat: { id: 777, type: "private" } } }, reply);
  assert.match(replies[3], /off/);
  assert.equal((await n.telegramStatus(db, owner.id)).linked, false);
  await n.handleTelegramUpdate(db, {} as n.TgUpdate, reply); // garbage does not throw
});

test("who is told: handover, removal, edit, delete; never the actor; only linked people", async () => {
  const { db, owner, bob, carol, ev, sent, send, link } = await setup();
  await link(owner, "c-owner");
  await link(bob, "c-bob");
  // carol is not linked

  const stove = await it.addItem(db, owner.id, ev.id, { title: "Stove", type: "buy" });
  const c = await it.takeItem(db, owner.id, stove.id);
  await n.dispatchNotifications(db, ev.id, "https://x.test", send);
  assert.equal(sent.length, 0, "taking your own item tells nobody");

  await it.reassignClaim(db, owner.id, c.id, bob.id); // owner gives it to bob
  assert.equal(await n.dispatchNotifications(db, ev.id, "https://x.test", send), 1);
  assert.equal(sent[0].chat, "c-bob");
  assert.match(sent[0].text, /^Trip\nowner\w* gave “Stove” to You\nhttps:\/\/x\.test\/events\/[0-9a-f-]+$/);

  assert.equal(await n.dispatchNotifications(db, ev.id, "https://x.test", send), 0, "rows are only handled once");

  await it.updateItem(db, carol.id, stove.id, { title: "Gas stove" }); // carol edits bob's item
  await n.dispatchNotifications(db, ev.id, "https://x.test", send);
  assert.equal(sent.length, 2);
  assert.match(sent[1].text, /carol\w* renamed “Stove” to “Gas stove”/);
  assert.equal(sent[1].chat, "c-bob");

  await it.releaseClaim(db, owner.id, (await it.itemsWithClaims(db, ev.id))[0].claims[0].id); // owner removes bob
  await n.dispatchNotifications(db, ev.id, "https://x.test", send);
  assert.match(sent[2].text, /removed You from “Gas stove”/);

  // delete: holders learn about it even though their claims are gone
  const pot = await it.addItem(db, owner.id, ev.id, { title: "Pot" });
  await it.takeItem(db, bob.id, pot.id);
  await n.dispatchNotifications(db, ev.id, "https://x.test", send);
  const before = sent.length;
  await it.deleteItem(db, owner.id, pot.id);
  await n.dispatchNotifications(db, ev.id, "https://x.test", send);
  assert.equal(sent.length, before + 1);
  assert.match(sent[before].text, /deleted “Pot”/);
  assert.equal(sent[before].chat, "c-bob");
});

test("owner hears about joins; a blocked chat is unlinked; no token = rows marked, nothing sent", async () => {
  const { db, owner, ev, sent, send, link } = await setup();
  await link(owner, "c-owner");
  const dave = await d.signup(db, `dave${Math.random().toString(36).slice(2, 6)}@example.com`, "password-4");
  await d.joinWithInvite(db, dave.id, ev.inviteToken);
  await n.dispatchNotifications(db, ev.id, "https://x.test", send);
  assert.match(sent[0].text, /dave\w* joined the event/);
  assert.equal(sent[0].chat, "c-owner");

  await d.regenerateInvite(db, owner.id, ev.id);
  const stove = await it.addItem(db, dave.id, ev.id, { title: "Lamp" });
  const cl = await it.takeItem(db, dave.id, stove.id);
  await it.reassignClaim(db, dave.id, cl.id, owner.id);
  const gone: n.Send = async () => ({ ok: false, gone: true });
  await n.dispatchNotifications(db, ev.id, "https://x.test", gone);
  assert.equal((await n.telegramStatus(db, owner.id)).linked, false, "chat that blocked the bot is forgotten");

  // unconfigured server: default sender, no env -> marks rows, sends nothing, throws nothing
  delete process.env.TELEGRAM_BOT_TOKEN;
  await it.updateItem(db, owner.id, stove.id, { title: "Lamp 2" });
  assert.equal(await n.dispatchNotifications(db, ev.id, "https://x.test"), 0);
  const left = await db.select().from(activity).where(eq(activity.eventId, ev.id));
  assert.ok(left.every((r) => r.notified));
});

test("webhook secret check", () => {
  process.env.TELEGRAM_WEBHOOK_SECRET = "s3cret-value";
  assert.equal(n.webhookSecretOk("s3cret-value"), true);
  assert.equal(n.webhookSecretOk("s3cret-valuf"), false);
  assert.equal(n.webhookSecretOk("short"), false);
  assert.equal(n.webhookSecretOk(null), false);
  delete process.env.TELEGRAM_WEBHOOK_SECRET;
  assert.equal(n.webhookSecretOk("anything"), false, "no secret configured = always rejected");
});
