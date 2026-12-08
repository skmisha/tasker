"use client";

import { useSyncExternalStore } from "react";

/**
 * Who is looking at the event right now. AutoRefresh pushes each answer of the 5 s check in here;
 * nothing re-renders from the server for it, so typing and open menus are never disturbed.
 */
let current: string[] | null = null;
const listeners = new Set<() => void>();
export function setHere(ids: string[]) {
  if (current && current.join() === ids.join()) return;
  current = ids;
  listeners.forEach((l) => l());
}
function useHere(initial: string[]) {
  return useSyncExternalStore(
    (cb) => (listeners.add(cb), () => void listeners.delete(cb)),
    () => current ?? initial,
    () => initial,
  );
}

type Member = { userId: string; email: string; role: string };
const short = (email: string) => email.split("@")[0];

/** "bob and carol are looking at this now", hidden when you are alone. */
export function HereBar({ members, meId, initial }: { members: Member[]; meId: string; initial: string[] }) {
  const here = useHere(initial);
  const others = members.filter((m) => m.userId !== meId && here.includes(m.userId));
  if (!others.length) return null;
  const names = others.map((m) => short(m.email));
  const text = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  return (
    <p className="here-bar" role="status">
      <span className="here-dot" aria-hidden />
      <span><strong>{text}</strong> {names.length === 1 ? "is" : "are"} here now</span>
    </p>
  );
}

export function PeopleList({ members, meId, initial }: { members: Member[]; meId: string; initial: string[] }) {
  const here = useHere(initial);
  return (
    <ul className="plain people">
      {members.map((m) => {
        const on = here.includes(m.userId);
        return (
          <li key={m.userId}>
            <span className={`here-dot${on ? " on" : ""}`} role="img" aria-label={on ? "here now" : "not here"} />
            <span className="p-name">{m.email}{m.userId === meId ? " (you)" : ""}</span> <span className="pill">{m.role}</span>
          </li>
        );
      })}
    </ul>
  );
}
