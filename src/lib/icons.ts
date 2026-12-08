/** Member icons. Inside one event every member has a different one. Plain emoji: no assets, crisp on every screen. */
export const ICONS = ["🦊", "🐻", "🦉", "🐺", "🦌", "🐸", "🦔", "🐇", "🦝", "🐧", "🐙", "🦋", "🐢", "🦁", "🐯", "🐼", "🐨", "🦄", "🐝", "🦅", "🐳", "🦈", "🦖", "🐞"] as const;

export const isIcon = (v: unknown): v is string => typeof v === "string" && (ICONS as readonly string[]).includes(v);

/** Soft background colour, stable per icon. */
export const iconBg = (icon: string | null | undefined) => {
  const i = Math.max(0, (ICONS as readonly string[]).indexOf(icon ?? ""));
  return `hsl(${(i * 47) % 360} 70% 90%)`;
};

/** Picks a random icon nobody in the event has yet. */
export function pickFreeIcon(taken: Iterable<string | null>) {
  const used = new Set(taken);
  const free = ICONS.filter((i) => !used.has(i));
  const pool = free.length ? free : ICONS; // more than 24 members: repeats are unavoidable
  return pool[Math.floor(Math.random() * pool.length)];
}
