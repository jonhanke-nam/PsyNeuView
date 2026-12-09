/**
 * Custom prompt modal — replaces browser prompt() which doesn't work
 * in WKWebView (MacApp). Renders as an overlay with a text input.
 *
 * Closes the shared ways (#1289): the × in its header, Escape, a click
 * outside, and its own Cancel.
 */

import { useState, useEffect, useRef } from "react";

import { DialogHeader } from "./dialog/DialogHeader";
import { useDismiss } from "./dialog/useDismiss";
import { Button } from "./Button";
import { DIALOG_SCRIM_BOTTOM } from "@/constants/zLayers";

interface Props {
  /** The dialog's title: what the value is for. */
  title: string;
  message: string;
  defaultValue?: string;
  placeholder?: string;
  /** Why the value can't be used, checked as you type (#704); OK waits until it can. */
  validate?: (value: string) => string | null;
  /** A choice under the value, as radio buttons (#704: what a new model starts from). */
  choice?: PromptChoice;
  onSubmit: (value: string, choice?: string) => void;
  onCancel: () => void;
}

export interface PromptChoice {
  legend: string;
  options: { value: string; label: string }[];
  initial: string;
}

export function PromptModal({ title, message, defaultValue = "", placeholder, validate, choice, onSubmit, onCancel }: Props) {
  const [value, setValue] = useState(defaultValue);
  const [picked, setPicked] = useState(choice?.initial);
  const problem = validate ? validate(value.trim()) : null;
  const canSubmit = !!value.trim() && !problem;
  const submit = () => {
    if (canSubmit) onSubmit(value.trim(), picked);
  };
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  useDismiss(true, onCancel);

  return (
    <div
      style={{
        position: "fixed",
        inset: 0, bottom: DIALOG_SCRIM_BOTTOM,
        background: "var(--pnv-scrim)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 10000,
      }}
      onClick={onCancel}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="prompt-modal-title"
        data-testid="prompt-modal"
        onClick={(e) => e.stopPropagation()}
        style={{
          background: "var(--pnv-surface)",
          borderRadius: 12,
          maxWidth: 500,
          width: "90%",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
          boxShadow: "var(--pnv-shadow-dialog)",
        }}
      >
        <DialogHeader title={title} titleId="prompt-modal-title" onClose={onCancel} />
        <div style={{ padding: "16px 28px 24px" }}>
          <div style={{ fontSize: "var(--pnv-fs-14)", color: "var(--pnv-text-body)", marginBottom: 12 }}>
            {message}
          </div>
          <input
            ref={inputRef}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") submit();
            }}
            placeholder={placeholder}
            aria-invalid={problem ? true : undefined}
            aria-describedby={problem ? "prompt-modal-problem" : undefined}
            data-testid="prompt-modal-input"
            style={{
              width: "100%",
              padding: "8px 12px",
              fontSize: "var(--pnv-fs-14)",
              border: "1px solid var(--pnv-border)",
              borderRadius: 6,
              marginBottom: problem ? 6 : 16,
              boxSizing: "border-box",
              fontFamily: "var(--pnv-font-mono)",
            }}
          />
          {problem && (
            <div
              id="prompt-modal-problem"
              data-testid="prompt-modal-problem"
              role="alert"
              style={{ fontSize: "var(--pnv-fs-12)", color: "var(--pnv-danger)", marginBottom: 12 }}
            >
              {problem}
            </div>
          )}
          {choice && (
            <fieldset
              data-testid="prompt-modal-choice"
              style={{ border: "none", padding: 0, margin: "0 0 16px", fontSize: "var(--pnv-fs-13)", color: "var(--pnv-text-body)" }}
            >
              <legend style={{ padding: 0, marginBottom: 6 }}>{choice.legend}</legend>
              {choice.options.map((o) => (
                <label key={o.value} style={{ display: "flex", alignItems: "center", gap: 6, padding: "2px 0", cursor: "pointer" }}>
                  <input
                    type="radio"
                    name="prompt-modal-choice"
                    value={o.value}
                    checked={picked === o.value}
                    onChange={() => setPicked(o.value)}
                  />
                  {o.label}
                </label>
              ))}
            </fieldset>
          )}
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
            <Button
              onClick={onCancel}
              kind="secondary"
            >
              Cancel
            </Button>
            <Button
              onClick={submit}
              disabled={!canSubmit}
              kind="primary"
            >
              OK
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
