import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";

const title = "UC Marketplace";
const description = "Buy and sell textbooks, electronics and everyday essentials with other UC Main students. Arrange a meetup on campus.";
const image = {
  url: "/assets/landing/share.png",
  width: 1200,
  height: 630,
  alt: "UC Marketplace. Buy and sell on campus. For UC Main students.",
};

export const metadata: Metadata = {
  metadataBase: process.env.NEXT_PUBLIC_APP_URL,
  description,
  openGraph: { type: "website", url: "/", title, description, images: [image] },
  twitter: { card: "summary_large_image", title, description, images: [image] },
};

export default function LandingPage() {
  return (
    <main className="min-h-screen bg-[#f9f9ff] text-[#121c2a]">
      <div className="mx-auto flex min-h-screen w-full max-w-7xl flex-col px-5 pb-6 pt-5 sm:px-8 md:px-12 md:py-8 lg:px-16">
        <header className="flex items-center justify-center md:justify-start">
          <Link
            href="/"
            aria-label="UC Marketplace home"
            className="inline-flex items-center gap-1.5 text-sm font-bold text-[#002576] sm:text-base"
          >
            <Image src="/assets/app/brand.svg" alt="" width={22} height={18} priority />
            <span>UC Marketplace</span>
          </Link>
        </header>

        <div className="flex flex-1 flex-col justify-center gap-9 py-7 md:grid md:grid-cols-[minmax(0,0.9fr)_minmax(420px,1.1fr)] md:items-center md:gap-12 md:py-10 lg:gap-20">
          <section className="mx-auto flex w-full max-w-xl flex-col items-center text-center md:mx-0 md:items-start md:text-left">
            <h1 className="max-w-[320px] text-[32px] font-bold leading-[1.08] tracking-[-0.035em] sm:max-w-md sm:text-5xl lg:max-w-xl lg:text-6xl">
              Buy and sell with UC Main students.
            </h1>

            <p className="mt-5 max-w-[340px] text-sm leading-6 text-[#444653] sm:max-w-lg sm:text-base sm:leading-7">
              Find textbooks, electronics and dorm essentials. Message the seller and arrange a meetup on campus.
            </p>

            <div className="mt-7 grid w-full max-w-sm gap-3 sm:grid-cols-2 md:max-w-md">
              <Link
                href="/register"
                className="inline-flex h-12 items-center justify-center rounded-md bg-[#0038a8] px-6 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#002576] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0038a8]"
              >
                Register
              </Link>
              <Link
                href="/login"
                className="inline-flex h-12 items-center justify-center rounded-md border-2 border-[#0038a8] bg-white px-6 text-sm font-semibold text-[#0038a8] transition-colors hover:bg-[#e6eeff] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0038a8]"
              >
                Log In
              </Link>
            </div>
            <p className="mt-5 text-sm leading-6 text-[#444653]">
              Private testing only. Use test data and never upload a real school ID.
            </p>
            <Link href="#help" className="mt-2 inline-block text-sm font-semibold text-[#0038a8] underline">
              How verification works
            </Link>
          </section>

          <section
            aria-label="Meeting on campus"
            className="relative mx-auto aspect-[4/3] w-full max-w-2xl overflow-hidden rounded-xl bg-[#d9e3f7] shadow-[0_12px_35px_rgba(0,37,118,0.12)] md:aspect-[5/4] lg:aspect-[4/3]"
          >
            <Image
              src="/assets/landing/campus-handoff.png"
              alt="Illustration of two students handing over a textbook on campus"
              fill
              sizes="(max-width: 767px) 100vw, 55vw"
              className="object-cover"
              priority
            />

            <div className="absolute bottom-4 left-1/2 flex w-[80%] max-w-xs -translate-x-1/2 items-center gap-3 rounded-lg bg-white/95 px-4 py-3 shadow-lg backdrop-blur-sm sm:bottom-6 md:left-6 md:translate-x-0">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-md bg-[#e6eeff]">
                <Image src="/assets/app/brand.svg" alt="" width={21} height={18} />
              </span>
              <span className="min-w-0 text-left">
                <span className="block text-xs font-semibold leading-4 text-[#121c2a]">
                  In person
                </span>
                <span className="block text-[11px] leading-4 text-[#444653]">
                  Inspect items before paying
                </span>
              </span>
            </div>
          </section>
        </div>
        <section id="help" aria-labelledby="help-title" className="mt-12 border-t border-[#c4c5d5] pt-8">
          <h2 id="help-title" className="text-2xl font-bold text-[#002576]">Getting started</h2>
          <div className="mt-5 grid gap-6 text-sm leading-6 text-[#444653] md:grid-cols-3">
            <div>
              <h3 className="font-semibold text-[#121c2a]">How do I get verified?</h3>
              <p>Register, confirm your email, then sign in and open Verification. An administrator reviews your submission. During testing, use a sample ID only.</p>
            </div>
            <div>
              <h3 className="font-semibold text-[#121c2a]">Missing a confirmation email?</h3>
              <p>Check your spam folder and the address you entered. Request a new email from the confirmation screen if needed. Never share a sign-in code.</p>
            </div>
            <div>
              <h3 className="font-semibold text-[#121c2a]">Need help or want to report a problem?</h3>
              <p>Report listings or users in the app. For account or privacy questions, <Link className="text-[#0038a8] underline" href="/policies#contact">contact support</Link>. Never email ID photos.</p>
            </div>
          </div>
          <p className="mt-6 text-sm leading-6 text-[#444653]"><strong>Trading safely.</strong> A verified profile does not guarantee a sale. Meet in a busy campus area, bring a friend and inspect the item before paying. Report requests for deposits or sign-in codes.</p>
          <Link href="/policies" className="mt-6 inline-block text-sm font-semibold text-[#0038a8] underline">Privacy and marketplace terms</Link>
        </section>
      </div>
    </main>
  );
}
