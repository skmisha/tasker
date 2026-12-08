"use client";

import { useActionState } from "react";
import { createEventAction, loginAction, signupAction, type FormState } from "./actions";

function Err({ state }: { state: FormState }) {
  return state?.error ? <p className="error" role="alert">{state.error}</p> : null;
}

export function AuthForm({ mode, next }: { mode: "login" | "signup"; next: string }) {
  const [state, action, pending] = useActionState(mode === "login" ? loginAction : signupAction, undefined);
  return (
    <form action={action} className="card stack">
      <input type="hidden" name="next" value={next} />
      <label>
        Username
        <input name="username" autoComplete="username" autoCapitalize="none" spellCheck={false} required />
        {mode === "signup" && <span className="muted">3-32 characters: letters, digits, _ . - (not an email address)</span>}
      </label>
      <label>
        Password
        <input
          name="password"
          type="password"
          autoComplete={mode === "login" ? "current-password" : "new-password"}
          minLength={mode === "signup" ? 8 : undefined}
          required
        />
      </label>
      <Err state={state} />
      <button disabled={pending}>{mode === "login" ? "Log in" : "Create account"}</button>
    </form>
  );
}

export function NewEventForm() {
  const [state, action, pending] = useActionState(createEventAction, undefined);
  return (
    <form action={action} className="card stack">
      <h2>New event</h2>
      <label>Name<input name="name" placeholder="Camping, June" required /></label>
      <label>Date<input name="date" type="date" /></label>
      <label>Location<input name="location" /></label>
      <Err state={state} />
      <button disabled={pending}>Create</button>
    </form>
  );
}
