"use client";

import { ChevronDown, X } from "lucide-react";
import { box, Waiting } from "./form";
import { Popover } from "./popover";
import { TagPicker, type TagOption } from "./tag-picker";

/**
 * Several choices in one field box: the chosen ones as chips (each removable), a chevron, and a
 * chooser that opens under the box (a bottom sheet on a phone) to search and add more.
 */
export function ChipsField({
  id,
  label,
  values,
  options,
  onChange,
  placeholder,
  allowCustom,
  maxLength,
  maxItems,
  invalid,
  busy,
}: {
  id: string;
  label: string;
  values: string[];
  options: TagOption[];
  onChange: (values: string[]) => void;
  placeholder: string;
  allowCustom?: boolean;
  maxLength?: number;
  maxItems?: number;
  invalid?: boolean;
  /** Locked while the AI writes it. */
  busy?: boolean;
}) {
  const byValue = new Map(options.map((o) => [o.value, o]));
  const count = maxItems ? `${values.length} of ${maxItems} chosen` : `${values.length} chosen`;
  const describedBy = [invalid ? `${id}-error` : "", values.length ? `${id}-count` : ""].filter(Boolean).join(" ") || undefined;
  return (
    <Popover
      label={label}
      width={360}
      fill
      trigger={({ open, toggle, panelId }) => (
        // The box is a container, not a button: a chip's remove control cannot sit inside a button. The
        // trigger covers the whole box behind the chips (so a click on empty space opens the chooser);
        // the chip list sits above it and only the remove controls take clicks. One chip row is exactly
        // 44px with the borders, the empty box's height; more chips add whole rows.
        <div
          className={`${box} ${invalid ? "border-danger" : open ? "border-primary" : "border-field-line"} relative flex min-h-[44px] flex-wrap items-center gap-[8px] py-[calc((42px-var(--chip))/2)] pl-[14px] pr-[40px] has-[[data-trigger]:focus-visible]:border-primary has-[[data-trigger]:focus-visible]:shadow-halo`}
        >
          {values.length > 0 && !busy && ( // the waiting look replaces the chips: they sit above it otherwise
            <ul aria-label={label} className="pointer-events-none relative z-10 flex flex-wrap gap-[8px]">
              {values.map((value) => {
                const option = byValue.get(value);
                return (
                  <li key={value} className="inline-flex h-chip items-center gap-[6px] rounded-full bg-chip pl-[10px] pr-[4px] text-cap text-ink">
                    {option?.icon}
                    {option?.label ?? value}
                    <button
                      type="button"
                      aria-label={`Remove ${option?.label ?? value}`}
                      disabled={busy}
                      onClick={() => {
                        onChange(values.filter((v) => v !== value));
                        // The removed chip's button is gone with it; keep the keyboard in the field.
                        document.getElementById(id)?.focus();
                      }}
                      className="tap pointer-events-auto relative inline-flex h-[20px] w-[20px] items-center justify-center rounded-full text-muted outline-none hover:bg-track hover:text-ink focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-primary"
                    >
                      <X size={12} strokeWidth={2.2} aria-hidden="true" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <button
            type="button"
            id={id}
            data-trigger
            aria-haspopup="dialog"
            aria-expanded={open}
            aria-controls={panelId}
            aria-describedby={describedBy}
            aria-busy={busy || undefined}
            disabled={busy}
            onClick={toggle}
            className="absolute inset-0 cursor-pointer rounded-[10px] pl-[14px] pr-[40px] text-left outline-none"
          >
            {values.length === 0 && <span className="text-faint">{placeholder}</span>}
            <span id={`${id}-count`} className="sr-only">
              {count}
            </span>
            <ChevronDown size={18} strokeWidth={2} aria-hidden="true" className="absolute right-[14px] top-1/2 -translate-y-1/2 text-ink" />
          </button>
          {busy && <Waiting bars={[55]} />}
        </div>
      )}
    >
      <TagPicker
        id={`${id}-search`}
        label={label}
        values={values}
        onChange={onChange}
        options={options}
        allowCustom={allowCustom}
        maxLength={maxLength}
        maxItems={maxItems}
      />
    </Popover>
  );
}
