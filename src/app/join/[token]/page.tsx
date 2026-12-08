import Link from "next/link";
import { getDb } from "@/db";
import { currentUser } from "@/lib/auth";
import { eventForInvite } from "@/lib/domain";
import { joinAction } from "../../actions";

// Rendering this page never joins anyone: only the POST below does. That keeps
// link-preview bots (WhatsApp, Telegram) from consuming a member slot.
export default async function Join({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const { token } = await params;
  const { error } = await searchParams;
  const event = await eventForInvite(await getDb(), token);
  const user = await currentUser();
  const here = `/join/${token}`;

  if (!event || event.inviteExpiresAt < new Date()) {
    return <p className="card">This invite link is not valid anymore. Ask the organiser for a new one.</p>;
  }
  return (
    <div className="card stack">
      <h1>Join “{event.name}”</h1>
      {error && <p className="error" role="alert">{error}</p>}
      {user ? (
        <form action={joinAction}>
          <input type="hidden" name="token" value={token} />
          <button>Join event</button>
        </form>
      ) : (
        <>
          <Link href={`/signup?next=${encodeURIComponent(here)}`}>Create an account to join</Link>
          <Link href={`/login?next=${encodeURIComponent(here)}`}>I already have an account</Link>
        </>
      )}
    </div>
  );
}
