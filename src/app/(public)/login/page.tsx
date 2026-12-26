import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";

import { logout } from "@/features/auth/actions";
import { FormNotification } from "@/components/form-notification";
import { redirectAuthenticatedUser } from "@/lib/auth/authorization";
import { usesCodeConfirmation } from "@/lib/auth/confirmation-mode";
import { getSafeNextPath } from "@/lib/auth/redirects";

import { LoginForm } from "./login-form";

export const metadata: Metadata = {
  title: "Log In | UC Marketplace",
  description: "Log in to your UC Marketplace account.",
};

type LoginPageProps = {
  searchParams: Promise<{
    email?: string | string[];
    password?: string | string[];
    registered?: string | string[];
    confirmation?: string | string[];
    passwordUpdated?: string | string[];
    loggedOut?: string | string[];
    account?: string | string[];
    auth?: string | string[];
    next?: string | string[];
  }>;
};

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const params = await searchParams;

  // Clean up URLs created by the old GET form so credentials are no longer
  // displayed in the address bar. Browser history should still be cleared.
  if (params.email !== undefined || params.password !== undefined) {
    redirect("/login");
  }

  const logoutFailed =
    (Array.isArray(params.loggedOut)
      ? params.loggedOut[0]
      : params.loggedOut) === "failed";

  if (!logoutFailed) {
    await redirectAuthenticatedUser();
  }

  const registered = Array.isArray(params.registered)
    ? params.registered[0]
    : params.registered;
  const confirmation = Array.isArray(params.confirmation)
    ? params.confirmation[0]
    : params.confirmation;
  const passwordUpdated = Array.isArray(params.passwordUpdated)
    ? params.passwordUpdated[0]
    : params.passwordUpdated;
  const loggedOut = Array.isArray(params.loggedOut)
    ? params.loggedOut[0]
    : params.loggedOut;
  const account = Array.isArray(params.account)
    ? params.account[0]
    : params.account;
  const auth = Array.isArray(params.auth) ? params.auth[0] : params.auth;
  const rawNext = Array.isArray(params.next) ? params.next[0] : params.next;
  const nextPath = getSafeNextPath(rawNext);

  let notification: { variant: "error" | "success"; message: string } | null =
    null;

  if (auth === "unavailable") {
    notification = {
      variant: "error",
      message:
        "We couldn't verify your session because the authentication service is temporarily unavailable. Please try again.",
    };
  } else if (registered === "check-email") {
    notification = {
      variant: "success",
      message: usesCodeConfirmation()
        ? "Check your email for a confirmation code, then enter it to finish registration."
        : "Check your email for a confirmation link to finish registration.",
    };
  } else if (registered === "ready") {
    notification = {
      variant: "success",
      message: "Registration successful. You can now log in.",
    };
  } else if (confirmation === "success") {
    notification = {
      variant: "success",
      message: "Your email has been confirmed. You can now log in.",
    };
  } else if (confirmation === "pending") {
    notification = {
      variant: "success",
      message: "This address is confirmed. Check your other email inbox to finish the email address change.",
    };
  } else if (confirmation === "failed") {
    notification = {
      variant: "error",
      message:
        "The confirmation link is invalid or expired. Please request a new one.",
    };
  } else if (passwordUpdated === "success") {
    notification = {
      variant: "success",
      message:
        "Your password has been updated successfully. Log in with your new password.",
    };
  } else if (loggedOut === "failed") {
    notification = {
      variant: "error",
      message:
        "We could not confirm that your session ended. Try logging out again before leaving this device.",
    };
  } else if (account === "disabled") {
    notification = {
      variant: "error",
      message:
        "This account has been disabled. Contact an administrator if you believe this is a mistake.",
    };
  }

  return (
    <main className="account-page flex min-h-screen items-center justify-center bg-[#f9f9ff] px-5 py-10 text-[#121c2a]">
      <section className="w-full max-w-md rounded-2xl border border-[#c4c5d5]/70 bg-white p-6 shadow-[0_16px_50px_rgba(0,37,118,0.08)] sm:p-9">
        <Link href="/" className="inline-flex items-center gap-2 text-sm font-bold text-[#002576]">
          <Image src="/assets/app/brand.svg" alt="" width={22} height={18} />
          UC Marketplace
        </Link>

        <h1 className="mt-8 text-3xl font-bold tracking-[-0.02em]">
          {logoutFailed ? "Finish logging out" : "Welcome back"}
        </h1>
        <p className="mt-2 text-sm leading-6 text-[#444653]">
          {logoutFailed
            ? "Your session may still be active. Please try ending it again."
            : "Log in to continue to the marketplace."}
        </p>

        {notification && (
          <div className="mt-6">
            <FormNotification variant={notification.variant}>
              {notification.message}
            </FormNotification>
            {confirmation === "failed" && (
              <Link
                href="/register/resend-confirmation"
                className="mt-2 inline-block text-sm font-semibold text-[#0038a8] hover:underline"
              >
                Request a new confirmation link
              </Link>
            )}
          </div>
        )}

        {logoutFailed ? (
          <form action={logout} className="mt-7">
            <button
              type="submit"
              className="inline-flex h-12 w-full items-center justify-center rounded-md bg-[#0038a8] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#002576]"
            >
              Retry Log Out
            </button>
          </form>
        ) : (
          <LoginForm nextPath={nextPath} />
        )}

        {!logoutFailed && (
          <p className="mt-6 text-center text-sm text-[#444653]">
            Don&apos;t have an account?{" "}
            <Link href="/register" className="font-semibold text-[#0038a8] hover:underline">
              Register
            </Link>
          </p>
        )}
        {!logoutFailed && usesCodeConfirmation() && (
          <p className="mt-3 text-center text-sm text-[#444653]">
            Waiting to confirm your email?{" "}
            <Link href="/register/check-email" className="font-semibold text-[#0038a8] hover:underline">
              Enter confirmation code
            </Link>
          </p>
        )}
        <Link className="mt-5 block text-center text-sm text-[#0038a8] underline" href="/policies">Privacy and marketplace terms</Link>
      </section>
    </main>
  );
}
