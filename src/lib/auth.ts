import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { getDb } from "@/db";
import { SESSION_DAYS, createSession, destroySession, userForSession } from "./domain";

const COOKIE = "tasker_session";

export async function currentUser() {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  return userForSession(await getDb(), token);
}

export async function requireUser(next?: string) {
  const user = await currentUser();
  if (!user) redirect(next ? `/login?next=${encodeURIComponent(next)}` : "/login");
  // First time in: ask what friends should call them, then come back to where they were going.
  if (!user.displayName) redirect(`/welcome?next=${encodeURIComponent(next ?? "/")}`);
  return user;
}

export async function startSession(userId: string) {
  const { token, expiresAt } = await createSession(await getDb(), userId);
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
    maxAge: SESSION_DAYS * 24 * 60 * 60,
  });
}

export async function endSession() {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) await destroySession(await getDb(), token);
  jar.delete(COOKIE);
}

// Best-effort login throttle. In-memory, so per server instance only (see README).
const attempts = new Map<string, { n: number; reset: number }>();
export function throttled(key: string, max = 8, windowMs = 10 * 60 * 1000) {
  const now = Date.now();
  const a = attempts.get(key);
  if (!a || a.reset < now) {
    attempts.set(key, { n: 1, reset: now + windowMs });
    return false;
  }
  a.n += 1;
  return a.n > max;
}

/**
 * Public origin used to build invite links. Set APP_URL (e.g. https://tasker.example.com) so links
 * always use the canonical domain, whichever URL the owner happened to open. Accepts a full URL
 * and keeps only the origin, so a stray path like /login is harmless. Falls back to the request host.
 */
export async function appOrigin() {
  const configured = process.env.APP_URL?.trim();
  if (configured) {
    try {
      return new URL(configured).origin;
    } catch {
      // fall through to the request host
    }
  }
  const h = await headers();
  return `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host")}`;
}
