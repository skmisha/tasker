"use client";

import { useState } from "react";
import type { FeedEntry } from "@/lib/activity-text";
import { Avatar } from "./avatar";
import { RelTime } from "./rel-time";

export function ActivityFeed({ entries, now, initial = 8 }: { entries: FeedEntry[]; now: string; initial?: number }) {
  const [all, setAll] = useState(false);
  const shown = all ? entries : entries.slice(0, initial);
  return (
    <section className="card stack sec-activity">
      <h2>Who did what</h2>
      {entries.length === 0 && <p className="muted">Nothing yet.</p>}
      <ul className="plain feed">
        {shown.map((e) => (
          <li key={e.id} className={e.mine ? "mine" : ""}>
            <span className="feed-text">
              {e.actorIcon && <Avatar icon={e.actorIcon} size={20} />} <strong>{e.actorName}</strong> {e.text}
            </span>
            <span className="feed-time muted">
              <RelTime at={e.at} now={now} />
            </span>
          </li>
        ))}
      </ul>
      {entries.length > initial && (
        <button type="button" className="link" onClick={() => setAll((v) => !v)}>
          {all ? "Show fewer" : `Show all (${entries.length})`}
        </button>
      )}
    </section>
  );
}
