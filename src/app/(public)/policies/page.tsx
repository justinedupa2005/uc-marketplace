import Link from "next/link";

import accountDeletion from "../../../../config/account-deletion.json";
import { POLICY_VERSION } from "@/lib/auth/validation";
import { schoolIdRetentionNotice } from "@/features/verification/retention-notice";

export const metadata = { title: "Privacy and marketplace terms | UC Marketplace" };

export default function PoliciesPage() {
  return (
    <main className="mx-auto w-full max-w-3xl space-y-8 px-5 py-10 leading-7 text-[#121c2a] [overflow-wrap:anywhere] [&_a]:text-[#0038a8] [&_a]:underline [&_h2]:text-2xl [&_h2]:font-bold [&_h3]:mt-5 [&_h3]:font-semibold">
      <Link href="/">UC Marketplace home</Link>
      <h1 className="text-3xl font-bold">Privacy and marketplace terms</h1>
      <p className="rounded-lg bg-amber-50 p-4">
        Private testing only. Use fictional student details and a test inbox you control. Do not upload a real school ID or arrange real sales during testing.
      </p>
      <p>Last updated: <time dateTime={POLICY_VERSION}>{new Intl.DateTimeFormat("en-PH", { dateStyle: "long", timeZone: "UTC" }).format(new Date(POLICY_VERSION))}</time></p>
      <nav aria-label="On this page" className="flex flex-wrap gap-5">
        <a href="#privacy">Privacy policy</a>
        <a href="#cookies">Cookie policy</a>
        <a href="#terms">Terms and conditions</a>
        <a href="#refunds">Refund policy</a>
        <a href="#contact">Contact and requests</a>
      </nav>
      <section aria-labelledby="privacy">
        <h2 id="privacy">Privacy policy</h2>
        <h3>Accounts and verification</h3>
        <p>We use your name, email, student number, course and year level to manage your account and check student eligibility. Supabase handles sign-in. Verification requires your consent to store a school ID image. We record the policy version and time separately at registration and ID submission. If you decline verification, you cannot buy, sell or send messages. While approval is pending you may browse listings.</p>
        <h3>Who sees your information</h3>
        <p>Supabase stores account records and uploaded files. Your ID stays in private storage for you and authorized administrators who complete a second sign-in check. It does not appear on listings. Other members can see your marketplace profile and listings. Anyone with a public avatar link can view that image. Never post an ID, password or private contact details in photos or descriptions.</p>
        <p className="mt-3">We store messages, favorites, reservations and meetup details to run the marketplace. Conversation participants can read their messages. Moderators review reports, evidence and account activity to handle abuse. Vercel hosts the app. Brevo delivers account emails, so it receives your email address. When the security check is shown on sign-in and account forms, Cloudflare receives your IP address and browser details to tell people from bots. Service logs help diagnose failures and protect accounts.</p>
        <h3>Account security</h3>
        <p>We use sign-in and activity counts to detect unusual activity. Changes to your password or email address generate an in-app notification. If you do not recognize a change, use Sign out on all devices on your profile and contact support. An existing session may work until its access token expires.</p>
        <h3 id="deletion">Storage and deletion</h3>
        <p>{schoolIdRetentionNotice().policy}</p>
        <p className="mt-3">Removing a listing hides it from browsing and can leave a history record. You can ask us to delete your account from your profile page, under Delete Account. You can cancel for {accountDeletion.waitDays} days. {accountDeletion.productionEnabled ? `We aim to finish within ${accountDeletion.deadlineDays} days of your request.` : "Automatic account deletion is still being tested. Contact support if you need your data removed."} We delete your name, email, password, student number, course, year level, photos, school ID image, review record, favorites and notifications, and take down your listings. Messages you sent, past reservations and reports stay without your name, because other students and moderators rely on them. Text you wrote may still identify you. If a reservation or a report about you is still open, or a specific appeal or investigation needs your records, we deal with that first.</p>
        <p className="mt-3">Contact us to request access, correction, or withdrawal of consent, or if you cannot sign in to delete your account. We will check your identity, explain any records we need to retain and tell you how the request affects your access.</p>
      </section>
      <section aria-labelledby="cookies">
        <h2 id="cookies">Cookie policy</h2>
        <p>We only use cookies that the site needs to work. We do not use advertising, analytics or tracking cookies, so there is nothing to turn on or off. If you block these cookies, you cannot sign in.</p>
        <ul className="mt-3 list-disc space-y-2 pl-6">
          <li>Sign-in cookies, whose names start with &quot;sb-&quot;, keep you signed in until you log out or your session ends.</li>
          <li>A registration cookie remembers your email address for up to one hour while you enter your confirmation code.</li>
          <li>A password reset cookie lets you choose a new password for a short time after you enter a reset code.</li>
          <li>Your browser also remembers that you closed the cookie notice. We do not receive this.</li>
        </ul>
        <p className="mt-3">Cloudflare runs the security check on sign-in and account forms and may store what it needs for that check in your browser.</p>
      </section>
      <section aria-labelledby="terms">
        <h2 id="terms">Terms and conditions</h2>
        <h3>Participation</h3>
        <p>UC Marketplace is intended for UC Main students. You must be 18 or older, or have permission from your parent or guardian. Use your own account, keep sign-in codes private and provide accurate information. List only items you own or have permission to sell. Describe defects, prices and availability honestly. Respect reservations and tell the other person promptly if plans change.</p>
        <h3 id="guardian">If you are under 18</h3>
        <p>Read these terms and the privacy notice with your parent or guardian. Ask them to <a href="#contact">contact support</a> before registration to confirm permission. Do not send documents or student numbers. The registration checkbox is a personal declaration. It does not verify who your guardian is. Wait for confirmation before proceeding.</p>
        <h3>Prohibited items and conduct</h3>
        <p>Do not offer stolen or counterfeit goods, weapons, drugs, alcohol, tobacco, vapes, restricted products, personal data, credentials or academic cheating services. No scams, impersonation, harassment, spam, misleading listings, false reports or attempts to evade restrictions.</p>
        <h3>Transactions and disputes</h3>
        <p>Students are responsible for inspecting items and agreeing on prices and exchanges. UC Marketplace does not hold payments or guarantee items. Meet in a safe public place. Never send a deposit to an unknown seller. Paid placement is unavailable.</p>
        <p>Keep meetup plans in the app. Leave if you feel pressured. Sellers should check their own payment account before handing over an item. A screenshot alone cannot prove payment.</p>
        <h3 id="reports">Reporting and appeals</h3>
        <p>Use Report Listing or Report Student. Describe what happened and when. Leave out passwords, IDs and private contact details. Save the report reference. If you cannot use the form, <a href="#contact">contact support</a>. For immediate danger, seek help from campus security or local emergency services first.</p>
        <p className="mt-3">Moderators review the evidence privately. Depending on severity and repeated violations, they may issue a warning, remove a listing, suspend access or disable an account. Retaliation is prohibited. To appeal, email support with the reference or decision date and explain what should be reconsidered.</p>
      </section>
      <section aria-labelledby="refunds">
        <h2 id="refunds">Refund policy</h2>
        <p>UC Marketplace is free. We charge no fees and never receive the money for an item, so we have nothing to refund. The sale is between you and the other student. Check the item before you pay. If something is wrong, message the seller first and agree on a return or refund together. If the listing was misleading or you think it was a scam, report it in the app. Nothing here limits rights you have under the law.</p>
      </section>
      <section aria-labelledby="contact">
        <h2 id="contact">Contact and requests</h2>
        <p>UC Marketplace is run by Justine as an independent project. It is not an official University of Cebu service.</p>
        <p className="mt-3">Email <a className="break-all" href="mailto:ucmarketplace.security@gmail.com">ucmarketplace.security@gmail.com</a> from your registered address if you have one. Do not attach ID images, passwords or sign-in codes.</p>
        <p className="mt-3">We only email you about your account, such as confirmation and password reset codes. We send no newsletters or advertising. The picture on our home page was made with an AI tool.</p>
      </section>
      <Link className="inline-block" href="/register">Back to registration</Link>
    </main>
  );
}
