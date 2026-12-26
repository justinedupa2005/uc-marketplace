"use client";

import { useState } from "react";

/** The address a code was sent to. Shown as text when it is already known. */
export function CodeEmailField({ knownEmail = "", disabled, describedBy }: {
  knownEmail?: string;
  disabled: boolean;
  describedBy?: string;
}) {
  const [email, setEmail] = useState(knownEmail);
  const [editing, setEditing] = useState(!knownEmail);

  if (!editing) {
    return (
      <div className="text-sm leading-6 text-[#444653]">
        <input type="hidden" name="email" value={email} />
        <p>
          Code for <strong className="break-all text-[#121c2a]">{email}</strong>
        </p>
        <button
          type="button"
          disabled={disabled}
          onClick={() => {
            setEmail("");
            setEditing(true);
          }}
          className="font-semibold text-[#0038a8] hover:underline"
        >
          Use a different email
        </button>
      </div>
    );
  }

  return (
    <label className="block" htmlFor="email">
      <span className="mb-2 block text-sm font-semibold">Email address</span>
      <input
        id="email"
        name="email"
        value={email}
        onChange={(event) => setEmail(event.target.value)}
        type="email"
        inputMode="email"
        autoComplete="email"
        maxLength={254}
        required
        disabled={disabled}
        aria-describedby={describedBy}
        className="h-12 w-full rounded-md border border-[#c4c5d5] px-4 outline-none transition focus:border-[#0038a8] focus:ring-2 focus:ring-[#0038a8]/15 disabled:cursor-not-allowed disabled:bg-[#f2f3f8]"
      />
    </label>
  );
}
