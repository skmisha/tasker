"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { getDb } from "@/db";
import { appOrigin, currentUser, endSession, requireUser, startSession, throttled } from "@/lib/auth";
import { dispatchNotifications, sendTelegram } from "@/lib/notify";
import * as d from "@/lib/domain";

export type FormState = { error?: string; ok?: boolean; username?: string } | undefined;

const str = (f: FormData, k: string) => String(f.get(k) ?? "");
const safeNext = (n: string) => (n.startsWith("/") && !n.startsWith("//") ? n : "/");

export async function signupAction(_: FormState, f: FormData): Promise<FormState> {
  try {
    const db = await getDb();
    const user = await d.signup(db, str(f, "username"), str(f, "password"));
    await startSession(user.id);
  } catch (e) {
    if (e instanceof d.DomainError) return { error: e.message, username: str(f, "username") };
    throw e;
  }
  redirect(safeNext(str(f, "next")));
}

export async function loginAction(_: FormState, f: FormData): Promise<FormState> {
  const username = d.normalizeLogin(str(f, "username"));
  if (throttled(`login:${username}`)) return { error: "Too many attempts. Try again in a few minutes.", username };
  try {
    const user = await d.checkLogin(await getDb(), username, str(f, "password"));
    await startSession(user.id);
  } catch (e) {
    if (e instanceof d.DomainError) return { error: e.message, username }; // React clears the form after an action: keep the email
    throw e;
  }
  redirect(safeNext(str(f, "next")));
}

export async function logoutAction() {
  await endSession();
  redirect("/login");
}

export async function createEventAction(_: FormState, f: FormData): Promise<FormState> {
  const user = await requireUser();
  let id: string;
  try {
    const date = str(f, "date");
    const event = await d.createEvent(await getDb(), user.id, {
      name: str(f, "name"),
      date: date ? new Date(date) : null,
      location: str(f, "location"),
    });
    id = event.id;
  } catch (e) {
    if (e instanceof d.DomainError) return { error: e.message };
    throw e;
  }
  redirect(`/events/${id}`);
}

export async function joinAction(f: FormData) {
  const token = str(f, "token");
  const user = await requireUser(`/join/${token}`);
  let eventId: string;
  try {
    eventId = (await d.joinWithInvite(await getDb(), user.id, token)).event.id;
  } catch (e) {
    if (e instanceof d.DomainError) redirect(`/join/${token}?error=${encodeURIComponent(e.message)}`);
    throw e;
  }
  const origin = await appOrigin();
  after(async () => {
    try {
      await dispatchNotifications(await getDb(), eventId, origin);
    } catch (e) {
      console.error("notify failed", e instanceof Error ? e.message : e);
    }
  });
  redirect(`/events/${eventId}`);
}

export async function regenerateInviteAction(f: FormData) {
  const user = await requireUser();
  const eventId = str(f, "eventId");
  await d.regenerateInvite(await getDb(), user.id, eventId);
  redirect(`/events/${eventId}`);
}

/** First-login name prompt and the rename form in Settings (no `next` = stay on the page). */
export async function saveNameAction(_: FormState, f: FormData): Promise<FormState> {
  const user = await currentUser();
  if (!user) redirect("/login");
  try {
    await d.setDisplayName(await getDb(), user.id, str(f, "name"));
  } catch (e) {
    if (e instanceof d.DomainError) return { error: e.message };
    throw e;
  }
  revalidatePath("/", "layout"); // the header shows the name, so it must not come from cache
  const next = str(f, "next");
  if (next) redirect(safeNext(next));
  return { ok: true };
}

/** Same answer whether or not the account exists or has Telegram, so the form reveals nothing. */
export async function forgotAction(_: FormState, f: FormData): Promise<FormState> {
  const email = d.normalizeLogin(str(f, "username"));
  if (!email) return { error: "Enter your email" };
  if (throttled(`forgot:${email}`, 3)) return { error: "Too many requests. Try again in a few minutes." };
  try {
    const r = await d.startPasswordReset(await getDb(), email);
    if (r) {
      const origin = await appOrigin();
      await sendTelegram(r.chatId, `Tasker: reset your password\n${origin}/reset/${r.token}\nThe link works once, for 30 minutes. If this was not you, ignore it.`);
    }
  } catch (e) {
    console.error("password reset failed", e instanceof Error ? e.message : e);
  }
  return { ok: true };
}

export async function resetAction(_: FormState, f: FormData): Promise<FormState> {
  const password = str(f, "password");
  if (password !== str(f, "confirm")) return { error: "The two passwords are different" };
  let userId: string;
  try {
    userId = (await d.completePasswordReset(await getDb(), str(f, "token"), password)).id;
  } catch (e) {
    if (e instanceof d.DomainError) return { error: e.message };
    throw e;
  }
  await startSession(userId); // they just proved they own the account
  redirect("/");
}
