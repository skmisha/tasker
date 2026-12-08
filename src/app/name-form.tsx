"use client";

import { useActionState } from "react";
import { saveNameAction, type FormState } from "./actions";

export function NameForm({ next, max, initial, submitLabel, autoFocus }: { next?: string; max: number; initial: string; submitLabel: string; autoFocus?: boolean }) {
  const [state, action, pending] = useActionState<FormState, FormData>(saveNameAction, undefined);
  return (
    <form action={action} className="stack">
      {next && <input type="hidden" name="next" value={next} />}
      <label>
        Your name
        <input name="name" defaultValue={initial} maxLength={max} required autoFocus={autoFocus} autoComplete="given-name" placeholder="Misha" />
      </label>
      {state?.error && <p className="error" role="alert">{state.error}</p>}
      {state?.ok && <p role="status" className="muted">Saved.</p>}
      <button disabled={pending}>{submitLabel}</button>
    </form>
  );
}
