import { and, eq } from "drizzle-orm";
import type { DB } from "@/db";
import { activity, claims, items, memberships } from "@/db/schema";
import { DomainError, getMembership } from "./domain";
import { MAX_CHARS, parseItemsCsv } from "./csv";

type Tx = DB;
export type ItemType = "task" | "buy";
export type ItemMode = "single" | "per_person" | "quantity";
export type ItemRow = typeof items.$inferSelect;
export type ClaimRow = typeof claims.$inferSelect;

export type ItemStatus = "unclaimed" | "partial" | "claimed" | "done";

/** Derived, never stored. */
export function itemStatus(item: Pick<ItemRow, "mode" | "quantityTotal">, cs: Pick<ClaimRow, "quantity" | "status">[]): ItemStatus {
  if (cs.length === 0) return "unclaimed";
  if (item.mode === "quantity") {
    const covered = cs.reduce((n, c) => n + c.quantity, 0);
    if (covered < (item.quantityTotal ?? 1)) return "partial";
  }
  return cs.every((c) => c.status === "done") ? "done" : "claimed";
}

async function requireMember(tx: Tx, userId: string, eventId: string) {
  const m = await getMembership(tx, userId, eventId);
  if (!m) throw new DomainError("You are not part of this event");
  return m;
}

/** Locks the item row so concurrent "take it" taps can't both win. */
async function lockItem(tx: Tx, itemId: string) {
  const [item] = await tx.select().from(items).where(eq(items.id, itemId)).for("update");
  if (!item) throw new DomainError("Item not found");
  return item;
}

async function claimWithItem(tx: Tx, claimId: string) {
  const [c] = await tx.select().from(claims).where(eq(claims.id, claimId));
  if (!c) throw new DomainError("Claim not found");
  const item = await lockItem(tx, c.itemId);
  // Re-read after the lock: another transaction may have changed or removed it.
  const [fresh] = await tx.select().from(claims).where(eq(claims.id, claimId));
  if (!fresh) throw new DomainError("Claim not found");
  return { claim: fresh, item };
}

export async function addItem(
  db: DB,
  actorId: string,
  eventId: string,
  input: { title: string; type?: ItemType; mode?: ItemMode; quantityTotal?: number | null; notes?: string | null },
) {
  const title = input.title.trim();
  if (!title) throw new DomainError("Title is required");
  if (title.length > 120) throw new DomainError("Title is too long");
  const mode = input.mode ?? "single";
  const quantityTotal = mode === "quantity" ? Math.trunc(input.quantityTotal ?? 0) : null;
  if (mode === "quantity" && !(quantityTotal! >= 1)) throw new DomainError("Quantity must be at least 1");

  return db.transaction(async (tx) => {
    await requireMember(tx as Tx, actorId, eventId);
    const [item] = await tx
      .insert(items)
      .values({ eventId, title, type: input.type ?? "task", mode, quantityTotal, notes: input.notes?.trim() || null })
      .returning();
    if (mode === "per_person") {
      const members = await tx.select({ userId: memberships.userId }).from(memberships).where(eq(memberships.eventId, eventId));
      await tx.insert(claims).values(members.map((m) => ({ itemId: item.id, userId: m.userId })));
    }
    await tx.insert(activity).values({
      eventId, actorId, entity: "item", entityId: item.id, action: "added",
      after: { title, type: item.type, mode, quantityTotal },
    });
    return item;
  });
}

export type ItemEdit = {
  title?: string;
  notes?: string | null;
  type?: ItemType;
  mode?: ItemMode;
  quantityTotal?: number | null;
};

/**
 * Edit any field, including kind and who-does-it. Changing the mode reshapes the claims:
 *  - to "single": 2+ claims are cleared (nobody is picked for you), exactly 1 is kept;
 *  - to "per_person": every member gets a claim, existing ones are kept;
 *  - to "quantity": claims are kept, the amount must cover what is already taken.
 */
export async function updateItem(db: DB, actorId: string, itemId: string, input: ItemEdit) {
  return db.transaction(async (tx) => {
    const item = await lockItem(tx as Tx, itemId);
    await requireMember(tx as Tx, actorId, item.eventId);

    const title = input.title === undefined ? item.title : input.title.trim();
    if (!title) throw new DomainError("Title is required");
    if (title.length > 120) throw new DomainError("Title is too long");
    const notes = input.notes === undefined ? item.notes : input.notes?.trim() || null;
    const type = input.type === undefined ? item.type : input.type;
    const mode = input.mode === undefined ? item.mode : input.mode;
    if (!["task", "buy"].includes(type)) throw new DomainError("Unknown kind");
    if (!["single", "per_person", "quantity"].includes(mode)) throw new DomainError("Unknown mode");

    const existing = await tx.select().from(claims).where(eq(claims.itemId, itemId));
    const covered = existing.reduce((n, c) => n + c.quantity, 0);

    let quantityTotal: number | null = null;
    if (mode === "quantity") {
      const raw = input.quantityTotal === undefined ? item.quantityTotal : input.quantityTotal;
      quantityTotal = Math.trunc(Number(raw ?? 0));
      if (!(quantityTotal >= 1)) throw new DomainError("Amount must be at least 1");
      if (quantityTotal < covered) throw new DomainError(`Amount can't be lower than the ${covered} already taken`);
    }

    let cleared: ClaimRow[] = [];
    if (mode !== item.mode) {
      if (mode === "single") {
        if (existing.length > 1) {
          cleared = existing;
          await tx.delete(claims).where(eq(claims.itemId, itemId));
        } else if (existing.length === 1 && existing[0].quantity !== 1) {
          await tx.update(claims).set({ quantity: 1 }).where(eq(claims.id, existing[0].id));
        }
      } else if (mode === "per_person") {
        await tx.update(claims).set({ quantity: 1 }).where(eq(claims.itemId, itemId));
        const members = await tx.select({ userId: memberships.userId }).from(memberships).where(eq(memberships.eventId, item.eventId));
        const have = new Set(existing.map((c) => c.userId));
        const missing = members.filter((m) => !have.has(m.userId));
        if (missing.length) await tx.insert(claims).values(missing.map((m) => ({ itemId, userId: m.userId })));
      }
    }

    const [updated] = await tx.update(items).set({ title, notes, type, mode, quantityTotal }).where(eq(items.id, itemId)).returning();
    await tx.insert(activity).values({
      eventId: item.eventId, actorId, entity: "item", entityId: itemId, action: "updated",
      before: { title: item.title, notes: item.notes, type: item.type, mode: item.mode, quantityTotal: item.quantityTotal },
      after: { title, notes, type, mode, quantityTotal },
    });
    if (cleared.length) {
      await tx.insert(activity).values({
        eventId: item.eventId, actorId, entity: "item", entityId: itemId, action: "assignments cleared",
        before: { title, userIds: cleared.map((c) => c.userId), done: cleared.filter((c) => c.status === "done").length },
      });
    }
    return updated;
  });
}

/** Owner only. */
export async function deleteItem(db: DB, actorId: string, itemId: string) {
  return db.transaction(async (tx) => {
    const item = await lockItem(tx as Tx, itemId);
    const m = await requireMember(tx as Tx, actorId, item.eventId);
    if (m.role !== "owner") throw new DomainError("Only the owner can delete items");
    const holders = await tx.select({ userId: claims.userId }).from(claims).where(eq(claims.itemId, itemId));
    await tx.insert(activity).values({
      eventId: item.eventId, actorId, entity: "item", entityId: itemId, action: "deleted",
      before: { title: item.title, userIds: holders.map((h) => h.userId) },
    });
    await tx.delete(items).where(eq(items.id, itemId));
  });
}

/** "I'll take it". single: only if free. quantity: claim part of what is left. per_person: re-add yourself. */
export async function takeItem(db: DB, actorId: string, itemId: string, quantity = 1) {
  return db.transaction(async (tx) => {
    const item = await lockItem(tx as Tx, itemId);
    await requireMember(tx as Tx, actorId, item.eventId);
    const existing = await tx.select().from(claims).where(eq(claims.itemId, itemId));
    const mine = existing.find((c) => c.userId === actorId);

    let claim: ClaimRow;
    if (item.mode === "single") {
      if (existing.length) throw new DomainError("Already taken. Ask to reassign it instead.");
      [claim] = await tx.insert(claims).values({ itemId, userId: actorId }).returning();
    } else if (item.mode === "per_person") {
      if (mine) throw new DomainError("You already have this one");
      [claim] = await tx.insert(claims).values({ itemId, userId: actorId }).returning();
    } else {
      const qty = Math.trunc(quantity);
      const left = (item.quantityTotal ?? 0) - existing.reduce((n, c) => n + c.quantity, 0);
      if (!(qty >= 1)) throw new DomainError("Quantity must be at least 1");
      if (qty > left) throw new DomainError(left > 0 ? `Only ${left} left to cover` : "Already fully covered");
      if (mine) {
        [claim] = await tx.update(claims).set({ quantity: mine.quantity + qty, status: "todo" }).where(eq(claims.id, mine.id)).returning();
      } else {
        [claim] = await tx.insert(claims).values({ itemId, userId: actorId, quantity: qty }).returning();
      }
    }
    await tx.insert(activity).values({
      eventId: item.eventId, actorId, entity: "claim", entityId: claim.id, action: "taken",
      before: mine ? { quantity: mine.quantity } : null, after: { itemId, title: item.title, quantity: claim.quantity },
    });
    return claim;
  });
}

/** Give up a claim: the holder or the owner. */
export async function releaseClaim(db: DB, actorId: string, claimId: string) {
  return db.transaction(async (tx) => {
    const { claim, item } = await claimWithItem(tx as Tx, claimId);
    const m = await requireMember(tx as Tx, actorId, item.eventId);
    if (claim.userId !== actorId && m.role !== "owner") throw new DomainError("Only the holder or the owner can release this");
    await tx.delete(claims).where(eq(claims.id, claimId));
    await tx.insert(activity).values({
      eventId: item.eventId, actorId, entity: "claim", entityId: claimId, action: "released",
      before: { itemId: item.id, title: item.title, userId: claim.userId, quantity: claim.quantity },
    });
  });
}

/** Hand a claim to another member. Any member can do it; reassigning is meant to be easy. */
export async function reassignClaim(db: DB, actorId: string, claimId: string, toUserId: string) {
  return db.transaction(async (tx) => {
    const { claim, item } = await claimWithItem(tx as Tx, claimId);
    await requireMember(tx as Tx, actorId, item.eventId);
    await requireMember(tx as Tx, toUserId, item.eventId).catch(() => {
      throw new DomainError("That person is not part of this event");
    });
    if (item.mode === "per_person") throw new DomainError("Everyone brings their own of this one");
    if (toUserId === claim.userId) return claim;

    const [theirs] = await tx.select().from(claims).where(and(eq(claims.itemId, item.id), eq(claims.userId, toUserId)));
    let result: ClaimRow;
    if (theirs) {
      // Merge into the claim they already hold.
      [result] = await tx.update(claims).set({ quantity: theirs.quantity + claim.quantity, status: "todo" }).where(eq(claims.id, theirs.id)).returning();
      await tx.delete(claims).where(eq(claims.id, claim.id));
    } else {
      [result] = await tx.update(claims).set({ userId: toUserId, status: "todo" }).where(eq(claims.id, claim.id)).returning();
    }
    await tx.insert(activity).values({
      eventId: item.eventId, actorId, entity: "claim", entityId: result.id, action: "reassigned",
      before: { itemId: item.id, title: item.title, userId: claim.userId }, after: { userId: toUserId },
    });
    return result;
  });
}

/** Mark done / not done: the holder or the owner. */
export async function setClaimDone(db: DB, actorId: string, claimId: string, done: boolean) {
  return db.transaction(async (tx) => {
    const { claim, item } = await claimWithItem(tx as Tx, claimId);
    const m = await requireMember(tx as Tx, actorId, item.eventId);
    if (claim.userId !== actorId && m.role !== "owner") throw new DomainError("Only the holder or the owner can change this");
    const status = done ? "done" : "todo";
    if (claim.status === status) return claim;
    const [updated] = await tx.update(claims).set({ status }).where(eq(claims.id, claimId)).returning();
    await tx.insert(activity).values({
      eventId: item.eventId, actorId, entity: "claim", entityId: claimId, action: done ? "done" : "reopened",
      before: { status: claim.status }, after: { status, itemId: item.id, title: item.title, userId: claim.userId },
    });
    return updated;
  });
}

export const CAMPING_TEMPLATE: { title: string; type: ItemType; mode: ItemMode; quantityTotal?: number }[] = [
  { title: "Tent", type: "buy", mode: "per_person" },
  { title: "Sleeping bag", type: "buy", mode: "per_person" },
  { title: "Sleeping mat", type: "buy", mode: "per_person" },
  { title: "Beer", type: "buy", mode: "per_person" },
  { title: "Headlamp", type: "buy", mode: "per_person" },
  { title: "Book the campsite", type: "task", mode: "single" },
  { title: "Gas stove", type: "buy", mode: "single" },
  { title: "Gas canister", type: "buy", mode: "single" },
  { title: "Cooking pot", type: "buy", mode: "single" },
  { title: "Cooler / ice", type: "buy", mode: "single" },
  { title: "First-aid kit", type: "buy", mode: "single" },
  { title: "Plan the food", type: "task", mode: "single" },
  { title: "Drinking water (litres)", type: "buy", mode: "quantity", quantityTotal: 12 },
  { title: "Firewood (bundles)", type: "buy", mode: "quantity", quantityTotal: 4 },
];

export async function addCampingTemplate(db: DB, actorId: string, eventId: string) {
  for (const t of CAMPING_TEMPLATE) {
    await addItem(db, actorId, eventId, t);
  }
}

export async function itemsWithClaims(db: DB, eventId: string) {
  const rows = await db.select().from(items).where(eq(items.eventId, eventId)).orderBy(items.createdAt, items.id);
  if (!rows.length) return [];
  const cs = await db
    .select({ claim: claims })
    .from(claims)
    .innerJoin(items, eq(items.id, claims.itemId))
    .where(eq(items.eventId, eventId));
  return rows.map((item) => {
    const mine = cs.map((c) => c.claim).filter((c) => c.itemId === item.id);
    return { item, claims: mine, status: itemStatus(item, mine) };
  });
}


export type ImportResult = { added: number; duplicates: number; invalid: number };

/**
 * Imports items from CSV text. The text is parsed again here (the browser preview is only a preview).
 * Rows with problems are skipped, rows whose title already exists (case-insensitive) are skipped
 * when `skipDuplicates` is true. Everything is inserted in one transaction, one "added" log line per item.
 */
export async function importItems(db: DB, actorId: string, eventId: string, text: string, skipDuplicates = true): Promise<ImportResult> {
  if (text.length > MAX_CHARS) throw new DomainError("That file is too big (200 KB max)");
  const parsed = parseItemsCsv(text);
  if (!parsed.rows.length) throw new DomainError("No items found in that text");
  if (parsed.tooMany) throw new DomainError("Too many rows (200 max per import)");

  return db.transaction(async (tx) => {
    await requireMember(tx as Tx, actorId, eventId);
    const existing = await tx.select({ title: items.title }).from(items).where(eq(items.eventId, eventId));
    const seen = new Set(existing.map((e) => e.title.trim().toLowerCase()));
    const members = await tx.select({ userId: memberships.userId }).from(memberships).where(eq(memberships.eventId, eventId));

    const result: ImportResult = { added: 0, duplicates: 0, invalid: 0 };
    for (const r of parsed.rows) {
      if (r.problems.length) { result.invalid++; continue; }
      const key = r.title.toLowerCase();
      if (skipDuplicates && seen.has(key)) { result.duplicates++; continue; }
      seen.add(key);
      const [item] = await tx
        .insert(items)
        .values({ eventId, title: r.title, type: r.type, mode: r.mode, quantityTotal: r.mode === "quantity" ? r.quantity : null, notes: r.notes || null })
        .returning();
      if (r.mode === "per_person") await tx.insert(claims).values(members.map((m) => ({ itemId: item.id, userId: m.userId })));
      await tx.insert(activity).values({
        eventId, actorId, entity: "item", entityId: item.id, action: "added",
        after: { title: r.title, type: r.type, mode: r.mode, quantityTotal: item.quantityTotal },
      });
      result.added++;
    }
    return result;
  });
}
