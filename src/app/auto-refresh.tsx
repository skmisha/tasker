"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { setHere } from "./events/[id]/presence";

/**
 * Keeps an open event page current. Every few seconds (only while the tab is visible) it asks a tiny
 * endpoint for the event's version and refreshes the server-rendered data when it changed.
 * Client state (open menus, half-typed text, scroll) is preserved by router.refresh().
 */
export function AutoRefresh({ eventId, version, intervalMs = 5000 }: { eventId: string; version: string; intervalMs?: number }) {
  const router = useRouter();
  const seen = useRef(version);

  useEffect(() => {
    seen.current = version;
  }, [version]);

  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const check = async () => {
      if (stopped) return;
      if (document.visibilityState === "visible") {
        try {
          const r = await fetch(`/api/events/${eventId}/version`, { cache: "no-store" });
          if (r.ok) {
            const { v, here } = (await r.json()) as { v: string; here?: string[] };
            if (Array.isArray(here)) setHere(here);
            if (v !== seen.current) {
              seen.current = v;
              router.refresh();
            }
          } else if (r.status === 401 || r.status === 404) {
            router.refresh(); // signed out or removed: let the server render decide what to show
            return;
          }
        } catch {
          // offline or a blip: try again next tick
        }
      }
      timer = setTimeout(check, intervalMs);
    };

    const wake = () => {
      if (document.visibilityState !== "visible") return;
      clearTimeout(timer);
      void check();
    };

    timer = setTimeout(check, intervalMs);
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("online", wake);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("online", wake);
    };
  }, [eventId, intervalMs, router]);

  return null;
}
