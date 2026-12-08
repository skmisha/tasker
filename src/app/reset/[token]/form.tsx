"use client";

import { useActionState } from "react";
import { resetAction, type FormState } from "../../actions";

export function ResetForm({ token }: { token: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(resetAction, undefined);
  return (
    <form action={action} className="card stack">
      <input type="hidden" name="token" value={token} />
      <label>
        New password
        <input name="password" type="password" autoComplete="new-password" minLength={8} required />
      </label>
      <label>
        Repeat it
        <input name="confirm" type="password" autoComplete="new-password" minLength={8} required />
      </label>
      {state?.error && <p className="error" role="alert">{state.error}</p>}
      <button disabled={pending}>Save and log in</button>
    </form>
  );
}
