import { getDb } from "@/db";
import { handleTelegramUpdate, sendTelegram, webhookSecretOk, type TgUpdate } from "@/lib/notify";

export const dynamic = "force-dynamic";

/** Telegram calls this for every message to the bot. Anything without the shared secret header is rejected. */
export async function POST(req: Request) {
  if (!webhookSecretOk(req.headers.get("x-telegram-bot-api-secret-token"))) return new Response(null, { status: 401 });
  let update: TgUpdate;
  try {
    update = (await req.json()) as TgUpdate;
  } catch {
    return new Response(null, { status: 400 });
  }
  try {
    await handleTelegramUpdate(await getDb(), update, sendTelegram);
  } catch (e) {
    console.error("telegram update failed", e instanceof Error ? e.message : e);
  }
  return new Response("ok"); // always 200, otherwise Telegram keeps retrying the same update
}
