"use client";

import * as DM from "@radix-ui/react-dropdown-menu";
import { useState, useSyncExternalStore, useTransition } from "react";
import { setIconAction } from "../../item-actions";
import { Avatar } from "../../avatar";
import { ICONS, iconSrc } from "@/lib/icons";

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

const ICON_NAME: Record<string, string> = Object.fromEntries(ICONS.map((i, n) => [i, ["fox", "bear", "owl", "wolf", "deer", "frog", "hedgehog", "rabbit", "raccoon", "penguin", "octopus", "butterfly", "turtle", "lion", "tiger", "panda", "koala", "unicorn", "bee", "eagle", "whale", "shark", "dinosaur", "ladybug"][n]]));

type Member = { userId: string; name: string; role: string; icon: string | null };

/** "🦊 bob and 🐻 carol are here now", hidden when you are alone. */
export function HereBar({ members, meId, initial }: { members: Member[]; meId: string; initial: string[] }) {
  const here = useHere(initial);
  const others = members.filter((m) => m.userId !== meId && here.includes(m.userId));
  if (!others.length) return null;
  return (
    <p className="here-bar" role="status">
      <span className="here-dot" aria-hidden />
      <span>
        {others.map((m, i) => (
          <span key={m.userId}>
            {i > 0 && (i === others.length - 1 ? " and " : ", ")}
            <Avatar icon={m.icon} size={20} /> <strong>{m.name}</strong>
          </span>
        ))}{" "}
        {others.length === 1 ? "is" : "are"} here now
      </span>
    </p>
  );
}

export function PeopleList({ eventId, members, meId, initial }: { eventId: string; members: Member[]; meId: string; initial: string[] }) {
  const here = useHere(initial);
  const taken = new Map(members.filter((m) => m.icon).map((m) => [m.icon!, m.userId]));
  return (
    <ul className="plain people">
      {members.map((m) => {
        const on = here.includes(m.userId);
        const me = m.userId === meId;
        return (
          <li key={m.userId}>
            {me ? <IconPicker eventId={eventId} icon={m.icon} taken={taken} meId={meId} on={on} /> : <Avatar icon={m.icon} size={32} on={on} />}
            <span className="p-name">
              {m.name}
              {me ? " (you)" : ""}
              <span className="sr-only">{on ? ", here now" : ""}</span>
            </span>{" "}
            <span className="pill">{m.role}</span>
          </li>
        );
      })}
    </ul>
  );
}

/** Your own avatar is a button: pick another icon. Icons other people have are greyed out. */
function IconPicker({ eventId, icon, taken, meId, on }: { eventId: string; icon: string | null; taken: Map<string, string>; meId: string; on: boolean }) {
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string>();
  return (
    <DM.Root>
      <DM.Trigger asChild>
        <button type="button" className="avatar-btn" aria-label={`Your icon: ${ICON_NAME[icon ?? ""] ?? "none"}. Change it`} title="Change your icon" disabled={pending}>
          <Avatar icon={icon} size={32} on={on} />
        </button>
      </DM.Trigger>
      <DM.Portal>
        <DM.Content className="sel-content icon-grid" align="start" sideOffset={6} collisionPadding={8}>
          <p className="icon-grid-title">Pick your icon</p>
          <div className="icon-grid-items">
            {ICONS.map((i) => {
              const other = taken.get(i) && taken.get(i) !== meId;
              return (
                <DM.Item
                  key={i}
                  disabled={Boolean(other)}
                  className={`icon-opt${i === icon ? " sel" : ""}`}
                  aria-label={other ? `${ICON_NAME[i]} (taken)` : ICON_NAME[i]}
                  data-icon={i}
                  onSelect={() => start(async () => setErr((await setIconAction({ eventId, icon: i })).error))}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={iconSrc(i) ?? ""} alt="" width={40} height={40} draggable={false} />
                </DM.Item>
              );
            })}
          </div>
          {err && <p className="error small" role="alert">{err}</p>}
        </DM.Content>
      </DM.Portal>
    </DM.Root>
  );
}
