import type { Metadata } from "next";
import Link from "next/link";

import policy from "../../../../../config/account-deletion.json";
import { DeleteAccountForm } from "@/features/profiles/components/delete-account-form";
import { getAccountDeletionRequest } from "@/features/profiles/server/queries";

import { ProfileShell } from "../_components/profile-shell";

export const metadata: Metadata = { title: "Delete Account | UC Marketplace" };

export default async function DeleteAccountPage() {
  const { authorization, requestedOn, error } = await getAccountDeletionRequest();
  const canRequest = authorization.role === "student" && authorization.account_status === "active" && !error;

  return (
    <ProfileShell authorization={authorization} title="Delete Account" backHref="/profile">
      <section className="space-y-4 rounded-xl border border-[#c4c5d5] bg-white p-6 text-sm leading-6 shadow-sm">
        <h1 className="text-2xl font-bold">Delete Account</h1>
        <p>
          You can change your mind for {policy.waitDays} days after you ask.{" "}
          {policy.productionEnabled ? `We aim to complete deletion within ${policy.deadlineDays} days of your request.` : <>Automatic deletion is off during testing. <Link href="/policies#contact" className="underline">Contact support</Link> to follow up.</>}{" "}
          Open reservations, reports or investigations may delay removal. Once completed, deletion cannot be undone.
        </p>
        <h2 className="font-semibold">What we delete</h2>
        <p>Your name, email, password, student number, course, year level, photos, school ID image, review record, favorites and notifications. Your listings are taken down.</p>
        <h2 className="font-semibold">What stays</h2>
        <p>
          Messages you sent, past reservations and reports stay for the other students, without your account name. Text you wrote may still identify you. Encrypted recovery copies
          can keep older data for a while. The <Link href="/policies#deletion" className="text-[#0038a8] underline">privacy policy</Link> explains this.
        </p>
        {canRequest ? <DeleteAccountForm requestedOn={requestedOn} /> : (
          <p className="rounded-lg bg-[#f2f5fc] p-4">
            {error ? "Account deletion is unavailable right now. Please try again later, or email " : "This account cannot be deleted here. Please email "}
            <a className="break-all text-[#0038a8] underline" href="mailto:ucmarketplace.security@gmail.com">ucmarketplace.security@gmail.com</a>.
          </p>
        )}
      </section>
    </ProfileShell>
  );
}
