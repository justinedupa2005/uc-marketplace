import Link from "next/link";

import { schoolIdRetentionNotice } from "@/features/verification/retention-notice";

export const metadata = { title: "Privacy and marketplace terms | UC Marketplace" };

export default function PoliciesPage() {
  return (
    <main className="mx-auto max-w-3xl space-y-8 px-5 py-10 leading-7 text-[#121c2a] [overflow-wrap:anywhere] [&_a]:text-[#0038a8] [&_a]:underline [&_h2]:text-2xl [&_h2]:font-bold [&_h3]:mt-5 [&_h3]:font-semibold">
      <Link href="/">UC Marketplace home</Link>
      <h1 className="text-3xl font-bold">Privacy and marketplace terms</h1>
      <p className="rounded-lg bg-amber-50 p-4">
        Pre-launch draft. Use test data only. Do not upload a real school ID or arrange real sales during testing.
      </p>
      <nav aria-label="On this page" className="flex flex-wrap gap-5">
        <a href="#privacy">Privacy policy</a>
        <a href="#terms">Terms and conditions</a>
        <a href="#contact">Contact and requests</a>
      </nav>
      <section aria-labelledby="privacy">
        <h2 id="privacy">Privacy policy</h2>
        <h3>Accounts and verification</h3>
        <p>We use your name, email, student number, course and year level to manage your account and check student eligibility. Supabase handles sign-in and session cookies. Verification requires your consent to store a school ID image. If you decline, you cannot use features that require verification.</p>
        <h3>Who sees your information</h3>
        <p>Supabase stores account records and uploaded files. Your ID stays in private storage for you and authorized reviewers. It does not appear on listings. Other members can see your marketplace profile and listings. Anyone with a public avatar link can view that image. Never post an ID, password or private contact details in photos or descriptions.</p>
        <p className="mt-3">We store messages, favorites, reservations and meetup details to run the marketplace. Conversation participants can read their messages. Moderators review reports, evidence and account activity to handle abuse. Vercel hosts the app. Brevo delivers account emails, so it receives your email address. When the security check is shown on sign-in and account forms, Cloudflare receives your IP address and browser details to tell people from bots. Service logs help diagnose failures and protect accounts.</p>
        <h3>Storage and deletion</h3>
        <p>{schoolIdRetentionNotice().policy}</p>
        <p className="mt-3">Removing a listing hides it from browsing and can leave a history record. Contact us to request access, correction, deletion or withdrawal of consent. We will check your identity, explain any records we need to retain and tell you how the request affects your access.</p>
      </section>
      <section aria-labelledby="terms">
        <h2 id="terms">Terms and conditions</h2>
        <h3>Participation</h3>
        <p>UC Marketplace is intended for UC Main students. Use your own account, keep sign-in codes private and provide accurate information. List only items you own or have permission to sell. Describe defects, prices and availability honestly. Respect reservations and tell the other person promptly if plans change.</p>
        <h3>Prohibited items and conduct</h3>
        <p>Do not offer stolen or counterfeit goods, weapons, drugs, alcohol, tobacco, vapes, restricted products, personal data, credentials or academic cheating services. No scams, impersonation, harassment, spam, misleading listings, false reports or attempts to evade restrictions.</p>
        <h3>Transactions and disputes</h3>
        <p>Students are responsible for inspecting items and agreeing on prices and exchanges. UC Marketplace does not hold payments, guarantee items or issue refunds. Meet in a safe public place. Never send a deposit to an unknown seller. Paid placement is unavailable.</p>
        <p className="mt-3">Report a listing or student through the app. Include the listing reference and relevant facts. Administrators may remove listings or suspend accounts. If you disagree with a decision, contact us with the reference and your reason for requesting a review.</p>
      </section>
      <section aria-labelledby="contact">
        <h2 id="contact">Contact and requests</h2>
        <p>Email <a className="break-all" href="mailto:ucmarketplace.security@gmail.com">ucmarketplace.security@gmail.com</a> from your registered address. Do not attach ID images, passwords or sign-in codes.</p>
      </section>
      <Link className="inline-block" href="/register">Back to registration</Link>
    </main>
  );
}
