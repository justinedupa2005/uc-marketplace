"use client";

import { useActionState, useState } from "react";

import { FormNotification } from "@/components/form-notification";
import { SecurityCheck } from "@/components/security-check";
import { CONNECTION_LOST_MESSAGE, keepFormValues, withConnectionFallback } from "@/lib/forms";

import {
  requestPasswordReset,
  type ForgotPasswordState,
} from "./actions";
import { EnterCodeForm } from "./enter-code/enter-code-form";

const initialForgotPasswordState: ForgotPasswordState = {
  status: "idle",
  message: null,
};

const requestResetAction = withConnectionFallback(requestPasswordReset, () => ({
  status: "error" as const,
  message: CONNECTION_LOST_MESSAGE,
}));

export function ForgotPasswordForm({ codeMode }: { codeMode: boolean }) {
  const [email, setEmail] = useState("");
  const [state, formAction, pending] = useActionState(
    requestResetAction,
    initialForgotPasswordState,
  );
  const submitted = state.status === "success";
  const credential = codeMode ? "code" : "link";

  if (submitted && codeMode) {
    return (
      <div className="mt-7">
        <FormNotification variant="success">{state.message}</FormNotification>
        <EnterCodeForm knownEmail={email.trim()} />
      </div>
    );
  }

  return (
    <form action={formAction} onSubmit={keepFormValues(formAction)} className="mt-7 space-y-5">
      <label className="block" htmlFor="email">
        <span className="mb-2 block text-sm font-semibold">Email address</span>
        <input
          id="email"
          type="email"
          name="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          autoComplete="email"
          inputMode="email"
          maxLength={254}
          required
          disabled={pending || submitted}
          aria-describedby={state.message ? "forgot-password-message" : undefined}
          className="h-12 w-full rounded-md border border-[#c4c5d5] px-4 outline-none transition focus:border-[#0038a8] focus:ring-2 focus:ring-[#0038a8]/15 disabled:cursor-not-allowed disabled:bg-[#f2f3f8]"
        />
      </label>

      {state.message && (
        <div id="forgot-password-message">
          <FormNotification
            variant={state.status === "success" ? "success" : "error"}
          >
            {state.message}
          </FormNotification>
        </div>
      )}

      <SecurityCheck attempt={state} />

      <button
        type="submit"
        disabled={pending || submitted}
        className="h-12 w-full rounded-md bg-[#0038a8] text-sm font-semibold text-white transition-colors hover:bg-[#002576] disabled:cursor-not-allowed disabled:bg-[#7183ad]"
      >
        {pending
          ? `Sending reset ${credential}...`
          : submitted
            ? "Reset link requested"
            : `Send Reset ${codeMode ? "Code" : "Link"}`}
      </button>
    </form>
  );
}
