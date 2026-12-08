import { desc, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { getDb } from "@/db";
import { activity, events, memberships, users } from "@/db/schema";
import { appOrigin, requireUser } from "@/lib/auth";
import { eventVersion, getMembership, isUuid } from "@/lib/domain";
import { itemsWithClaims } from "@/lib/items";
import { regenerateInviteAction } from "../../actions";
import { AutoRefresh } from "../../auto-refresh";
import { InviteBar } from "../../invite-bar";
import { ItemsPanel, type PRow } from "./items-panel";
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
  const feed = await db
    .select({ at: activity.at, action: activity.action, entity: activity.entity, who: users.username })
    .from(activity)
    .leftJoin(users, eq(users.id, activity.actorId))
    .where(eq(activity.eventId, id))
    .orderBy(desc(activity.at))
    .limit(30);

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
      <InviteBar link={inviteUrl} people={members.length} />
      <div className="event-grid">
        <div className="col-main">
      <ItemsPanel
        eventId={id}
        meId={user.id}
        isOwner={me.role === "owner"}
        members={members.map((m) => ({ userId: m.userId, email: m.username }))}
        rows={panelRows}
      />

        </div>
        <aside className="col-side">
      <section className="card stack sec-people">
        <h2>People ({members.length}/{event.inviteMaxMembers})</h2>
        <ul className="plain">
          {members.map((m) => (
            <li key={m.username}>{m.username} <span className="pill">{m.role}</span></li>
          ))}
        </ul>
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

      <section className="card sec-activity">
        <h2>Activity</h2>
        <ul className="plain">
          {feed.map((a, i) => (
            <li key={i} className="muted">
              {a.at.toISOString().slice(0, 16).replace("T", " ")} · {a.who ?? "someone"} · {a.entity} {a.action}
            </li>
          ))}
        </ul>
      </section>
        </aside>
      </div>
    </>
  );
}
