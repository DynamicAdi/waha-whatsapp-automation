"use client";

import type { ClipboardEvent } from "react";

const PREFIX = "+91";

/** Pasted text -> 10-digit Indian national number (no +91 / 91 / 0 / 00 prefix). */
function normalizePasted(raw: string): string {
  let d = raw.replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (d.length > 10 && d.startsWith("91")) d = d.slice(2);
  if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  return d.slice(0, 10);
}

/** True only for a complete, valid Indian mobile number like +919876543210 */
export function isValidIndianPhone(value: string): boolean {
  return /^\+91[6-9]\d{9}$/.test(value);
}

type Props = {
  /** Full value like "+919876543210", or "" when nothing is entered */
  value: string;
  onChange: (value: string) => void;
  className?: string;
};

export default function IndianPhoneInput({ value, onChange, className = "" }: Props) {
  const national = value.startsWith(PREFIX) ? value.slice(PREFIX.length) : "";

  // Empty input => empty value (never just "+91")
  const emit = (digits: string) => onChange(digits ? PREFIX + digits : "");

  const handlePaste = (e: ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    emit(normalizePasted(e.clipboardData.getData("text")));
  };

  const invalid = value !== "" && !isValidIndianPhone(value);

  return (
    <div className={className}>
      <div
        className={`flex items-center overflow-hidden rounded-xl border bg-white text-sm focus-within:border-[#0dbd7f] dark:bg-[#111111] ${
          invalid
            ? "border-red-400 dark:border-red-500"
            : "border-neutral-300 dark:border-[#2e2e2e]"
        }`}
      >
        <span className="select-none border-r border-neutral-300 px-3 py-2 font-medium text-neutral-700 dark:border-[#2e2e2e] dark:text-neutral-300">
          {PREFIX}
        </span>
        <input
          type="tel"
          inputMode="numeric"
          autoComplete="tel-national"
          value={national}
          onChange={(e) => emit(e.target.value.replace(/\D/g, "").slice(0, 10))}
          onPaste={handlePaste}
          placeholder="9876543210"
          className="w-full bg-transparent px-3 py-2 text-neutral-900 placeholder:text-neutral-400 focus:outline-none dark:text-neutral-100 dark:placeholder:text-neutral-500"
        />
      </div>
      {invalid && (
        <p className="mt-1 text-xs text-red-500">
          Enter a valid 10-digit Indian mobile number.
        </p>
      )}
    </div>
  );
}