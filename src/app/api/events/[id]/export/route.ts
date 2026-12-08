import { getDb } from "@/db";
import { currentUser } from "@/lib/auth";
import { csvCell } from "@/lib/csv";
import { getMembership, isUuid } from "@/lib/domain";
import { itemsWithClaims } from "@/lib/items";
import { events } from "@/db/schema";
import { eq } from "drizzle-orm";

export const dynamic = "force-dynamic";

const WHO = { single: "one", per_person: "everyone", quantity: "split" } as const;

/** CSV of the list in the same format the importer reads (title,kind,who,amount,note). Members only. */
export async function GET(_: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return new Response(null, { status: 404 });
  const user = await currentUser();
  if (!user) return new Response(null, { status: 401 });
  const db = await getDb();
  if (!(await getMembership(db, user.id, id))) return new Response(null, { status: 404 });
  const [ev] = await db.select({ name: events.name }).from(events).where(eq(events.id, id));
  const rows = await itemsWithClaims(db, id);
  const lines = ["title,kind,who,amount,note"];
  for (const { item } of rows) {
    lines.push(
      [item.title, item.type === "task" ? "task" : "bring", WHO[item.mode], item.mode === "quantity" ? item.quantityTotal : "", item.notes ?? ""]
        .map(csvCell)
        .join(","),
    );
  }
  const safe = (ev?.name ?? "list").replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "").slice(0, 40) || "list";
  return new Response("﻿" + lines.join("\r\n") + "\r\n", {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${safe}.csv"; filename*=UTF-8''${encodeURIComponent(safe)}.csv`,
      "cache-control": "no-store",
    },
  });
}
