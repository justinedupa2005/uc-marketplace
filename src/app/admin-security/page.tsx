import Link from "next/link";
import { Button } from "@/components/ui/button";
import { logout } from "@/features/auth/actions";
import { requireAdminChallenge } from "@/lib/auth/authorization";
import { Authenticator } from "./authenticator";

export const metadata = { title: "Administrator verification | UC Marketplace", robots: { index: false } };

export default async function AdminSecurity() {
  const { user } = await requireAdminChallenge();
  const factor = user.factors?.find(item => item.factor_type === "totp" && item.status === "verified");
  return (
    <main className="mx-auto w-full max-w-md space-y-5 px-5 py-12 text-[#121c2a]">
      <p className="font-semibold text-[#002576]">UC Marketplace</p>
      <h1 className="text-3xl font-bold">Administrator verification</h1>
      <Authenticator verifiedId={factor?.id} />
      <p className="text-sm">Lost your device? <Link href="/policies#contact" className="underline">Contact support</Link> for identity review. Never share a code or setup key.</p>
      <form action={logout}><Button variant="secondary" className="h-12 w-full" type="submit">Log Out</Button></form>
    </main>
  );
}
