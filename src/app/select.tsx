"use client";

import * as RS from "@radix-ui/react-select";
import { useRef, useState } from "react";

export type Option = { value: string; label: string };

/**
 * Styled dropdown (Radix Select). Submits through a hidden input so it works in plain server-action forms.
 * autoSubmit: choosing an option submits the surrounding form right away.
 */
export function Select({
  name,
  options,
  defaultValue,
  placeholder = "Select…",
  ariaLabel,
  autoSubmit = false,
  onChange,
  compact = false,
}: {
  name: string;
  options: Option[];
  defaultValue?: string;
  placeholder?: string;
  ariaLabel: string;
  autoSubmit?: boolean;
  onChange?: (value: string) => void;
  compact?: boolean;
}) {
  const [value, setValue] = useState(defaultValue ?? "");
  const hidden = useRef<HTMLInputElement>(null);

  return (
    <>
      <input type="hidden" name={name} value={value} ref={hidden} readOnly />
      <RS.Root
        value={value}
        onValueChange={(v) => {
          setValue(v);
          onChange?.(v);
          if (autoSubmit && hidden.current) {
            hidden.current.value = v; // make sure the form sees it before submitting
            hidden.current.form?.requestSubmit();
          }
        }}
      >
        <RS.Trigger className={`sel-trigger${compact ? " compact" : ""}`} aria-label={ariaLabel}>
          <RS.Value placeholder={placeholder} />
          <RS.Icon className="sel-chevron" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M6 9l6 6 6-6" />
            </svg>
          </RS.Icon>
        </RS.Trigger>
        <RS.Portal>
          <RS.Content className="sel-content" position="popper" sideOffset={6} collisionPadding={12}>
            <RS.Viewport className="sel-viewport">
              {options.map((o) => (
                <RS.Item key={o.value} value={o.value} className="sel-item">
                  <RS.ItemText>{o.label}</RS.ItemText>
                  <RS.ItemIndicator className="sel-check" aria-hidden="true">
                    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M5 12.5l4.5 4.5L19 7.5" />
                    </svg>
                  </RS.ItemIndicator>
                </RS.Item>
              ))}
            </RS.Viewport>
          </RS.Content>
        </RS.Portal>
      </RS.Root>
    </>
  );
}
