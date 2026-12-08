import { getDb } from "@/db";
import { requireUser } from "@/lib/auth";
import { telegramEnabled, telegramStatus } from "@/lib/notify";
import { TelegramCard } from "./telegram-card";

export default async function Settings() {
  const user = await requireUser("/settings");
  const st = await telegramStatus(await getDb(), user.id);
  return (
    <div className="stack">
      <h1>Notifications</h1>
      <section className="card stack">
        <h2>Telegram</h2>
        <TelegramCard linked={st.linked} enabled={telegramEnabled()} />
      </section>
    </div>
  );
}
