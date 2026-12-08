import Link from "next/link";
import { getDb } from "@/db";
import { resetTokenValid } from "@/lib/domain";
import { ResetForm } from "./form";

export const metadata = { title: "New password · Tasker" };

// Rendering never changes anything: only submitting the form does (link-preview bots open links too).
export default async function Reset({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const valid = await resetTokenValid(await getDb(), token);
  return (
    <div className="narrow stack">
      <h1>New password</h1>
      {valid ? (
        <ResetForm token={token} />
      ) : (
        <p className="card">
          This reset link has expired or was already used. <Link href="/forgot">Get a new one</Link>.
        </p>
      )}
    </div>
  );
}
