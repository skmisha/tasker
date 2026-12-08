import Link from "next/link";
import { telegramEnabled } from "@/lib/notify";
import { ForgotForm } from "./form";

export const metadata = { title: "Forgot password · Tasker" };

export default function Forgot() {
  return (
    <div className="narrow stack">
      <h1>Forgot password</h1>
      <p className="muted">
        Enter your email. If you connected Telegram in Settings, we send a one-time reset link to the Tasker bot there.
        Without Telegram there is no way to prove it is you, so ask whoever runs the site to reset it.
      </p>
      {telegramEnabled() ? <ForgotForm /> : <p className="card">Resetting by Telegram is not set up on this site yet. Ask whoever runs it.</p>}
      <p className="muted"><Link href="/login">Back to log in</Link></p>
    </div>
  );
}
