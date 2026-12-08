import { desc, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { getDb } from "@/db";
import { activity, events, memberships, users } from "@/db/schema";
import { appOrigin, requireUser } from "@/lib/auth";
import { eventVersion, getMembership, isUuid, touchPresence, whoIsHere } from "@/lib/domain";
import { itemsWithClaims } from "@/lib/items";
import { regenerateInviteAction } from "../../actions";
import { buildFeed } from "@/lib/activity-text";
import { ActivityFeed } from "../../activity-feed";
import { AutoRefresh } from "../../auto-refresh";
import { InviteBar } from "../../invite-bar";
import { ItemsPanel, type PRow } from "./items-panel";
import { HereBar, PeopleList } from "./presence";
import { CopyButton } from "../../copy-button";

export default async function EventPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const user = await requireUser(`/events/${id}`);
  const db = await getDb();
  const me = await getMembership(db, user.id, id);
  if (!me) notFound();

  const [event] = await db.select().from(events).where(eq(events.id, id));
  const members = await db
    .select({ userId: users.id, username: users.username, role: memberships.role })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(eq(memberships.eventId, id));
  const rows = await itemsWithClaims(db, id);
  const version = await eventVersion(db, id);
  const feedRows = await db
    .select({
      id: activity.id,
      at: activity.at,
      actorId: activity.actorId,
      entity: activity.entity,
      entityId: activity.entityId,
      action: activity.action,
      before: activity.before,
      after: activity.after,
      actorEmail: users.username,
    })
    .from(activity)
    .leftJoin(users, eq(users.id, activity.actorId))
    .where(eq(activity.eventId, id))
    .orderBy(desc(activity.at), desc(activity.id))
    .limit(200);
  const emails = new Map<string, string>(members.map((m) => [m.userId, m.username]));
  for (const f of feedRows) if (f.actorId && f.actorEmail) emails.set(f.actorId, f.actorEmail);
  const feed = buildFeed(feedRows, {
    meId: user.id,
    nameOf: (uid) => (emails.get(uid) ?? "someone").split("@")[0],
  });
  const now = new Date().toISOString();
  await touchPresence(db, id, user.id);
  const here = await whoIsHere(db, id);
  const peopleProps = members.map((m) => ({ userId: m.userId, email: m.username, role: m.role }));

  const origin = await appOrigin();
  const inviteUrl = `${origin}/join/${event.inviteToken}`;
  const panelRows: PRow[] = rows.map((r) => ({
    status: r.status,
    item: {
      id: r.item.id,
      title: r.item.title,
      type: r.item.type,
      mode: r.item.mode,
      quantityTotal: r.item.quantityTotal,
      notes: r.item.notes,
    },
    claims: r.claims.map((c) => ({ id: c.id, userId: c.userId, quantity: c.quantity, status: c.status })),
  }));

  return (
    <>
      <div className="event-head">
        <h1>{event.name}</h1>
        <p className="muted">{[event.date?.toISOString().slice(0, 10), event.location].filter(Boolean).join(" · ")}</p>
      </div>
      <AutoRefresh eventId={id} version={version} />
      <HereBar members={peopleProps} meId={user.id} initial={here} />
      <InviteBar link={inviteUrl} people={members.length} />
      <div className="event-grid">
        <div className="col-main">
      <ItemsPanel
        eventId={id}
        meId={user.id}
        isOwner={me.role === "owner"}
        members={members.map((m) => ({ userId: m.userId, email: m.username }))}
        rows={panelRows}
        feed={feed}
        now={now}
      />

        </div>
        <aside className="col-side">
      <section className="card stack sec-people">
        <h2>People ({members.length}/{event.inviteMaxMembers})</h2>
        <PeopleList members={peopleProps} meId={user.id} initial={here} />
      </section>

      <section className="card stack sec-invite">
        <h2>Invite link</h2>
        <p className="muted">One link for everyone. Post it in the group chat. Expires {event.inviteExpiresAt.toISOString().slice(0, 10)}.</p>
        <div className="invite-row">
          <code className="invite">{origin}/join/{event.inviteToken}</code>
          <CopyButton text={`${origin}/join/${event.inviteToken}`} />
        </div>
        {me.role === "owner" && (
          <form action={regenerateInviteAction}>
            <input type="hidden" name="eventId" value={id} />
            <button>Regenerate (old link stops working)</button>
          </form>
        )}
      </section>

      <ActivityFeed entries={feed} now={now} />
        </aside>
      </div>
    </>
  );
}
