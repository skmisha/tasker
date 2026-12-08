"use client";

import { useSyncExternalStore } from "react";

// One shared 30 s ticker for every timestamp on the page.
let tick = 0;
let timer: ReturnType<typeof setInterval> | undefined;
const listeners = new Set<() => void>();
function subscribe(cb: () => void) {
  listeners.add(cb);
  if (!timer) {
    timer = setInterval(() => {
      tick += 1;
      listeners.forEach((l) => l());
    }, 30_000);
  }
  return () => {
    listeners.delete(cb);
    if (!listeners.size && timer) {
      clearInterval(timer);
      timer = undefined;
    }
  };
}
const getTick = () => tick;

export function ago(from: number, now: number) {
  const s = Math.max(0, Math.round((now - from) / 1000));
  if (s < 45) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return d === 1 ? "yesterday" : `${d} days ago`;
}

/** `now` is the server's clock at render time, so server and first client render agree. */
export function RelTime({ at, now }: { at: string; now: string }) {
  const t = useSyncExternalStore(subscribe, getTick, () => 0);
  const current = t === 0 ? new Date(now).getTime() : Date.now();
  const when = new Date(at);
  return (
    <time dateTime={at} title={when.toLocaleString()} suppressHydrationWarning>
      {ago(when.getTime(), current)}
    </time>
  );
}
