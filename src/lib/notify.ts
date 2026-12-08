import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import type { DB } from "@/db";
import { activity, claims, events, memberships, users } from "@/db/schema";
import { buildFeed, type RawActivity } from "./activity-text";
import { nameFor } from "./names";

/* ------------------------------------------------------------------ who gets told what */

export type Notice = { userId: string; text: string };
type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (v && typeof v === "object" ? (v as Obj) : {});
const str = (v: unknown) => (typeof v === "string" ? v : "");

/**
 * Pure: decides who is notified about each activity row. Never the person who did it.
 * - claim handed over / removed / marked done by someone else -> the person it concerned
 * - item edited, assignments cleared, item deleted -> everyone who was holding it
 * - someone joined -> the owner
 * Wording comes from buildFeed, so it reads exactly like the feed ("bob gave “Tent” to You").
 */
export function planNotices(
  rows: RawActivity[],
  ctx: { ownerId: string | null; nameOf: (id: string) => string; holdersOf: (itemId: string) => string[] },
): Notice[] {
  const out: Notice[] = [];
  for (const r of rows) {
    if (!r.actorId) continue;
    const b = o(r.before);
    const a = o(r.after);
    const key = `${r.entity}/${r.action}`;
    let to: string[] = [];
    switch (key) {
      case "claim/reassigned":
        to = [str(b.userId), str(a.userId)];
        break;
      case "claim/released":
        to = [str(b.userId)];
        break;
      case "claim/done":
      case "claim/reopened":
        to = [str(a.userId)];
        break;
      case "item/updated":
        to = r.entityId ? ctx.holdersOf(r.entityId) : [];
        break;
      case "item/assignments cleared":
      case "item/deleted":
        to = Array.isArray(b.userIds) ? (b.userIds as unknown[]).map(str) : [];
        break;
      case "membership/joined via invite link":
        to = ctx.ownerId ? [ctx.ownerId] : [];
        break;
    }
    for (const userId of new Set(to.filter((u) => u && u !== r.actorId))) {
      const e = buildFeed([r], { meId: userId, nameOf: ctx.nameOf })[0];
      out.push({ userId, text: `${e.actorName} ${e.text}` });
    }
  }
  return out;
}

/* ------------------------------------------------------------------ sending */

export type Send = (chatId: string, text: string) => Promise<{ ok: boolean; gone?: boolean }>;

export const telegramEnabled = () => Boolean(process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_BOT_USERNAME);

export const sendTelegram: Send = async (chatId, text) => {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) return { ok: false };
  try {
    const base = process.env.TELEGRAM_API_BASE || "https://api.telegram.org"; // overridable so tests can use a fake Telegram
    const res = await fetch(`${base}/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
      signal: AbortSignal.timeout(8000),
    });
    // 403 = the user blocked the bot, 400 = chat not found: stop trying for this person.
    return { ok: res.ok, gone: res.status === 403 || res.status === 400 };
  } catch {
    return { ok: false };
  }
};

/**
 * Sends notifications for every not-yet-handled activity row of the event.
 * Rows are claimed atomically (UPDATE ... RETURNING), so two concurrent calls never send twice.
 * Safe to call after every action: it does nothing when there is nothing new.
 */
export async function dispatchNotifications(db: DB, eventId: string, origin: string, send: Send = sendTelegram) {
  const rows = await db.update(activity).set({ notified: true }).where(and(eq(activity.eventId, eventId), eq(activity.notified, false))).returning();
  if (!rows.length) return 0;
  if (send === sendTelegram && !telegramEnabled()) return 0; // not configured: rows are marked, nothing is queued up for later

  const [ev] = await db.select({ name: events.name, ownerId: events.ownerId }).from(events).where(eq(events.id, eventId));
  if (!ev) return 0;
  const members = await db
    .select({ userId: users.id, username: users.username, displayName: users.displayName, chatId: users.telegramChatId })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(eq(memberships.eventId, eventId));
  const names = new Map(members.map((m) => [m.userId, nameFor(m)]));
  // Actors and holders may have left the event; names still resolve from the users table.
  const missing = [...new Set(rows.map((r) => r.actorId).filter((x): x is string => !!x && !names.has(x)))];
  if (missing.length) for (const u of await db.select({ id: users.id, username: users.username, displayName: users.displayName }).from(users).where(inArray(users.id, missing))) names.set(u.id, nameFor(u));

  const itemIds = [...new Set(rows.filter((r) => r.entity === "item" && r.action === "updated" && r.entityId).map((r) => r.entityId!))];
  const holders = new Map<string, string[]>();
  if (itemIds.length) {
    for (const c of await db.select({ itemId: claims.itemId, userId: claims.userId }).from(claims).where(inArray(claims.itemId, itemIds))) {
      holders.set(c.itemId, [...(holders.get(c.itemId) ?? []), c.userId]);
    }
  }

  const raw: RawActivity[] = rows.map((r) => ({ id: r.id, at: r.at, actorId: r.actorId, entity: r.entity, entityId: r.entityId, action: r.action, before: r.before, after: r.after }));
  const notices = planNotices(raw, { ownerId: ev.ownerId, nameOf: (id) => names.get(id) ?? "someone", holdersOf: (id) => holders.get(id) ?? [] });
  const chat = new Map(members.filter((m) => m.chatId).map((m) => [m.userId, m.chatId!]));
  const link = `${origin}/events/${eventId}`;

  let sent = 0;
  for (const n of notices) {
    const chatId = chat.get(n.userId);
    if (!chatId) continue;
    const r = await send(chatId, `${ev.name}\n${n.text}\n${link}`);
    if (r.ok) sent++;
    else if (r.gone) await db.update(users).set({ telegramChatId: null }).where(and(eq(users.id, n.userId), eq(users.telegramChatId, chatId)));
  }
  return sent;
}

/* ------------------------------------------------------------------ linking a chat to a user */

const hash = (t: string) => createHash("sha256").update(t).digest("hex");
const LINK_MINUTES = 30;

/** One-time code for the "Start" deep link. Only its hash is stored. */
export async function startTelegramLink(db: DB, userId: string) {
  const token = randomBytes(18).toString("base64url");
  await db
    .update(users)
    .set({ telegramLinkHash: hash(token), telegramLinkExpires: new Date(Date.now() + LINK_MINUTES * 60_000) })
    .where(eq(users.id, userId));
  return token;
}

/** Called when the bot receives "/start <token>". Returns the user's email, or null for a bad or expired code. */
export async function completeTelegramLink(db: DB, token: string, chatId: string) {
  if (!/^[A-Za-z0-9_-]{10,64}$/.test(token)) return null;
  const [u] = await db.select().from(users).where(eq(users.telegramLinkHash, hash(token)));
  if (!u || !u.telegramLinkExpires || u.telegramLinkExpires.getTime() < Date.now()) return null;
  return db.transaction(async (tx) => {
    // One chat belongs to one account.
    await tx.update(users).set({ telegramChatId: null }).where(eq(users.telegramChatId, chatId));
    await tx.update(users).set({ telegramChatId: chatId, telegramLinkHash: null, telegramLinkExpires: null }).where(eq(users.id, u.id));
    return u.username;
  });
}

export async function unlinkTelegram(db: DB, userId: string) {
  await db.update(users).set({ telegramChatId: null, telegramLinkHash: null, telegramLinkExpires: null }).where(eq(users.id, userId));
}

export async function telegramStatus(db: DB, userId: string) {
  const [u] = await db.select({ chatId: users.telegramChatId, exp: users.telegramLinkExpires, h: users.telegramLinkHash }).from(users).where(eq(users.id, userId));
  return { linked: Boolean(u?.chatId), pending: Boolean(u?.h && u.exp && u.exp.getTime() > Date.now()) };
}

export type TgUpdate = { message?: { text?: string; chat?: { id?: number; type?: string } } };

/** Handles one update from Telegram's webhook. `reply` is injected so tests do not need the network. */
export async function handleTelegramUpdate(db: DB, update: TgUpdate, reply: (chatId: string, text: string) => Promise<unknown>) {
  const m = update?.message;
  const chatId = m?.chat?.id;
  if (!m || typeof m.text !== "string" || typeof chatId !== "number" || m.chat?.type !== "private") return;
  const id = String(chatId);
  const [cmd, arg] = m.text.trim().split(/\s+/, 2);
  const command = cmd.split("@")[0].toLowerCase();
  if (command === "/start" && arg) {
    const email = await completeTelegramLink(db, arg, id);
    await reply(id, email ? `Connected to ${email}. You will get a message here when someone changes something of yours.` : "This link has expired or was already used. Open Tasker and press “Connect Telegram” again.");
  } else if (command === "/start") {
    await reply(id, "Hi! To get notifications, open Tasker, press “Connect Telegram” and tap the link there.");
  } else if (command === "/stop") {
    const r = await db.update(users).set({ telegramChatId: null }).where(eq(users.telegramChatId, id)).returning({ id: users.id });
    await reply(id, r.length ? "Notifications are off. You can turn them on again in Tasker." : "Nothing was connected to this chat.");
  }
}

/** Constant-time check of the secret Telegram sends with every webhook call. */
export function webhookSecretOk(given: string | null) {
  const want = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!want || !given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(want);
  return a.length === b.length && timingSafeEqual(a, b);
}

