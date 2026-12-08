import { getDb } from "@/db";
import { currentUser } from "@/lib/auth";
import { eventVersion, getMembership, isUuid, touchPresence, whoIsHere } from "@/lib/domain";

export const dynamic = "force-dynamic";

/** Polled by open event pages. Members only; returns a fingerprint and who is here (member ids), never any event data. */
export async function GET(_: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return new Response(null, { status: 404 });
  const user = await currentUser();
  if (!user) return new Response(null, { status: 401 });
  const db = await getDb();
  if (!(await getMembership(db, user.id, id))) return new Response(null, { status: 404 });
  await touchPresence(db, id, user.id); // this check is also the "I am looking at it" heartbeat
  const [v, here] = await Promise.all([eventVersion(db, id), whoIsHere(db, id)]);
  return Response.json({ v, here }, { headers: { "cache-control": "no-store" } });
}
