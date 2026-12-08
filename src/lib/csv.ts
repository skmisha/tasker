// CSV import for item lists. Pure and isomorphic: the browser uses it for the preview,
// the server runs the very same code again before inserting anything.

export type ItemType = "task" | "buy";
export type ItemMode = "single" | "per_person" | "quantity";

export type ParsedRow = {
  line: number; // 1-based line in the file, for messages
  title: string;
  type: ItemType;
  mode: ItemMode;
  quantity: number | null;
  notes: string;
  problems: string[]; // non-empty = the row cannot be imported
};

export type ParseResult = {
  rows: ParsedRow[];
  header: boolean;
  delimiter: string;
  tooMany: boolean;
};

export const MAX_ROWS = 200;
export const MAX_CHARS = 200_000;

/** Splits CSV text into cells. Handles quotes ("" escapes), BOM, CRLF, and auto-detects , ; or tab. */
export function splitCsv(input: string): { cells: string[][]; lines: number[]; delimiter: string } {
  const text = input.replace(/^﻿/, "");
  // Delimiter: whichever of , ; tab appears most on the first non-empty line, outside quotes.
  const count: Record<string, number> = { ",": 0, ";": 0, "\t": 0 };
  {
    let inQ = false;
    let seen = false;
    for (const ch of text) {
      if (ch === '"') inQ = !inQ;
      else if (!inQ && (ch === "\n" || ch === "\r")) {
        if (seen) break;
      } else if (!inQ) {
        if (ch.trim() !== "" || ch === "\t") seen = true;
        if (ch in count) count[ch]++;
      }
    }
  }
  const delimiter = (Object.entries(count).sort((a, b) => b[1] - a[1])[0][1] > 0 ? Object.entries(count).sort((a, b) => b[1] - a[1])[0][0] : ",");

  const cells: string[][] = [];
  const lines: number[] = [];
  let row: string[] = [];
  let field = "";
  let inQ = false;
  let line = 1;
  let rowLine = 1;
  const endField = () => {
    row.push(field);
    field = "";
  };
  const endRow = () => {
    endField();
    if (row.some((c) => c.trim() !== "")) {
      cells.push(row);
      lines.push(rowLine);
    }
    row = [];
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQ) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else inQ = false;
      } else {
        if (ch === "\n") line++;
        field += ch;
      }
    } else if (ch === '"' && field === "") {
      inQ = true;
    } else if (ch === delimiter) {
      endField();
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      endRow();
      line++;
      rowLine = line;
    } else field += ch;
  }
  endRow();
  return { cells, lines, delimiter };
}

const norm = (v: string) => v.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

const HEADERS: Record<string, string[]> = {
  title: ["title", "name", "item", "items", "task", "what", "название", "имя", "пункт", "задача", "что", "наименование", "вещь"],
  kind: ["kind", "type", "category", "тип", "вид", "категория"],
  who: ["who", "mode", "for", "assigned", "whom", "кто", "режим", "для кого", "для"],
  amount: ["amount", "qty", "quantity", "count", "number", "количество", "кол во", "колво", "сколько", "число"],
  note: ["note", "notes", "comment", "comments", "description", "заметка", "заметки", "примечание", "комментарий", "описание"],
};
const headerKey = (cell: string): string | null => {
  const n = norm(cell);
  for (const [k, words] of Object.entries(HEADERS)) if (words.includes(n)) return k;
  return null;
};

const KIND: Record<string, ItemType> = {
  bring: "buy", buy: "buy", принести: "buy", взять: "buy", купить: "buy", покупка: "buy", вещь: "buy", thing: "buy", "принести купить": "buy",
  task: "task", todo: "task", "to do": "task", do: "task", задача: "task", сделать: "task", дело: "task",
};
const WHO: Record<string, ItemMode> = {
  one: "single", single: "single", "one person": "single", "1": "single", someone: "single", anyone: "single", "only one": "single", один: "single", "один человек": "single", "кто то": "single", кто: "single",
  everyone: "per_person", everybody: "per_person", each: "per_person", all: "per_person", "per person": "per_person", per_person: "per_person", "everyone brings their own": "per_person", own: "per_person",
  каждый: "per_person", все: "per_person", всем: "per_person", "у каждого": "per_person", каждому: "per_person",
  split: "quantity", share: "quantity", quantity: "quantity", amount: "quantity", total: "quantity", "split an amount": "quantity", разделить: "quantity", делить: "quantity", поровну: "quantity", количество: "quantity",
};

export function parseItemsCsv(text: string): ParseResult {
  const empty: ParseResult = { rows: [], header: false, delimiter: ",", tooMany: false };
  if (!text.trim()) return empty;
  const { cells, lines, delimiter } = splitCsv(text);
  if (!cells.length) return { ...empty, delimiter };

  // Header row? Needs a recognisable "title" column.
  const first = cells[0].map(headerKey);
  const hasHeader = first.includes("title");
  const cols: Record<string, number> = {};
  if (hasHeader) first.forEach((k, i) => k && cols[k] === undefined && (cols[k] = i));
  else ["title", "kind", "who", "amount", "note"].forEach((k, i) => (cols[k] = i)); // positional

  const body = hasHeader ? cells.slice(1) : cells;
  const bodyLines = hasHeader ? lines.slice(1) : lines;
  const tooMany = body.length > MAX_ROWS;

  const rows: ParsedRow[] = body.slice(0, MAX_ROWS).map((r, i) => {
    const get = (k: string) => (cols[k] === undefined ? "" : (r[cols[k]] ?? "").trim());
    const problems: string[] = [];
    const title = get("title").replace(/\s+/g, " ");
    if (!title) problems.push("Missing title");
    if (title.length > 120) problems.push("Title is longer than 120 characters");

    const kindRaw = get("kind");
    let type: ItemType = "buy";
    if (kindRaw) {
      const k = KIND[norm(kindRaw)];
      if (k) type = k;
      else problems.push(`Unknown kind “${kindRaw}” (use bring or task)`);
    }

    const amountRaw = get("amount");
    let quantity: number | null = null;
    if (amountRaw) {
      const m = /^\s*(\d{1,6})\b/.exec(amountRaw);
      if (m && Number(m[1]) >= 1) quantity = Number(m[1]);
      else problems.push(`Amount “${amountRaw}” is not a positive number`);
    }

    const whoRaw = get("who");
    let mode: ItemMode = quantity ? "quantity" : "single";
    if (whoRaw) {
      const w = WHO[norm(whoRaw)];
      if (w) mode = w;
      else problems.push(`Unknown “who” value “${whoRaw}” (use one, everyone or split)`);
    }
    if (mode === "quantity" && !quantity && !problems.some((p) => p.startsWith("Amount"))) problems.push("Split items need an amount");
    if (mode !== "quantity") quantity = null;

    return { line: bodyLines[i], title, type, mode, quantity, notes: get("note").replace(/\s+/g, " ").slice(0, 200), problems };
  });

  return { rows, header: hasHeader, delimiter, tooMany };
}

/** CSV cell for export. Quotes when needed and defuses spreadsheet formulas (=, +, -, @ at the start). */
export function csvCell(v: string | number | null | undefined) {
  let s = v === null || v === undefined ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export const CSV_TEMPLATE = `title,kind,who,amount,note
Tent,bring,everyone,,
Sleeping bag,bring,everyone,,
Book the campsite,task,one,,Before Friday
Gas stove,bring,one,,
Drinking water (litres),bring,split,12,
`;
