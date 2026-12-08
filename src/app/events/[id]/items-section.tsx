import Link from "next/link";
import {
  addItemAction,
  addTemplateAction,
  deleteItemAction,
  doneAction,
  reassignAction,
  releaseAction,
  takeAction,
  updateItemAction,
} from "../../item-actions";
import type { ClaimRow, ItemRow, ItemStatus } from "@/lib/items";

type Row = { item: ItemRow; claims: ClaimRow[]; status: ItemStatus };
type Member = { userId: string; email: string };

const STATUS_LABEL: Record<ItemStatus, string> = {
  unclaimed: "Unclaimed",
  partial: "Partly covered",
  claimed: "In progress",
  done: "Done",
};
const MODE_LABEL = { single: "one person", per_person: "everyone brings their own", quantity: "split between people" } as const;

function Hidden({ eventId, view }: { eventId: string; view: string }) {
  return (
    <>
      <input type="hidden" name="eventId" value={eventId} />
      <input type="hidden" name="view" value={view} />
    </>
  );
}

export function ItemsSection(props: {
  eventId: string;
  meId: string;
  isOwner: boolean;
  members: Member[];
  rows: Row[];
  view: "all" | "mine" | "open";
  error?: string;
}) {
  const { eventId, meId, isOwner, members, rows, view, error } = props;
  const email = (id: string) => members.find((m) => m.userId === id)?.email ?? "someone";
  const view_ = view === "all" ? "" : view;

  const done = rows.filter((r) => r.status === "done").length;
  const open = rows.filter((r) => r.status === "unclaimed" || r.status === "partial").length;
  const pct = rows.length ? Math.round((done / rows.length) * 100) : 0;

  const visible = rows.filter((r) => {
    if (view === "mine") return r.claims.some((c) => c.userId === meId);
    if (view === "open") return r.status === "unclaimed" || r.status === "partial";
    return true;
  });

  const tab = (v: "all" | "mine" | "open", label: string, n?: number) => (
    <Link
      href={v === "all" ? `/events/${eventId}` : `/events/${eventId}?view=${v}`}
      className={`tab${view === v ? " on" : ""}`}
      aria-current={view === v ? "page" : undefined}
    >
      {label}
      {n !== undefined && <span className="count">{n}</span>}
    </Link>
  );

  const myOpen = rows.filter((r) => r.claims.some((c) => c.userId === meId && c.status === "todo")).length;

  return (
    <section className="card stack" id="items">
      <h2>To do and to buy</h2>

      <div aria-label="Progress">
        <div className="bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
          <span style={{ width: `${pct}%` }} />
        </div>
        <p className="muted">
          {done} of {rows.length} done · {open} still need someone
        </p>
      </div>

      {error && <p className="error" role="alert">{error}</p>}

      <nav className="tabs">
        {tab("all", "All", rows.length)}
        {tab("mine", "My stuff", myOpen)}
        {tab("open", "Unclaimed", open)}
      </nav>

      {rows.length === 0 && (
        <form action={addTemplateAction} className="stack">
          <Hidden eventId={eventId} view={view_} />
          <p className="muted">Empty so far. Start from a ready list or add your own below.</p>
          <button>Add camping list</button>
        </form>
      )}
      {rows.length > 0 && visible.length === 0 && (
        <p className="muted">{view === "mine" ? "Nothing assigned to you." : "Nothing unclaimed. Nice."}</p>
      )}

      <ul className="plain items">
        {visible.map(({ item, claims, status }) => {
          const covered = claims.reduce((n, c) => n + c.quantity, 0);
          const left = (item.quantityTotal ?? 0) - covered;
          const mine = claims.find((c) => c.userId === meId);
          return (
            <li key={item.id} className={`item s-${status}`}>
              <div className="item-head">
                <strong>{item.title}</strong>
                <span className="pill alt">{item.type === "buy" ? "buy" : "task"}</span>
                <span className={`pill st-${status}`}>{STATUS_LABEL[status]}</span>
              </div>
              <div className="muted">
                {MODE_LABEL[item.mode]}
                {item.mode === "quantity" && ` · ${covered} of ${item.quantityTotal} covered`}
                {item.notes && ` · ${item.notes}`}
              </div>

              {claims.length > 0 && (
                <ul className="plain claims">
                  {claims.map((c) => {
                    const canAct = c.userId === meId || isOwner;
                    return (
                      <li key={c.id} className={c.status === "done" ? "claim done" : "claim"}>
                        <span className="who">
                          {c.status === "done" ? "✓ " : ""}
                          {c.userId === meId ? "You" : email(c.userId)}
                          {item.mode === "quantity" && ` × ${c.quantity}`}
                        </span>
                        <span className="acts">
                          {canAct && (
                            <form action={doneAction}>
                              <Hidden eventId={eventId} view={view_} />
                              <input type="hidden" name="claimId" value={c.id} />
                              <input type="hidden" name="done" value={c.status === "done" ? "0" : "1"} />
                              <button className="small">{c.status === "done" ? "Undo" : "Done"}</button>
                            </form>
                          )}
                          {item.mode !== "per_person" && (
                            <form action={reassignAction} className="inline">
                              <Hidden eventId={eventId} view={view_} />
                              <input type="hidden" name="claimId" value={c.id} />
                              <select name="toUserId" aria-label="Reassign to" defaultValue="">
                                <option value="" disabled>Reassign…</option>
                                {members.filter((m) => m.userId !== c.userId).map((m) => (
                                  <option key={m.userId} value={m.userId}>{m.userId === meId ? "Me" : m.email}</option>
                                ))}
                              </select>
                              <button className="small ghost">Go</button>
                            </form>
                          )}
                          {canAct && (
                            <form action={releaseAction}>
                              <Hidden eventId={eventId} view={view_} />
                              <input type="hidden" name="claimId" value={c.id} />
                              <button className="small ghost">{item.mode === "per_person" ? "Not bringing" : "Release"}</button>
                            </form>
                          )}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}

              {((item.mode === "single" && claims.length === 0) ||
                (item.mode === "per_person" && !mine) ||
                (item.mode === "quantity" && left > 0)) && (
                <form action={takeAction} className="inline take">
                  <Hidden eventId={eventId} view={view_} />
                  <input type="hidden" name="itemId" value={item.id} />
                  {item.mode === "quantity" && (
                    <input name="quantity" type="number" min={1} max={left} defaultValue={Math.min(left, 1)} aria-label="How many" />
                  )}
                  <button>{item.mode === "per_person" ? "I'll bring it" : "I'll take it"}</button>
                </form>
              )}

              <details className="more">
                <summary>Edit</summary>
                <form action={updateItemAction} className="stack">
                  <Hidden eventId={eventId} view={view_} />
                  <input type="hidden" name="itemId" value={item.id} />
                  <label>Title<input name="title" defaultValue={item.title} required maxLength={120} /></label>
                  <label>Notes<input name="notes" defaultValue={item.notes ?? ""} /></label>
                  <button className="small">Save</button>
                </form>
                {isOwner && (
                  <form action={deleteItemAction}>
                    <Hidden eventId={eventId} view={view_} />
                    <input type="hidden" name="itemId" value={item.id} />
                    <button className="small danger">Delete item</button>
                  </form>
                )}
              </details>
            </li>
          );
        })}
      </ul>

      <form action={addItemAction} className="stack add">
        <Hidden eventId={eventId} view={view_} />
        <h3>Add something</h3>
        <label>What<input name="title" placeholder="Gas stove" required maxLength={120} /></label>
        <div className="row">
          <label>Kind
            <select name="type" defaultValue="buy">
              <option value="buy">Buy / bring</option>
              <option value="task">Task</option>
            </select>
          </label>
          <label>Who
            <select name="mode" defaultValue="single">
              <option value="single">One person</option>
              <option value="per_person">Everyone brings their own</option>
              <option value="quantity">Split an amount</option>
            </select>
          </label>
          <label>Amount
            <input name="quantity" type="number" min={1} placeholder="only for split" />
          </label>
        </div>
        <label>Notes (optional)<input name="notes" /></label>
        <button>Add</button>
      </form>
    </section>
  );
}
