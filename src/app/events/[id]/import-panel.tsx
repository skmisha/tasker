"use client";

import { useMemo, useState } from "react";
import { importCsvAction, type ActionResult } from "../../item-actions";
import { CSV_TEMPLATE, MAX_CHARS, parseItemsCsv } from "@/lib/csv";

const WHO = { single: "One person", per_person: "Everyone", quantity: "Split" } as const;

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob(["﻿" + text], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function ImportPanel(props: {
  eventId: string;
  existingTitles: string[];
  open: boolean;
  onOpenChange: (o: boolean) => void;
  busy: boolean;
  run: (fn: () => Promise<ActionResult>, after?: (r: ActionResult) => void) => void;
}) {
  const { eventId, existingTitles, open, onOpenChange, busy, run } = props;
  const [text, setText] = useState("");
  const [skipDup, setSkipDup] = useState(true);
  const [fileError, setFileError] = useState<string>();

  const parsed = useMemo(() => parseItemsCsv(text), [text]);
  const have = useMemo(() => new Set(existingTitles.map((t) => t.trim().toLowerCase())), [existingTitles]);
  const seen = new Set<string>();
  const marked = parsed.rows.map((r) => {
    const key = r.title.toLowerCase();
    const dup = !r.problems.length && (have.has(key) || seen.has(key));
    seen.add(key);
    return { r, dup };
  });
  const importable = marked.filter((m) => !m.r.problems.length && !(skipDup && m.dup)).length;
  const bad = marked.filter((m) => m.r.problems.length).length;
  const dups = marked.filter((m) => m.dup).length;

  async function onFile(f: File | undefined) {
    setFileError(undefined);
    if (!f) return;
    if (f.size > MAX_CHARS) return setFileError("That file is too big (200 KB max).");
    setText(await f.text());
  }

  return (
    <details className="import" open={open} onToggle={(e) => onOpenChange((e.currentTarget as HTMLDetailsElement).open)}>
      <summary>Import or export CSV</summary>
      <div className="stack import-body">
        <p className="muted small">
          Paste rows or pick a file. Columns: <code>title, kind, who, amount, note</code>. Commas, semicolons and tabs all work, and
          so do Russian headers. A single column of names is fine too.
        </p>
        <textarea
          aria-label="CSV text"
          rows={5}
          placeholder={"Tent,bring,everyone\nBook the campsite,task,one\nWater,bring,split,12"}
          value={text}
          maxLength={MAX_CHARS}
          onChange={(e) => setText(e.target.value)}
        />
        <div className="row import-actions">
          <label className="file-btn ghost">
            Choose file
            <input type="file" accept=".csv,.tsv,.txt,text/csv,text/plain" onChange={(e) => onFile(e.target.files?.[0])} hidden />
          </label>
          <button type="button" className="ghost" onClick={() => download("tasker-template.csv", CSV_TEMPLATE)}>
            Download template
          </button>
          <a className="btn ghost" href={`/api/events/${eventId}/export`}>
            Export this list
          </a>
        </div>
        {fileError && <p className="error">{fileError}</p>}

        {parsed.rows.length > 0 && (
          <div className="stack">
            <ul className="plain preview" aria-label="Import preview">
              {marked.map(({ r, dup }) => (
                <li key={r.line} className={r.problems.length ? "bad" : dup ? "dup" : "ok"}>
                  <span className="mark" aria-hidden>{r.problems.length ? "⚠" : dup ? "=" : "✓"}</span>
                  <span className="pv-main">
                    <strong>{r.title || "(no title)"}</strong>
                    <span className="muted small">
                      {" "}
                      {r.type === "task" ? "Task" : "Bring"} · {WHO[r.mode]}
                      {r.quantity ? ` · ${r.quantity}` : ""}
                      {r.notes ? ` · ${r.notes}` : ""}
                    </span>
                    {r.problems.length > 0 && <span className="pv-problem">Line {r.line}: {r.problems.join("; ")}</span>}
                    {dup && <span className="muted small pv-problem">Already in the list{skipDup ? ", will be skipped" : ""}</span>}
                  </span>
                </li>
              ))}
            </ul>
            {parsed.tooMany && <p className="error">Only the first 200 rows fit in one import. Split the file.</p>}
            {dups > 0 && (
              <label className="check-line">
                <input type="checkbox" checked={skipDup} onChange={(e) => setSkipDup(e.target.checked)} /> Skip items that are already in the list ({dups})
              </label>
            )}
            <div className="row import-actions">
              <button
                type="button"
                disabled={busy || importable === 0 || parsed.tooMany}
                onClick={() =>
                  run(() => importCsvAction({ eventId, text, skipDuplicates: skipDup }), (r) => {
                    if (!r.error) {
                      setText("");
                      onOpenChange(false);
                    }
                  })
                }
              >
                Add {importable} item{importable === 1 ? "" : "s"}
              </button>
              <button type="button" className="ghost" onClick={() => setText("")}>
                Clear
              </button>
              {bad > 0 && <span className="muted small">{bad} row{bad === 1 ? "" : "s"} with problems will be skipped</span>}
            </div>
          </div>
        )}
      </div>
    </details>
  );
}
