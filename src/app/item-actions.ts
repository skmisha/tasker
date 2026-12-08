"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { getDb } from "@/db";
import { appOrigin, requireUser } from "@/lib/auth";
import { dispatchNotifications } from "@/lib/notify";
import { DomainError, setMemberIcon } from "@/lib/domain";
import * as it from "@/lib/items";

export type ActionResult = { error?: string; notice?: string };
type Db = Awaited<ReturnType<typeof getDb>>;

/**
 * Every item action returns {error?} instead of redirecting, so the page stays where it is
 * (scroll position, open menus) and the RSC payload is refreshed in place.
 * Arguments come from the browser, so they are coerced here, not trusted.
 */
async function run(eventId: unknown, fn: (userId: string, db: Db) => Promise<unknown>): Promise<ActionResult> {
  const id = String(eventId ?? "");
  const user = await requireUser(`/events/${id}`);
  let error: string | undefined;
  try {
    await fn(user.id, await getDb());
  } catch (e) {
    if (e instanceof DomainError) error = e.message;
    else throw e;
  }
  // Telegram messages go out after the response is sent, so a slow Telegram never slows a tap.
  const origin = await appOrigin();
  after(async () => {
    try {
      await dispatchNotifications(await getDb(), id, origin);
    } catch (e) {
      console.error("notify failed", e instanceof Error ? e.message : e);
    }
  });
  // Refresh even on error: a stale screen ("already taken") should show the real state.
  revalidatePath(`/events/${id}`);
  return error ? { error } : {};
}

export async function addItemAction(a: {
  eventId: string;
  title: string;
  type: string;
  mode: string;
  quantity?: number | string | null;
  notes?: string | null;
}) {
  return run(a.eventId, (uid, db) => {
    if (!["single", "per_person", "quantity"].includes(a.mode)) throw new DomainError("Pick how it is shared");
    return it.addItem(db, uid, String(a.eventId), {
      title: String(a.title ?? ""),
      type: a.type === "task" ? "task" : "buy",
      mode: a.mode as it.ItemMode,
      quantityTotal: Number(a.quantity) || null,
      notes: a.notes ? String(a.notes) : null,
    });
  });
}

export async function addTemplateAction(a: { eventId: string }) {
  return run(a.eventId, (uid, db) => it.addCampingTemplate(db, uid, String(a.eventId)));
}

export async function takeAction(a: { eventId: string; itemId: string; quantity?: number }) {
  return run(a.eventId, (uid, db) => it.takeItem(db, uid, String(a.itemId), Number(a.quantity) || 1));
}

export async function releaseAction(a: { eventId: string; claimId: string }) {
  return run(a.eventId, (uid, db) => it.releaseClaim(db, uid, String(a.claimId)));
}

export async function reassignAction(a: { eventId: string; claimId: string; toUserId: string }) {
  return run(a.eventId, (uid, db) => it.reassignClaim(db, uid, String(a.claimId), String(a.toUserId)));
}

export async function doneAction(a: { eventId: string; claimId: string; done: boolean }) {
  return run(a.eventId, (uid, db) => it.setClaimDone(db, uid, String(a.claimId), a.done === true));
}

export async function updateItemAction(a: {
  eventId: string;
  itemId: string;
  title: string;
  notes: string;
  type: string;
  mode: string;
  quantity?: number | string | null;
}) {
  return run(a.eventId, (uid, db) => {
    if (!["single", "per_person", "quantity"].includes(a.mode)) throw new DomainError("Pick how it is shared");
    return it.updateItem(db, uid, String(a.itemId), {
      title: String(a.title ?? ""),
      notes: String(a.notes ?? ""),
      type: a.type === "task" ? "task" : "buy",
      mode: a.mode as it.ItemMode,
      quantityTotal: Number(a.quantity) || null,
    });
  });
}

export async function deleteItemAction(a: { eventId: string; itemId: string }) {
  return run(a.eventId, (uid, db) => it.deleteItem(db, uid, String(a.itemId)));
}

export async function importCsvAction(a: { eventId: string; text: string; skipDuplicates?: boolean }): Promise<ActionResult> {
  const id = String(a.eventId ?? "");
  const user = await requireUser(`/events/${id}`);
  try {
    const r = await it.importItems(await getDb(), user.id, id, String(a.text ?? ""), a.skipDuplicates !== false);
    revalidatePath(`/events/${id}`);
    const parts = [`Added ${r.added} item${r.added === 1 ? "" : "s"}`];
    if (r.duplicates) parts.push(`${r.duplicates} duplicate${r.duplicates === 1 ? "" : "s"} skipped`);
    if (r.invalid) parts.push(`${r.invalid} with problems skipped`);
    return { notice: parts.join(", ") };
  } catch (e) {
    if (e instanceof DomainError) return { error: e.message };
    throw e;
  }
}

export async function setIconAction(a: { eventId: string; icon: string }) {
  return run(a.eventId, (uid, db) => setMemberIcon(db, uid, String(a.eventId), String(a.icon)));
}
