"use server";

import { redirect } from "next/navigation";
import { getDb } from "@/db";
import { requireUser } from "@/lib/auth";
import { DomainError } from "@/lib/domain";
import * as it from "@/lib/items";

const str = (f: FormData, k: string) => String(f.get(k) ?? "");

/** Only ever redirect back into this event's page, keeping the current filter. */
function backUrl(f: FormData, extra?: Record<string, string>) {
  const eventId = str(f, "eventId");
  const view = str(f, "view");
  const q = new URLSearchParams();
  if (["mine", "open"].includes(view)) q.set("view", view);
  for (const [k, v] of Object.entries(extra ?? {})) q.set(k, v);
  const qs = q.toString();
  return `/events/${encodeURIComponent(eventId)}${qs ? `?${qs}` : ""}`;
}

async function run(f: FormData, fn: (userId: string, db: Awaited<ReturnType<typeof getDb>>) => Promise<unknown>) {
  const eventId = str(f, "eventId");
  const user = await requireUser(`/events/${eventId}`);
  let error: string | undefined;
  try {
    await fn(user.id, await getDb());
  } catch (e) {
    if (e instanceof DomainError) error = e.message;
    else throw e;
  }
  redirect(backUrl(f, error ? { error } : undefined));
}

export async function addItemAction(f: FormData) {
  await run(f, (uid, db) => {
    const mode = str(f, "mode") as it.ItemMode;
    const type = str(f, "type") as it.ItemType;
    if (!["single", "per_person", "quantity"].includes(mode)) throw new DomainError("Pick how it is shared");
    return it.addItem(db, uid, str(f, "eventId"), {
      title: str(f, "title"),
      type: type === "buy" ? "buy" : "task",
      mode,
      quantityTotal: Number(str(f, "quantity")) || null,
      notes: str(f, "notes"),
    });
  });
}

export async function addTemplateAction(f: FormData) {
  await run(f, (uid, db) => it.addCampingTemplate(db, uid, str(f, "eventId")));
}

export async function takeAction(f: FormData) {
  await run(f, (uid, db) => it.takeItem(db, uid, str(f, "itemId"), Number(str(f, "quantity")) || 1));
}

export async function releaseAction(f: FormData) {
  await run(f, (uid, db) => it.releaseClaim(db, uid, str(f, "claimId")));
}

export async function reassignAction(f: FormData) {
  await run(f, (uid, db) => it.reassignClaim(db, uid, str(f, "claimId"), str(f, "toUserId")));
}

export async function doneAction(f: FormData) {
  await run(f, (uid, db) => it.setClaimDone(db, uid, str(f, "claimId"), str(f, "done") === "1"));
}

export async function updateItemAction(f: FormData) {
  await run(f, (uid, db) => it.updateItem(db, uid, str(f, "itemId"), { title: str(f, "title"), notes: str(f, "notes") }));
}

export async function deleteItemAction(f: FormData) {
  await run(f, (uid, db) => it.deleteItem(db, uid, str(f, "itemId")));
}
