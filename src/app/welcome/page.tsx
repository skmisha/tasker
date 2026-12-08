import { redirect } from "next/navigation";
import { currentUser } from "@/lib/auth";
import { NAME_MAX } from "@/lib/names";
import { NameForm } from "../name-form";

export const metadata = { title: "Welcome · Tasker" };

export default async function Welcome({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const user = await currentUser(); // not requireUser: this is the page requireUser sends people to
  if (!user) redirect("/login");
  const { next = "/" } = await searchParams;
  const safe = next.startsWith("/") && !next.startsWith("//") ? next : "/";
  if (user.displayName) redirect(safe);
  return (
    <div className="card stack welcome">
      <h1>What should we call you?</h1>
      <p className="muted">Your friends will see this name next to the things you take, not your email.</p>
      <NameForm next={safe} max={NAME_MAX} initial="" autoFocus submitLabel="Continue" />
    </div>
  );
}
