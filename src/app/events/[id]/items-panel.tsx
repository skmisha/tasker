"use client";

import * as DM from "@radix-ui/react-dropdown-menu";
import { useEffect, useOptimistic, useRef, useState, useTransition } from "react";
import {
  addItemAction,
  addTemplateAction,
  deleteItemAction,
  doneAction,
  reassignAction,
  releaseAction,
  takeAction,
  updateItemAction,
  type ActionResult,
} from "../../item-actions";
import type { FeedEntry } from "@/lib/activity-text";
import { ImportPanel } from "./import-panel";
import { RelTime } from "../../rel-time";
import { Select } from "../../select";

export type PItem = { id: string; title: string; type: "task" | "buy"; mode: "single" | "per_person" | "quantity"; quantityTotal: number | null; notes: string | null };
export type PClaim = { id: string; userId: string; quantity: number; status: "todo" | "done" };
export type PStatus = "unclaimed" | "partial" | "claimed" | "done";
export type PRow = { item: PItem; claims: PClaim[]; status: PStatus };
export type PMember = { userId: string; email: string };

type Run = (fn: () => Promise<ActionResult | void>, after?: (r: ActionResult) => void) => void;
type View = "all" | "mine" | "open";

const short = (email: string) => email.split("@")[0];

function Icon({ d, size = 20 }: { d: string; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}
const CHECK = "M5 12.5l4.5 4.5L19 7.5";

export function ItemsPanel(props: { eventId: string; meId: string; isOwner: boolean; members: PMember[]; rows: PRow[]; feed: FeedEntry[]; now: string }) {
  const { eventId, meId, isOwner, members, rows, feed, now } = props;
  const [view, setView] = useState<View>("all");
  const [pending, start] = useTransition();
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const [importOpen, setImportOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const run: Run = (fn, after) => {
    start(async () => {
      const r = await fn();
      clearTimeout(timer.current);
      setError(r?.error);
      setNotice(r?.notice);
      if (r?.error || r?.notice) timer.current = setTimeout(() => { setError(undefined); setNotice(undefined); }, 6000);
      if (r) after?.(r);
    });
  };
  useEffect(() => () => clearTimeout(timer.current), []);

  const mine = (r: PRow) => r.claims.some((c) => c.userId === meId);
  const needs = (r: PRow) => r.status === "unclaimed" || r.status === "partial";
  const done = rows.filter((r) => r.status === "done").length;
  const needCount = rows.filter(needs).length;
  const myOpen = rows.filter((r) => r.claims.some((c) => c.userId === meId && c.status === "todo")).length;
  const pct = rows.length ? Math.round((done / rows.length) * 100) : 0;

  const visible = rows.filter((r) => (view === "mine" ? mine(r) : view === "open" ? needs(r) : true));
  const groups = [
    { key: "needs", title: "Needs someone", rows: visible.filter(needs) },
    { key: "progress", title: "In progress", rows: visible.filter((r) => r.status === "claimed") },
    { key: "done", title: "Done", rows: visible.filter((r) => r.status === "done") },
  ].filter((g) => g.rows.length);

  const tab = (v: View, label: string, n: number) => (
    <button type="button" className={`tab${view === v ? " on" : ""}`} aria-pressed={view === v} onClick={() => setView(v)}>
      {label}
      <span className="count">{n}</span>
    </button>
  );

  const renderRow = (r: PRow) => (
    <ItemRow key={r.item.id} row={r} eventId={eventId} meId={meId} isOwner={isOwner} members={members} run={run} history={feed.filter((e) => e.itemIds.includes(r.item.id))} now={now} />
  );

  return (
    <section className="card stack items-panel" id="items" aria-busy={pending}>
      <div className="panel-head">
        <h2>To do and to bring</h2>
        <span className="muted">{done} of {rows.length} done</span>
      </div>
      <div className="bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Progress">
        <span style={{ width: `${pct}%` }} />
      </div>

      <QuickAdd eventId={eventId} run={run} />
      <ImportPanel eventId={eventId} existingTitles={rows.map((r) => r.item.title)} open={importOpen} onOpenChange={setImportOpen} busy={pending} run={run} />

      <div className="toast-slot" aria-live="polite">
        {error && (
          <p className="toast" role="alert">
            {error}
            <button type="button" className="toast-x" aria-label="Dismiss" onClick={() => setError(undefined)}>×</button>
          </p>
        )}
        {notice && (
          <p className="toast ok" role="status">
            {notice}
            <button type="button" className="toast-x" aria-label="Dismiss" onClick={() => setNotice(undefined)}>×</button>
          </p>
        )}
      </div>

      {rows.length === 0 ? (
        <div className="empty-list stack">
          <p className="muted">Nothing here yet. Add the first item above, or start from a ready list.</p>
          <button type="button" className="ghost" disabled={pending} onClick={() => run(() => addTemplateAction({ eventId }))}>
            Add camping list
          </button>
          <button type="button" className="ghost" onClick={() => setImportOpen(true)}>
            Import from CSV
          </button>
        </div>
      ) : (
        <>
          <nav className="tabs" aria-label="Filter items">
            {tab("all", "All", rows.length)}
            {tab("mine", "Mine", myOpen)}
            {tab("open", "Needs someone", needCount)}
          </nav>
          {groups.length === 0 && <p className="muted">{view === "mine" ? "Nothing assigned to you." : "Everything is covered. Nice."}</p>}
          {groups.map((g) =>
            g.key === "done" ? (
              <details key={g.key} className="group">
                <summary>
                  {g.title} <span className="count">{g.rows.length}</span>
                </summary>
                <ul className="plain list">{g.rows.map(renderRow)}</ul>
              </details>
            ) : (
              <div key={g.key} className="group">
                <h3>
                  {g.title} <span className="count">{g.rows.length}</span>
                </h3>
                <ul className="plain list">{g.rows.map(renderRow)}</ul>
              </div>
            ),
          )}
        </>
      )}
    </section>
  );
}

/* ------------------------------------------------------------------ quick add */

function QuickAdd({ eventId, run }: { eventId: string; run: Run }) {
  const [title, setTitle] = useState("");
  const [type, setType] = useState("buy");
  const [mode, setMode] = useState("single");
  const [qty, setQty] = useState("");
  const [notes, setNotes] = useState("");
  const [more, setMore] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const t = title.trim();
    if (!t) return input.current?.focus();
    run(async () => {
      const r = await addItemAction({ eventId, title: t, type, mode, quantity: qty, notes });
      if (!r.error) {
        setTitle("");
        setNotes("");
        input.current?.focus();
      }
      return r;
    });
  }

  return (
    <form onSubmit={submit} className="quick-add">
      <div className="qa-row">
        <input
          ref={input}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Add an item…"
          aria-label="New item"
          maxLength={120}
          enterKeyHint="done"
          autoComplete="off"
        />
        <button type="submit" aria-label="Add item">Add</button>
      </div>
      <button type="button" className="link more-toggle" aria-expanded={more} onClick={() => setMore((m) => !m)}>
        {more ? "Fewer options" : "Options"}
        <span className="muted">
          {" "}
          · {type === "buy" ? "Bring" : "Task"} · {mode === "single" ? "one person" : mode === "per_person" ? "everyone" : "split"}
        </span>
      </button>
      {more && (
        <div className="row qa-more">
          <div className="field">
            <span>Kind</span>
            <Select name="type" ariaLabel="Kind" defaultValue="buy" onChange={setType} options={[{ value: "buy", label: "Bring" }, { value: "task", label: "Task" }]} />
          </div>
          <div className="field">
            <span>Who</span>
            <Select
              name="mode"
              ariaLabel="Who does it"
              defaultValue="single"
              onChange={setMode}
              options={[
                { value: "single", label: "One person" },
                { value: "per_person", label: "Everyone brings their own" },
                { value: "quantity", label: "Split an amount" },
              ]}
            />
          </div>
          {mode === "quantity" && (
            <label>
              Amount
              <input type="number" min={1} required inputMode="numeric" placeholder="e.g. 12" value={qty} onChange={(e) => setQty(e.target.value)} />
            </label>
          )}
          <label className="grow">
            Note (optional)
            <input value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={200} />
          </label>
        </div>
      )}
    </form>
  );
}

/* ------------------------------------------------------------------ one row */

function ItemRow({ row, eventId, meId, isOwner, members, run, history, now }: { row: PRow; eventId: string; meId: string; isOwner: boolean; members: PMember[]; run: Run; history: FeedEntry[]; now: string }) {
  const { item, claims, status } = row;
  const [editing, setEditing] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const last = history[0];
  const recentByOther = last && !last.mine && last.kind !== "item/added" && new Date(now).getTime() - new Date(last.at).getTime() < 10 * 60_000 ? last : null;
  const [qty, setQty] = useState(1);
  const name = (id: string) => (id === meId ? "You" : short(members.find((m) => m.userId === id)?.email ?? "someone"));

  const mine = claims.find((c) => c.userId === meId);
  const covered = claims.reduce((n, c) => n + c.quantity, 0);
  const left = (item.quantityTotal ?? 0) - covered;
  const doneCount = claims.filter((c) => c.status === "done").length;

  const [myDone, setMyDone] = useOptimistic(mine?.status === "done", (_: boolean, v: boolean) => v);

  const canTake =
    (item.mode === "single" && claims.length === 0) || (item.mode === "per_person" && !mine) || (item.mode === "quantity" && left > 0);

  let who: string;
  if (item.mode === "per_person") who = `Everyone brings their own · ${doneCount} of ${claims.length} ready`;
  else if (item.mode === "quantity") who = `${covered} of ${item.quantityTotal} covered${claims.length ? " · " + claims.map((c) => `${name(c.userId)} ×${c.quantity}`).join(", ") : ""}`;
  else who = claims.length ? name(claims[0].userId) : "";

  const sub = [item.type === "buy" ? "Bring" : "Task", who, item.notes].filter(Boolean).join(" · ");

  const toggleDone = () =>
    run(async () => {
      setMyDone(!myDone);
      return doneAction({ eventId, claimId: mine!.id, done: !myDone });
    });

  // Claims this person may act on: their own, or any when they own the event.
  const actable = claims.filter((c) => c.userId === meId || isOwner);

  if (editing) {
    return (
      <li className="row-item editing">
        <EditForm
          item={item}
          claimsCount={claims.length}
          covered={covered}
          onCancel={() => setEditing(false)}
          onSave={(v) => {
            setEditing(false);
            run(() => updateItemAction({ eventId, itemId: item.id, ...v }));
          }}
        />
      </li>
    );
  }

  const leftControl = mine ? (
    <button type="button" role="checkbox" aria-checked={myDone} aria-label={`${item.title}: mark ${myDone ? "not done" : "done"}`} className={`check${myDone ? " on" : ""}`} onClick={toggleDone}>
      {myDone && <Icon d={CHECK} size={18} />}
    </button>
  ) : status === "done" ? (
    <span className="check on static" aria-label="Done"><Icon d={CHECK} size={18} /></span>
  ) : claims.length ? (
    <span className="avatar" aria-hidden="true">{short(members.find((m) => m.userId === claims[0].userId)?.email ?? "?").slice(0, 1).toUpperCase()}</span>
  ) : (
    <span className="check dashed" aria-label="Unclaimed" />
  );

  return (
    <li className={`row-item s-${status}${myDone ? " mine-done" : ""}`}>
      <div className="lead">{leftControl}</div>
      <div className="body">
        <div className={`title${status === "done" ? " struck" : ""}`}>{item.title}</div>
        <div className={`sub${status === "unclaimed" && item.mode === "quantity" ? " alert" : ""}`}>{sub}</div>
        {recentByOther && (
          <div className="who-changed">
            <strong>{recentByOther.actorName}</strong> {recentByOther.short} · <RelTime at={recentByOther.at} now={now} />
          </div>
        )}
        {item.mode === "quantity" && left > 0 && (
          <div className="stepper">
            <button type="button" className="ghost sm" aria-label="Less" disabled={qty <= 1} onClick={() => setQty((q) => Math.max(1, q - 1))}>−</button>
            <span className="qty" aria-live="polite">{Math.min(qty, left)}</span>
            <button type="button" className="ghost sm" aria-label="More" disabled={qty >= left} onClick={() => setQty((q) => Math.min(left, q + 1))}>+</button>
            <button type="button" className="sm" onClick={() => run(() => takeAction({ eventId, itemId: item.id, quantity: Math.min(qty, left) }))}>
              Take {Math.min(qty, left)}
            </button>
          </div>
        )}
      </div>
      <div className="end">
        {canTake && item.mode !== "quantity" && (
          <button type="button" className="sm take" onClick={() => run(() => takeAction({ eventId, itemId: item.id }))}>
            {item.mode === "per_person" ? "I'll bring" : "Take"}
          </button>
        )}
        <DM.Root>
          <DM.Trigger asChild>
            <button type="button" className="icon-btn menu-btn" aria-label={`More actions for ${item.title}`}>
              <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" /></svg>
            </button>
          </DM.Trigger>
          <DM.Portal>
            <DM.Content className="sel-content menu" align="end" sideOffset={6} collisionPadding={12}>
              {actable.map((c) => {
                const prefix = c.userId === meId ? "" : `${name(c.userId)}: `;
                return (
                  <div key={c.id}>
                    {c.userId !== meId && c.status !== "done" && (
                      <DM.Item className="sel-item" onSelect={() => run(() => doneAction({ eventId, claimId: c.id, done: true }))}>
                        {prefix}Mark done
                      </DM.Item>
                    )}
                    {item.mode !== "per_person" && (
                      <DM.Sub>
                        <DM.SubTrigger className="sel-item sub-trigger">
                          {prefix}Reassign to…
                          <Icon d="M9 6l6 6-6 6" size={16} />
                        </DM.SubTrigger>
                        <DM.Portal>
                          <DM.SubContent className="sel-content menu" sideOffset={6} collisionPadding={12}>
                            {members
                              .filter((m) => m.userId !== c.userId)
                              .map((m) => (
                                <DM.Item key={m.userId} className="sel-item" onSelect={() => run(() => reassignAction({ eventId, claimId: c.id, toUserId: m.userId }))}>
                                  {m.userId === meId ? "Me" : m.email}
                                </DM.Item>
                              ))}
                          </DM.SubContent>
                        </DM.Portal>
                      </DM.Sub>
                    )}
                    <DM.Item className="sel-item" onSelect={() => run(() => releaseAction({ eventId, claimId: c.id }))}>
                      {prefix}
                      {item.mode === "per_person" ? "Not bringing" : "Release"}
                    </DM.Item>
                  </div>
                );
              })}
              <DM.Item className="sel-item" onSelect={() => setEditing(true)}>Edit</DM.Item>
              <DM.Item className="sel-item" onSelect={() => setShowHistory((v) => !v)}>
                {showHistory ? "Hide history" : `History${history.length ? ` (${history.length})` : ""}`}
              </DM.Item>
              {isOwner && (
                <DM.Item
                  className="sel-item danger-item"
                  onSelect={() => {
                    if (window.confirm(`Delete “${item.title}” for everyone?`)) run(() => deleteItemAction({ eventId, itemId: item.id }));
                  }}
                >
                  Delete
                </DM.Item>
              )}
            </DM.Content>
          </DM.Portal>
        </DM.Root>
      </div>
      {showHistory && (
        <div className="history">
          {history.length === 0 ? (
            <p className="muted">No changes recorded yet.</p>
          ) : (
            <ul className="plain feed">
              {history.slice(0, 20).map((e) => (
                <li key={e.id} className={e.mine ? "mine" : ""}>
                  <span className="feed-text">
                    <strong>{e.actorName}</strong> {e.text}
                  </span>
                  <span className="feed-time muted">
                    <RelTime at={e.at} now={now} />
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </li>
  );
}

type EditValues = { title: string; notes: string; type: string; mode: string; quantity: string };

function EditForm({ item, claimsCount, covered, onSave, onCancel }: { item: PItem; claimsCount: number; covered: number; onSave: (v: EditValues) => void; onCancel: () => void }) {
  const [title, setTitle] = useState(item.title);
  const [notes, setNotes] = useState(item.notes ?? "");
  const [type, setType] = useState<string>(item.type);
  const [mode, setMode] = useState<string>(item.mode);
  const [qty, setQty] = useState(String(item.quantityTotal ?? Math.max(covered, 1)));

  const clearing = mode === "single" && item.mode !== "single" && claimsCount > 1;

  return (
    <form
      className="stack edit-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (!title.trim()) return;
        if (clearing && !window.confirm(`Switching to “one person” removes the ${claimsCount} current assignments, so someone can take it again. Continue?`)) return;
        onSave({ title, notes, type, mode, quantity: qty });
      }}
    >
      <label>
        Title
        <input value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={120} autoFocus />
      </label>
      <div className="row">
        <div className="field">
          <span>Kind</span>
          <Select name="type" ariaLabel="Kind" defaultValue={item.type} onChange={setType} options={[{ value: "buy", label: "Bring" }, { value: "task", label: "Task" }]} />
        </div>
        <div className="field">
          <span>Who</span>
          <Select
            name="mode"
            ariaLabel="Who does it"
            defaultValue={item.mode}
            onChange={setMode}
            options={[
              { value: "single", label: "One person" },
              { value: "per_person", label: "Everyone brings their own" },
              { value: "quantity", label: "Split an amount" },
            ]}
          />
        </div>
        {mode === "quantity" && (
          <label>
            Amount{covered > 0 ? ` (at least ${covered})` : ""}
            <input type="number" inputMode="numeric" min={Math.max(covered, 1)} required value={qty} onChange={(e) => setQty(e.target.value)} />
          </label>
        )}
      </div>
      {mode !== item.mode && (
        <p className="hint" role="note">
          {mode === "single"
            ? clearing
              ? `The ${claimsCount} current assignments will be removed.`
              : "It will be one shared item."
            : mode === "per_person"
              ? "Everyone in the event gets their own line to tick off."
              : "People can each take part of the amount."}
        </p>
      )}
      <label>
        Note
        <input value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={200} />
      </label>
      <div className="row-btns">
        <button type="submit">Save</button>
        <button type="button" className="ghost" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}
