import Link from "next/link";
import { AuthForm } from "../forms";

export default async function Signup({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next = "/" } = await searchParams;
  return (
    <div className="narrow">
      <h1>Create account</h1>
      <AuthForm mode="signup" next={next} />
      <p className="muted">Have an account? <Link href={`/login?next=${encodeURIComponent(next)}`}>Log in</Link></p>
    </div>
  );
}
