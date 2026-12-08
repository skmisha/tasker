import { randomBytes, createHash } from "node:crypto";
import { and, count, eq, max, sql } from "drizzle-orm";
import { hash, verify } from "@node-rs/argon2";
import type { DB } from "@/db";
import { cleanName, NAME_MAX } from "./names";
import { isIcon, pickFreeIcon } from "./icons";
import { activity, claims, events, items, memberships, presence, sessions, users } from "@/db/schema";

const DAY = 24 * 60 * 60 * 1000;
export const SESSION_DAYS = 30;
export const INVITE_DAYS = 14;
export const INVITE_MAX_MEMBERS = 8;

export class DomainError extends Error {}

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

// ---- users & sessions ----------------------------------------------------

// The login name is the person's email address. It is stored in users.username (lowercased),
// which also keeps accounts created before this change working. Ownership of the address is not verified.
export const normalizeLogin = (v: string) => v.trim().toLowerCase();
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function signup(db: DB, email: string, password: string) {
  const name = normalizeLogin(email);
  if (name.length > 254 || !EMAIL.test(name)) throw new DomainError("Enter a valid email address");
  if (password.length < 8) throw new DomainError("Password must be at least 8 characters");
  const passwordHash = await hash(password);
  const [user] = await db
    .insert(users)
    .values({ username: name, passwordHash })
    .onConflictDoNothing()
    .returning();
  if (!user) throw new DomainError("An account with this email already exists. Log in instead.");
  return user;
}

export async function checkLogin(db: DB, username: string, password: string) {
  const [user] = await db
    .select()
    .from(users)
    .where(eq(users.username, normalizeLogin(username)));
  // Always verify against some hash so timing doesn't reveal whether the user exists.
  const ok = await verify(user?.passwordHash ?? DUMMY_HASH, password).catch(() => false);
  if (!user || !ok) throw new DomainError("Wrong email or password");
  return user;
}

const DUMMY_HASH =
  "$argon2id$v=19$m=19456,t=2,p=1$c29tZXNhbHRzb21lc2FsdA$0000000000000000000000000000000000000000000";

export async function createSession(db: DB, userId: string) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_DAYS * DAY);
  await db.insert(sessions).values({ id: sha256(token), userId, expiresAt });
  return { token, expiresAt };
}

export async function userForSession(db: DB, token: string) {
  const [row] = await db
    .select({ user: users, expiresAt: sessions.expiresAt })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(eq(sessions.id, sha256(token)));
  if (!row || row.expiresAt < new Date()) return null;
  return row.user;
}

export async function destroySession(db: DB, token: string) {
  await db.delete(sessions).where(eq(sessions.id, sha256(token)));
}

// ---- events & invites ----------------------------------------------------

export async function createEvent(
  db: DB,
  actorId: string,
  input: { name: string; date?: Date | null; location?: string | null },
) {
  const name = input.name.trim();
  if (!name) throw new DomainError("Event name is required");
  return db.transaction(async (tx) => {
    const [event] = await tx
      .insert(events)
      .values({
        name,
        date: input.date ?? null,
        location: input.location?.trim() || null,
        ownerId: actorId,
        inviteToken: randomBytes(16).toString("hex"),
        inviteExpiresAt: new Date(Date.now() + INVITE_DAYS * DAY),
        inviteMaxMembers: INVITE_MAX_MEMBERS,
      })
      .returning();
    await tx.insert(memberships).values({ userId: actorId, eventId: event.id, role: "owner", icon: pickFreeIcon([]) });
    await tx.insert(activity).values({
      eventId: event.id,
      actorId,
      entity: "event",
      entityId: event.id,
      action: "created",
      after: { name: event.name },
    });
    return event;
  });
}

export async function getMembership(db: DB, userId: string, eventId: string) {
  const [m] = await db
    .select()
    .from(memberships)
    .where(and(eq(memberships.userId, userId), eq(memberships.eventId, eventId)));
  return m ?? null;
}

/** Owner only: kill the old link, issue a new one with a fresh expiry. */
export async function regenerateInvite(db: DB, actorId: string, eventId: string) {
  return db.transaction(async (tx) => {
    const m = await getMembership(tx as unknown as DB, actorId, eventId);
    if (m?.role !== "owner") throw new DomainError("Only the owner can regenerate the invite");
    const [event] = await tx
      .update(events)
      .set({
        inviteToken: randomBytes(16).toString("hex"),
        inviteExpiresAt: new Date(Date.now() + INVITE_DAYS * DAY),
      })
      .where(eq(events.id, eventId))
      .returning();
    // The token itself is never written to the activity feed.
    await tx.insert(activity).values({
      eventId,
      actorId,
      entity: "invite",
      action: "regenerated",
    });
    return event;
  });
}

export async function eventForInvite(db: DB, token: string) {
  const [event] = await db.select().from(events).where(eq(events.inviteToken, token));
  return event ?? null;
}

/**
 * Join through the shared invite link. Collaborator only, never owner/admin.
 * Called only from an explicit "Join" POST, never from a plain page load, so link
 * preview bots can't consume a slot.
 */
export async function joinWithInvite(db: DB, userId: string, token: string) {
  return db.transaction(async (tx) => {
    const [event] = await tx.select().from(events).where(eq(events.inviteToken, token));
    if (!event) throw new DomainError("This invite link is not valid anymore");
    if (event.inviteExpiresAt < new Date()) throw new DomainError("This invite link has expired");

    const existing = await getMembership(tx as unknown as DB, userId, event.id);
    if (existing) return { event, alreadyMember: true };

    const [{ n }] = await tx
      .select({ n: count() })
      .from(memberships)
      .where(eq(memberships.eventId, event.id));
    if (n >= event.inviteMaxMembers) throw new DomainError("This event is full");

    const taken = await tx.select({ icon: memberships.icon }).from(memberships).where(eq(memberships.eventId, event.id));
    await tx.insert(memberships).values({ userId, eventId: event.id, role: "collaborator", icon: pickFreeIcon(taken.map((t) => t.icon)) });

    // New members get a claim for every existing "bring your own" item.
    const perPerson = await tx
      .select({ id: items.id })
      .from(items)
      .where(and(eq(items.eventId, event.id), eq(items.mode, "per_person")));
    if (perPerson.length) {
      await tx.insert(claims).values(perPerson.map((i) => ({ itemId: i.id, userId })));
    }

    await tx.insert(activity).values({
      eventId: event.id,
      actorId: userId,
      entity: "membership",
      entityId: userId,
      action: "joined via invite link",
    });
    return { event, alreadyMember: false };
  });
}

export async function eventsForUser(db: DB, userId: string) {
  return db
    .select({ event: events, role: memberships.role })
    .from(memberships)
    .innerJoin(events, eq(events.id, memberships.eventId))
    .where(eq(memberships.userId, userId));
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: string) => UUID.test(v);

/**
 * Changes whenever anything in the event changes: every change appends an activity row,
 * so (row count, newest timestamp) is a cheap fingerprint for "should the page refresh?".
 */
export async function eventVersion(db: DB, eventId: string) {
  const [r] = await db
    .select({ n: count(), last: max(activity.at) })
    .from(activity)
    .where(eq(activity.eventId, eventId));
  // Icons are not activity (changing one is not worth a feed line), but other people's pages still need to refresh.
  const icons = await db.select({ u: memberships.userId, i: memberships.icon }).from(memberships).where(eq(memberships.eventId, eventId));
  const iconsKey = createHash("sha1").update(icons.map((x) => `${x.u}${x.i}`).sort().join()).digest("hex").slice(0, 8);
  return `${r.n}:${r.last ? new Date(r.last).getTime() : 0}:${iconsKey}`;
}

/** A viewer counts as "here" if their page checked in within this window (the check runs every 5 s). */
export const PRESENCE_WINDOW_MS = 20_000;

export async function touchPresence(db: DB, eventId: string, userId: string) {
  await db
    .insert(presence)
    .values({ eventId, userId })
    .onConflictDoUpdate({ target: [presence.eventId, presence.userId], set: { seenAt: sql`now()` } });
}

/** Ids of members who are looking at the event right now. */
export async function whoIsHere(db: DB, eventId: string) {
  const rows = await db
    .select({ userId: presence.userId })
    .from(presence)
    .where(and(eq(presence.eventId, eventId), sql`${presence.seenAt} > now() - make_interval(secs => ${PRESENCE_WINDOW_MS / 1000})`));
  return rows.map((r) => r.userId).sort();
}

export async function setDisplayName(db: DB, userId: string, raw: string) {
  const name = cleanName(raw);
  if (!name) throw new DomainError(`Name: 1-${NAME_MAX} characters`);
  await db.update(users).set({ displayName: name }).where(eq(users.id, userId));
  return name;
}

// ---- password reset (delivered over Telegram: there is no email service) ----

const RESET_MINUTES = 30;

/**
 * Creates a one-time reset code for the account, but only when it has a Telegram chat to deliver it to.
 * Returns null otherwise; callers must answer the same way either way so the form cannot be used to
 * find out which emails have accounts.
 */
export async function startPasswordReset(db: DB, email: string) {
  const [u] = await db.select().from(users).where(eq(users.username, normalizeLogin(email)));
  if (!u?.telegramChatId) return null;
  const token = randomBytes(24).toString("base64url");
  await db
    .update(users)
    .set({ passwordResetHash: sha256(token), passwordResetExpires: new Date(Date.now() + RESET_MINUTES * 60_000) })
    .where(eq(users.id, u.id));
  return { token, chatId: u.telegramChatId };
}

async function userForResetToken(db: DB, token: string) {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  const [u] = await db.select().from(users).where(eq(users.passwordResetHash, sha256(token)));
  return u && u.passwordResetExpires && u.passwordResetExpires.getTime() > Date.now() ? u : null;
}

export async function resetTokenValid(db: DB, token: string) {
  return Boolean(await userForResetToken(db, token));
}

/** Sets the new password, burns the code and signs the account out everywhere (a stolen session must not survive a reset). */
export async function completePasswordReset(db: DB, token: string, password: string) {
  if (password.length < 8) throw new DomainError("Password must be at least 8 characters");
  const u = await userForResetToken(db, token);
  if (!u) throw new DomainError("This reset link has expired or was already used. Ask for a new one.");
  const passwordHash = await hash(password);
  await db.transaction(async (tx) => {
    await tx.update(users).set({ passwordHash, passwordResetHash: null, passwordResetExpires: null }).where(eq(users.id, u.id));
    await tx.delete(sessions).where(eq(sessions.userId, u.id));
  });
  return u;
}

/** Change your own icon in an event. Taken icons are refused, so everyone stays distinguishable. */
export async function setMemberIcon(db: DB, userId: string, eventId: string, icon: string) {
  if (!isIcon(icon)) throw new DomainError("Pick an icon from the list");
  return db.transaction(async (tx) => {
    const me = await getMembership(tx as unknown as DB, userId, eventId);
    if (!me) throw new DomainError("You are not part of this event");
    const [other] = await tx
      .select({ userId: memberships.userId })
      .from(memberships)
      .where(and(eq(memberships.eventId, eventId), eq(memberships.icon, icon)));
    if (other && other.userId !== userId) throw new DomainError("Someone already has that icon");
    await tx.update(memberships).set({ icon }).where(and(eq(memberships.eventId, eventId), eq(memberships.userId, userId)));
    return icon;
  });
}
