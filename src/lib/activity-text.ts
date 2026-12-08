// Turns raw activity rows into short human sentences. Pure functions, no React, easy to test.

export type RawActivity = {
  id: string;
  at: Date;
  actorId: string | null;
  entity: string;
  entityId: string | null;
  action: string;
  before: unknown;
  after: unknown;
};

export type FeedEntry = {
  id: string;
  at: string; // ISO
  actorId: string | null;
  actorName: string; // "You" for the viewer
  actorIcon: string | null;
  mine: boolean;
  /** Sentence after the actor's name, e.g. `took “Gas stove”`. */
  text: string;
  /** Short form for a row that already shows the title, e.g. `took it`. */
  short: string;
  /** `entity/action`, e.g. `claim/taken`. */
  kind: string;
  itemIds: string[];
};

type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (v && typeof v === "object" ? (v as Obj) : {});
const s = (v: unknown) => (typeof v === "string" ? v : "");
const n = (v: unknown) => (typeof v === "number" ? v : null);
const q = (t: string) => `“${t}”`;

const MODE: Record<string, string> = { single: "one person", per_person: "everyone brings their own", quantity: "split between people" };
const KIND: Record<string, string> = { buy: "Bring", task: "Task" };

export function buildFeed(rows: RawActivity[], ctx: { meId: string; nameOf: (id: string) => string; iconOf?: (id: string) => string | null }): FeedEntry[] {
  const who = (id: string) => (id === ctx.meId ? "You" : ctx.nameOf(id));
  const poss = (id: string) => (id === ctx.meId ? "your" : `${ctx.nameOf(id)}'s`);

  const one = (r: RawActivity): FeedEntry => {
    const b = o(r.before);
    const a = o(r.after);
    const title = s(a.title) || s(b.title);
    let text = `${r.entity} ${r.action}`;
    let short = r.action;
    let itemId = r.entity === "item" ? r.entityId : s(b.itemId) || s(a.itemId) || null;

    const key = `${r.entity}/${r.action}`;
    switch (key) {
      case "event/created":
        text = "created the event";
        short = "created the event";
        break;
      case "item/added": {
        const mode = s(a.mode);
        const extra = mode === "per_person" ? " (everyone brings their own)" : mode === "quantity" ? ` (${n(a.quantityTotal) ?? "?"} needed)` : "";
        text = `added ${q(title)}${extra}`;
        short = "added it";
        break;
      }
      case "item/updated": {
        const parts: string[] = [];
        if (s(b.title) && s(a.title) && s(b.title) !== s(a.title)) parts.push(`renamed ${q(s(b.title))} to ${q(s(a.title))}`);
        if (b.type !== undefined && a.type !== undefined && b.type !== a.type) parts.push(`changed ${q(title)} to ${KIND[s(a.type)] ?? s(a.type)}`);
        if (b.mode !== undefined && a.mode !== undefined && b.mode !== a.mode) {
          const amount = s(a.mode) === "quantity" ? ` (${n(a.quantityTotal) ?? "?"})` : "";
          parts.push(`changed ${q(title)} to ${MODE[s(a.mode)] ?? s(a.mode)}${amount}`);
        } else if (n(b.quantityTotal) !== n(a.quantityTotal) && n(b.quantityTotal) !== null && n(a.quantityTotal) !== null) {
          parts.push(`changed the amount of ${q(title)} from ${n(b.quantityTotal)} to ${n(a.quantityTotal)}`);
        }
        if ((b.notes ?? null) !== (a.notes ?? null)) parts.push(`edited the note on ${q(title)}`);
        text = parts.length ? parts.join("; ") : `edited ${q(title)}`;
        short = parts.length ? "edited it" : "edited it";
        break;
      }
      case "item/assignments cleared": {
        const ids = Array.isArray(b.userIds) ? b.userIds.length : 0;
        const done = n(b.done) ?? 0;
        text = `removed ${ids} assignment${ids === 1 ? "" : "s"} from ${q(title)}${done ? ` (${done} already done)` : ""}`;
        short = `removed ${ids} assignments`;
        break;
      }
      case "item/deleted":
        text = `deleted ${q(title)}`;
        short = "deleted it";
        break;
      case "claim/taken": {
        const qty = n(a.quantity) ?? 1;
        const had = n(b.quantity);
        text = had ? `took more of ${q(title)} (now ×${qty})` : qty > 1 ? `took ${qty} of ${q(title)}` : `took ${q(title)}`;
        short = had ? "took more" : qty > 1 ? `took ${qty}` : "took it";
        break;
      }
      case "claim/released": {
        const holder = s(b.userId);
        if (holder && holder !== r.actorId) {
          text = `removed ${who(holder)} from ${q(title)}`;
          short = `removed ${who(holder)}`;
        } else {
          text = `released ${q(title)}`;
          short = "released it";
        }
        break;
      }
      case "claim/reassigned": {
        const from = s(b.userId);
        const to = s(a.userId);
        if (from && from === r.actorId) text = `gave ${q(title)} to ${who(to)}`;
        else if (to && to === r.actorId) text = `took over ${q(title)} from ${who(from)}`;
        else text = `moved ${q(title)} from ${who(from)} to ${who(to)}`;
        short = to === r.actorId ? `took over from ${who(from)}` : `gave it to ${who(to)}`;
        break;
      }
      case "claim/done":
      case "claim/reopened": {
        const done = r.action === "done";
        const holder = s(a.userId);
        const own = !holder || holder === r.actorId;
        text = `${done ? "marked" : "reopened"} ${own ? "" : poss(holder) + " "}${q(title)}${done ? " done" : ""}`;
        short = done ? (own ? "marked it done" : `marked ${poss(holder)} done`) : "reopened it";
        break;
      }
      case "membership/joined via invite link":
        text = "joined the event";
        short = "joined";
        break;
      case "invite/regenerated":
        text = "made a new invite link";
        short = "new invite link";
        break;
    }

    return {
      id: r.id,
      at: r.at.toISOString(),
      actorId: r.actorId,
      actorName: r.actorId ? who(r.actorId) : "Someone",
      actorIcon: r.actorId ? (ctx.iconOf?.(r.actorId) ?? null) : null,
      mine: r.actorId === ctx.meId,
      text,
      short,
      kind: key,
      itemIds: itemId ? [itemId] : [],
    };
  };

  // Newest first in, newest first out. Runs of "added" by the same person (e.g. a template) collapse into one line.
  const out: FeedEntry[] = [];
  let run: { titles: string[]; entry: FeedEntry; last: number } | null = null;
  const flush = () => {
    if (!run) return;
    if (run.titles.length > 1) {
      // rows arrive newest first; list the items in the order they were added
      const titles = [...run.titles].reverse();
      const shown = titles.slice(0, 3).map(q).join(", ");
      const more = titles.length - 3;
      run.entry.text = `added ${titles.length} items: ${shown}${more > 0 ? ` and ${more} more` : ""}`;
      run.entry.short = `added ${run.titles.length} items`;
    }
    out.push(run.entry);
    run = null;
  };
  for (const r of rows) {
    const e = one(r);
    const isAdd = r.entity === "item" && r.action === "added";
    if (isAdd) {
      const t = s(o(r.after).title);
      const ts = r.at.getTime();
      if (run && run.entry.actorId === e.actorId && Math.abs(run.last - ts) < 120_000) {
        run.titles.push(t);
        run.entry.itemIds.push(...e.itemIds);
        run.last = ts;
        continue;
      }
      flush();
      run = { titles: [t], entry: e, last: ts };
      continue;
    }
    flush();
    out.push(e);
  }
  flush();
  return out;
}
