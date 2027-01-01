"use client";

import { useActionState, useEffect, useState } from "react";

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
  const [requested, setRequested] = useState(false);
  const [coolingDown, setCoolingDown] = useState(false);
  const [state, formAction, pending] = useActionState(
    async (previous: ForgotPasswordState, data: FormData) => {
      const result = await requestResetAction(previous, data);
      if (result.status === "success") {
        setEmail(String(data.get("email")).trim());
        setRequested(true);
        setCoolingDown(true);
      }
      return result;
    },
    initialForgotPasswordState,
  );
  useEffect(() => {
    if (!coolingDown) return;
    const timer = window.setTimeout(() => setCoolingDown(false), 60_000);
    return () => window.clearTimeout(timer);
  }, [coolingDown]);
  const credential = codeMode ? "code" : "link";

  if (requested && codeMode) {
    return (
      <div className="mt-7">
        <FormNotification variant={state.status === "error" ? "error" : "success"}>{state.message}</FormNotification>
        <EnterCodeForm key={email} knownEmail={email} />
        <form action={formAction} onSubmit={keepFormValues(formAction)} className="mt-6 space-y-3 border-t pt-4">
          <p className="text-sm">No code? Check Spam or enter the exact email you used to register.</p>
          <label className="block text-sm font-semibold">
            Resend to
            <input name="email" type="email" autoComplete="email" required maxLength={254}
              defaultValue={email.trim()} readOnly={pending}
              className="mt-2 h-12 w-full rounded-md border border-[#c4c5d5] px-4 font-normal" />
          </label>
          {!coolingDown && <SecurityCheck attempt={state} />}
          <button type="submit" disabled={pending || coolingDown}
            className="min-h-11 w-full rounded-md border border-[#0038a8] text-sm font-semibold text-[#0038a8] disabled:opacity-60">
            {pending ? "Requesting code..." : coolingDown ? "Resend reset code in 1 minute" : "Resend reset code"}
          </button>
        </form>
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
          disabled={pending}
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
        disabled={pending || coolingDown}
        className="h-12 w-full rounded-md bg-[#0038a8] text-sm font-semibold text-white transition-colors hover:bg-[#002576] disabled:cursor-not-allowed disabled:bg-[#7183ad]"
      >
        {pending
          ? `Sending reset ${credential}...`
          : requested
            ? coolingDown ? "Resend reset link in 1 minute" : "Resend reset link"
            : `Send Reset ${codeMode ? "Code" : "Link"}`}
      </button>
    </form>
  );
}
