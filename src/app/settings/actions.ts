"use server";

import { revalidatePath } from "next/cache";
import { getDb } from "@/db";
import { requireUser } from "@/lib/auth";
import { sendTelegram, startTelegramLink, telegramEnabled, unlinkTelegram } from "@/lib/notify";
import { users } from "@/db/schema";
import { eq } from "drizzle-orm";

export async function connectTelegramAction(): Promise<{ url?: string; error?: string }> {
  const user = await requireUser("/settings");
  if (!telegramEnabled()) return { error: "Telegram is not set up on this server yet." };
  const token = await startTelegramLink(await getDb(), user.id);
  revalidatePath("/settings");
  return { url: `https://t.me/${process.env.TELEGRAM_BOT_USERNAME}?start=${token}` };
}

export async function disconnectTelegramAction() {
  const user = await requireUser("/settings");
  await unlinkTelegram(await getDb(), user.id);
  revalidatePath("/settings");
}

export async function testTelegramAction(): Promise<{ error?: string; ok?: boolean }> {
  const user = await requireUser("/settings");
  const [u] = await (await getDb()).select({ chatId: users.telegramChatId }).from(users).where(eq(users.id, user.id));
  if (!u?.chatId) return { error: "Telegram is not connected." };
  const r = await sendTelegram(u.chatId, "Test message from Tasker. Notifications work.");
  return r.ok ? { ok: true } : { error: "Telegram did not accept the message. Try disconnecting and connecting again." };
}
