"use client";

import { useState } from "react";
import { Select } from "./select";

/** Kind / who / amount. The amount only appears (and is required) when the item is split between people. */
export function AddItemFields() {
  const [mode, setMode] = useState("single");
  return (
    <div className="row">
      <div className="field">
        <span>Kind</span>
        <Select
          name="type"
          ariaLabel="Kind"
          defaultValue="buy"
          options={[
            { value: "buy", label: "Buy / bring" },
            { value: "task", label: "Task" },
          ]}
        />
      </div>
      <div className="field">
        <span>Who</span>
        <Select
          name="mode"
          ariaLabel="Who does it"
          defaultValue="single"
          onChange={setMode}
          options={[
            { value: "single", label: "One person" },
            { value: "per_person", label: "Everyone brings their own" },
            { value: "quantity", label: "Split an amount" },
          ]}
        />
      </div>
      {mode === "quantity" && (
        <label>
          Amount
          <input name="quantity" type="number" min={1} required placeholder="e.g. 12" inputMode="numeric" />
        </label>
      )}
    </div>
  );
}
