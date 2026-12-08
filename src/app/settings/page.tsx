import { getDb } from "@/db";
import { requireUser } from "@/lib/auth";
import { telegramEnabled, telegramStatus } from "@/lib/notify";
import { NAME_MAX, nameFor } from "@/lib/names";
import { NameForm } from "../name-form";
import { TelegramCard } from "./telegram-card";

export const metadata = { title: "Settings · Tasker" };

export default async function Settings() {
  const user = await requireUser("/settings");
  const st = await telegramStatus(await getDb(), user.id);
  const enabled = telegramEnabled();
  const bot = process.env.TELEGRAM_BOT_USERNAME;

  return (
    <div className="stack settings">
      <h1>Settings</h1>

      <section className="card stack">
        <h2>Account</h2>
        <p className="muted">Signed in as <strong>{user.username}</strong>. Friends see you as <strong>{nameFor(user)}</strong>.</p>
        <NameForm max={NAME_MAX} initial={nameFor(user)} submitLabel="Save name" />
      </section>

      <section className="card stack" id="telegram">
        <h2>Telegram notifications</h2>
        <p className="muted">
          Get a message in Telegram when something changes in what you are bringing, so you do not have to keep the page open.
        </p>

        <TelegramCard linked={st.linked} enabled={enabled} />

        {enabled && (
          <>
            <h3>How to connect</h3>
            <ol className="steps">
              <li className={st.linked ? "done" : ""}>
                Open this page on the phone that has Telegram (or on a computer with Telegram installed).
              </li>
              <li className={st.linked ? "done" : ""}>
                Press <strong>Connect Telegram</strong>, then <strong>Open Telegram and press Start</strong>. Telegram opens a chat with{" "}
                <strong>@{bot}</strong>.
              </li>
              <li className={st.linked ? "done" : ""}>
                In that chat press <strong>Start</strong>. The bot answers “Connected”, and this page turns green by itself.
              </li>
              <li className={st.linked ? "done" : ""}>
                Press <strong>Send a test message</strong> to make sure it reaches you.
              </li>
            </ol>

            <h3>What you will be told about</h3>
            <ul className="bullets">
              <li>Someone hands you an item, or takes one away from you.</li>
              <li>Someone edits or deletes an item you are bringing.</li>
              <li>Someone marks your line done or reopens it.</li>
              <li>Owners: a friend joined with the invite link.</li>
            </ul>
            <p className="muted small">You are never notified about your own actions. Every message links straight to the event.</p>

            <h3>Turn it off</h3>
            <p className="muted small">
              Press <strong>Disconnect</strong> above, or send <code>/stop</code> to the bot in Telegram. Each person connects their own Telegram;
              it only works for you.
            </p>
          </>
        )}

        {!enabled && (
          <>
            <h3>Not set up on this server yet</h3>
            <p className="muted small">For whoever runs the site (one-time):</p>
            <ol className="steps">
              <li>In Telegram, talk to <strong>@BotFather</strong>, send <code>/newbot</code> and note the token and the bot username.</li>
              <li>
                In the hosting settings add <code>TELEGRAM_BOT_TOKEN</code>, <code>TELEGRAM_BOT_USERNAME</code> (without @) and{" "}
                <code>TELEGRAM_WEBHOOK_SECRET</code> (any long random string), then redeploy.
              </li>
              <li>
                Open <code>/api/telegram/setup?key=&lt;the secret&gt;</code> once in a browser. It should answer “Webhook set to …”.
              </li>
              <li>Come back to this page: the Connect button appears.</li>
            </ol>
          </>
        )}
      </section>
    </div>
  );
}
