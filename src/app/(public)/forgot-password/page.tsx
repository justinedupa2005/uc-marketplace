import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";

import { redirectAuthenticatedUser } from "@/lib/auth/authorization";
import { usesCodeConfirmation } from "@/lib/auth/confirmation-mode";

import { ForgotPasswordForm } from "./forgot-password-form";

export const metadata: Metadata = {
  title: "Forgot Password | UC Marketplace",
  description: "Request a secure UC Marketplace password reset.",
};

export default async function ForgotPasswordPage() {
  await redirectAuthenticatedUser();
  const codeMode = usesCodeConfirmation();

  return (
    <main className="account-page flex min-h-screen items-center justify-center bg-[#f9f9ff] px-5 py-10 text-[#121c2a]">
      <section className="w-full max-w-md rounded-2xl border border-[#c4c5d5]/70 bg-white p-6 shadow-[0_16px_50px_rgba(0,37,118,0.08)] sm:p-9">
        <Link
          href="/"
          className="inline-flex items-center gap-2 text-sm font-bold text-[#002576]"
        >
          <Image src="/assets/app/brand.svg" alt="" width={22} height={18} />
          UC Marketplace
        </Link>

        <h1 className="mt-8 text-3xl font-bold tracking-[-0.02em]">
          Reset your password
        </h1>
        <p className="mt-2 text-sm leading-6 text-[#444653]">
          Enter your email and we&apos;ll send a reset {codeMode ? "code" : "link"} if an account matches it.
        </p>

        <ForgotPasswordForm codeMode={codeMode} />

        {codeMode && (
          <p className="mt-6 text-center text-sm text-[#444653]">
            Already have a code?{" "}
            <Link
              href="/forgot-password/enter-code"
              className="font-semibold text-[#0038a8] hover:underline"
            >
              Enter reset code
            </Link>
          </p>
        )}

        <p className="mt-6 text-center text-sm text-[#444653]">
          Remember your password?{" "}
          <Link
            href="/login"
            className="font-semibold text-[#0038a8] hover:underline"
          >
            Back to Log In
          </Link>
        </p>
      </section>
    </main>
  );
}
