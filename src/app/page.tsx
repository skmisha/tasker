import Link from "next/link";
import { getDb } from "@/db";
import { requireUser } from "@/lib/auth";
import { eventsForUser } from "@/lib/domain";
import { NewEventForm } from "./forms";

export default async function Home() {
  const user = await requireUser();
  const mine = await eventsForUser(await getDb(), user.id);
  return (
    <div className="home-grid">
      <div>
      <h1>Your events</h1>
      {mine.length === 0 && (
        <div className="card empty">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/campfire.gif" alt="" width={144} height={144} />
          <p>Nothing yet. Create an event below, or open an invite link from a friend.</p>
        </div>
      )}
      <ul className="plain event-list">
        {mine.map(({ event, role }) => (
          <li key={event.id} className="card">
            <Link className="title" href={`/events/${event.id}`}>{event.name}</Link> <span className="pill">{role}</span>
            <div className="muted">
              {event.date?.toISOString().slice(0, 10)} {event.location}
            </div>
          </li>
        ))}
      </ul>
      </div>
      <div>
        <NewEventForm />
      </div>
    </div>
  );
}
