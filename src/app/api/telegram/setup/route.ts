import { appOrigin } from "@/lib/auth";
import { webhookSecretOk } from "@/lib/notify";

export const dynamic = "force-dynamic";

/**
 * One-time setup: open /api/telegram/setup?key=<TELEGRAM_WEBHOOK_SECRET> in a browser after deploying.
 * Tells Telegram where to send messages. Safe to repeat.
 */
export async function GET(req: Request) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token || !process.env.TELEGRAM_BOT_USERNAME) return new Response("TELEGRAM_BOT_TOKEN and TELEGRAM_BOT_USERNAME are not set", { status: 400 });
  if (!webhookSecretOk(new URL(req.url).searchParams.get("key"))) return new Response("Wrong key", { status: 401 });
  const url = `${await appOrigin()}/api/telegram/webhook`;
  const res = await fetch(`https://api.telegram.org/bot${token}/setWebhook`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ url, secret_token: process.env.TELEGRAM_WEBHOOK_SECRET, allowed_updates: ["message"], drop_pending_updates: true }),
  });
  const body = (await res.json().catch(() => ({}))) as { ok?: boolean; description?: string };
  return new Response(body.ok ? `Webhook set to ${url}` : `Telegram said: ${body.description ?? res.status}`, { status: body.ok ? 200 : 502 });
}
