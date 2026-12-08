"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { connectTelegramAction, disconnectTelegramAction, testTelegramAction } from "./actions";

export function TelegramCard({ linked, enabled }: { linked: boolean; enabled: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [url, setUrl] = useState<string>();
  const [msg, setMsg] = useState<string>();
  const [err, setErr] = useState<string>();

  // While waiting for the user to press Start in Telegram, check every 2.5 s whether it happened.
  useEffect(() => {
    if (!url || linked) return;
    const t = setInterval(() => router.refresh(), 2500);
    return () => clearInterval(t);
  }, [url, linked, router]);
  useEffect(() => {
    if (linked) setUrl(undefined);
  }, [linked]);

  if (!enabled) return <p className="muted">Telegram notifications are not set up on this server yet.</p>;

  return (
    <div className="stack">
      {linked ? (
        <>
          <p>
            <span className="pill ok-pill">Connected</span> You get a Telegram message when someone hands you an item, removes you from one, edits
            something you are bringing, or (for owners) when a friend joins.
          </p>
          <div className="row import-actions">
            <button
              type="button"
              className="ghost"
              disabled={pending}
              onClick={() => start(async () => { const r = await testTelegramAction(); setErr(r.error); setMsg(r.ok ? "Sent. Check Telegram." : undefined); })}
            >
              Send a test message
            </button>
            <button type="button" className="ghost" disabled={pending} onClick={() => start(async () => { await disconnectTelegramAction(); setMsg(undefined); router.refresh(); })}>
              Disconnect
            </button>
          </div>
        </>
      ) : (
        <>
          <p className="muted">Get a message in Telegram when something changes in what you are bringing.</p>
          {url ? (
            <>
              <a className="btn" href={url} target="_blank" rel="noreferrer">Open Telegram and press Start</a>
              <p className="muted small">Waiting for you to press Start… this page updates by itself. The link works for 30 minutes.</p>
            </>
          ) : (
            <button type="button" disabled={pending} onClick={() => start(async () => { const r = await connectTelegramAction(); setUrl(r.url); setErr(r.error); })}>
              Connect Telegram
            </button>
          )}
        </>
      )}
      {msg && <p role="status" className="muted">{msg}</p>}
      {err && <p className="error" role="alert">{err}</p>}
    </div>
  );
}
