import { desc, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { getDb } from "@/db";
import { activity, events, memberships, users } from "@/db/schema";
import { appOrigin, requireUser } from "@/lib/auth";
import { eventVersion, getMembership, isUuid, touchPresence, whoIsHere } from "@/lib/domain";
import { nameFor } from "@/lib/names";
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
    .select({ userId: users.id, username: users.username, displayName: users.displayName, role: memberships.role, icon: memberships.icon })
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
      actorDisplay: users.displayName,
    })
    .from(activity)
    .leftJoin(users, eq(users.id, activity.actorId))
    .where(eq(activity.eventId, id))
    .orderBy(desc(activity.at), desc(activity.id))
    .limit(200);
  const names = new Map<string, string>(members.map((m) => [m.userId, nameFor(m)]));
  const icons = new Map<string, string | null>(members.map((m) => [m.userId, m.icon]));
  for (const f of feedRows) if (f.actorId && f.actorEmail && !names.has(f.actorId)) names.set(f.actorId, nameFor({ displayName: f.actorDisplay, username: f.actorEmail }));
  const feed = buildFeed(feedRows, {
    meId: user.id,
    nameOf: (uid) => names.get(uid) ?? "someone",
    iconOf: (uid) => icons.get(uid) ?? null,
  });
  const now = new Date().toISOString();
  await touchPresence(db, id, user.id);
  const here = await whoIsHere(db, id);
  const peopleProps = members.map((m) => ({ userId: m.userId, name: nameFor(m), role: m.role, icon: m.icon }));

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
        members={members.map((m) => ({ userId: m.userId, name: nameFor(m), icon: m.icon }))}
        rows={panelRows}
        feed={feed}
        now={now}
      />

        </div>
        <aside className="col-side">
      <section className="card stack sec-people">
        <h2>People ({members.length}/{event.inviteMaxMembers})</h2>
        <PeopleList eventId={id} members={peopleProps} meId={user.id} initial={here} />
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
