/** The name shown to other people. Falls back to the part of the email before @ until the person picks one. */
export function nameFor(u: { displayName?: string | null; username: string }) {
  return u.displayName?.trim() || u.username.split("@")[0];
}

export const NAME_MAX = 30;

/** Cleans a typed name. Returns null when it is not usable. */
export function cleanName(raw: string) {
  const n = raw.replace(/[\u0000-\u001f\u007f<>]/g, "").replace(/\s+/g, " ").trim();
  return n.length >= 1 && n.length <= NAME_MAX ? n : null;
}
