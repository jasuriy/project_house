"use client";

import { type KeyboardEvent, type ReactNode, useEffect, useId, useRef } from "react";

const buttonBase =
  "inline-flex h-[40px] items-center rounded-[8px] px-[16px] text-cap font-semibold outline-none transition-colors disabled:opacity-60 " +
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-primary max-sm:h-[44px]";

/**
 * The "are you sure" dialog of the admin page (design: docs/design/admin/admin.html). A modal
 * alertdialog: focus starts on Cancel (the safe button), Tab stays inside, Escape, Cancel and a click
 * on the dimmed page close it, and focus goes back to `opener`, the button that opened it. While
 * the request runs (`busy`) both buttons are off, nothing closes it, and focus rests on the dialog
 * itself so a keyboard never leaves it.
 */
export function ConfirmDialog({
  title,
  text,
  confirmLabel,
  busy,
  error,
  opener,
  onConfirm,
  onCancel,
  children,
}: {
  title: string;
  text: string;
  confirmLabel: string;
  busy: boolean;
  error: string | null;
  opener: HTMLElement | null;
  onConfirm: () => void;
  onCancel: () => void;
  children?: ReactNode; // what goes, as a list under the text
}) {
  const id = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);

  // Focus: Cancel when the dialog opens or a failed delete is over; the dialog itself while it runs.
  useEffect(() => {
    (busy ? dialogRef.current : cancelRef.current)?.focus();
  }, [busy]);

  // Back to the Delete button on close. After a successful delete that button's row is gone: skip.
  useEffect(
    () => () => {
      if (opener?.isConnected) opener.focus();
    },
    [opener],
  );

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.stopPropagation();
      if (!busy) onCancel();
      return;
    }
    if (event.key !== "Tab") return;
    const dialog = dialogRef.current!;
    const items = [...dialog.querySelectorAll<HTMLElement>("button:not([disabled])")];
    if (items.length === 0) {
      event.preventDefault();
      return;
    }
    const active = document.activeElement;
    if (event.shiftKey && (active === items[0] || active === dialog)) {
      event.preventDefault();
      items[items.length - 1].focus();
    } else if (!event.shiftKey && active === items[items.length - 1]) {
      event.preventDefault();
      items[0].focus();
    }
  };

  return (
    <div
      // mousedown, not click: a drag that starts inside the dialog and ends outside must not close it.
      onMouseDown={(event) => {
        if (event.target !== event.currentTarget) return;
        event.preventDefault(); // keep the focus inside the dialog
        if (!busy) onCancel();
      }}
      className="fixed inset-0 z-40 flex items-center justify-center bg-ink/[0.36] p-[16px]"
    >
      <div
        ref={dialogRef}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-text`}
        tabIndex={-1}
        onKeyDown={onKeyDown}
        className="w-[min(480px,100%)] rounded-[16px] bg-card p-pi shadow-[0_12px_32px_-12px_rgba(23,22,47,0.28)] outline-none max-sm:max-h-full max-sm:overflow-y-auto"
      >
        <h2 id={`${id}-title`} className="text-h font-semibold [overflow-wrap:anywhere]">
          {title}
        </h2>
        <p id={`${id}-text`} className="mt-[8px] text-body text-ink-2">
          {text}
        </p>
        {children}
        {error && (
          <p role="alert" className="mt-[16px] text-body text-danger">
            {error}
          </p>
        )}
        <div className="mt-[24px] flex justify-end gap-[12px]">
          <button
            ref={cancelRef}
            type="button"
            disabled={busy}
            onClick={onCancel}
            className={`${buttonBase} border border-line bg-card text-ink hover:bg-page`}
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className={`${buttonBase} bg-danger text-white hover:bg-[#991b1b]`}
          >
            {busy ? "Deleting..." : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
