"use server";

import { redirect } from "next/navigation";
import { after } from "next/server";
import { getDb } from "@/db";
import { appOrigin, endSession, requireUser, startSession, throttled } from "@/lib/auth";
import { dispatchNotifications } from "@/lib/notify";
import * as d from "@/lib/domain";

export type FormState = { error?: string } | undefined;

const str = (f: FormData, k: string) => String(f.get(k) ?? "");
const safeNext = (n: string) => (n.startsWith("/") && !n.startsWith("//") ? n : "/");

export async function signupAction(_: FormState, f: FormData): Promise<FormState> {
  try {
    const db = await getDb();
    const user = await d.signup(db, str(f, "username"), str(f, "password"));
    await startSession(user.id);
  } catch (e) {
    if (e instanceof d.DomainError) return { error: e.message };
    throw e;
  }
  redirect(safeNext(str(f, "next")));
}

export async function loginAction(_: FormState, f: FormData): Promise<FormState> {
  const username = d.normalizeLogin(str(f, "username"));
  if (throttled(`login:${username}`)) return { error: "Too many attempts. Try again in a few minutes." };
  try {
    const user = await d.checkLogin(await getDb(), username, str(f, "password"));
    await startSession(user.id);
  } catch (e) {
    if (e instanceof d.DomainError) return { error: e.message };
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
