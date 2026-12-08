"use client";

import { useActionState } from "react";
import { forgotAction, type FormState } from "../actions";

export function ForgotForm() {
  const [state, action, pending] = useActionState<FormState, FormData>(forgotAction, undefined);
  if (state?.ok) {
    return (
      <p className="card" role="status">
        Done. If that email has Telegram connected, a reset link is on its way there now. It works for 30 minutes.
      </p>
    );
  }
  return (
    <form action={action} className="card stack">
      <label>
        Email
        <input name="username" type="email" autoComplete="email" autoCapitalize="none" spellCheck={false} required />
      </label>
      {state?.error && <p className="error" role="alert">{state.error}</p>}
      <button disabled={pending}>Send reset link</button>
    </form>
  );
}
