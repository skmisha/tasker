import Link from "next/link";
import { AuthForm } from "../forms";

export default async function Login({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next = "/" } = await searchParams;
  return (
    <div className="narrow">
      <h1>Log in</h1>
      <AuthForm mode="login" next={next} />
      <p className="muted"><Link href="/forgot">Forgot password?</Link></p>
      <p className="muted">New here? <Link href={`/signup?next=${encodeURIComponent(next)}`}>Create an account</Link></p>
    </div>
  );
}
