"use client";

import { useEffect, useRef, useState } from "react";

/** Compact "copy the invite link" strip for small screens (the full invite card sits lower on the page). */
export function InviteBar({ link, people }: { link: string; people: number }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  async function copy() {
    let ok = true;
    try {
      await navigator.clipboard.writeText(link);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = link;
      ta.style.cssText = "position:fixed;opacity:0";
      document.body.appendChild(ta);
      ta.select();
      ok = document.execCommand("copy");
      ta.remove();
    }
    setState(ok ? "copied" : "failed");
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setState("idle"), 2200);
  }

  return (
    <div className="invite-bar">
      <span className="muted">{people} {people === 1 ? "person" : "people"} · invite friends</span>
      <button type="button" className={`sm${state === "copied" ? " ok" : ""}`} onClick={copy}>
        {state === "copied" ? "Link copied ✓" : state === "failed" ? "Copy failed" : "Copy invite link"}
      </button>
      <span className="sr-only" role="status">{state === "copied" ? "Invite link copied" : ""}</span>
    </div>
  );
}
