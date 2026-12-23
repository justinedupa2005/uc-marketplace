import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";

import { redirectAuthenticatedUser } from "@/lib/auth/authorization";

import { RegisterForm } from "./register-form";

export const metadata: Metadata = {
  title: "Register | UC Marketplace",
  description: "Create your UC Marketplace account.",
};

export default async function RegisterPage() {
  await redirectAuthenticatedUser();

  return (
    <main className="account-page flex min-h-screen items-center justify-center bg-[#f9f9ff] px-5 py-10 text-[#121c2a]">
      <section className="w-full max-w-md rounded-2xl border border-[#c4c5d5]/70 bg-white p-6 shadow-[0_16px_50px_rgba(0,37,118,0.08)] sm:p-9">
        <Link href="/" className="inline-flex items-center gap-2 text-sm font-bold text-[#002576]">
          <Image src="/assets/app/brand.svg" alt="" width={22} height={18} />
          UC Marketplace
        </Link>

        <h1 className="mt-8 text-3xl font-bold tracking-[-0.02em]">Create an account</h1>
        <p className="mt-2 text-sm leading-6 text-[#444653]">Join the UC Main student marketplace.</p>

        <p className="mt-3 text-sm leading-6">
          Use test data only. Read the <Link className="text-[#0038a8] underline" href="/policies#privacy">privacy policy</Link> and{" "}
          <Link className="text-[#0038a8] underline" href="/policies#terms">terms and conditions</Link> before registering.
        </p>
        <RegisterForm />

        <p className="mt-6 text-center text-sm text-[#444653]">
          Already have an account?{" "}
          <Link href="/login" className="font-semibold text-[#0038a8] hover:underline">
            Log In
          </Link>
        </p>
      </section>
    </main>
  );
}
