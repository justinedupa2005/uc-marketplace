"use client";

import Image from "next/image";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { createClient } from "@/lib/supabase/client";
import { isAuthRateLimitError } from "@/lib/abuse-limits";
import { setupQrUrl } from "./setup-qr";

export function Authenticator({ verifiedId }: { verifiedId?: string }) {
  const [setup, setSetup] = useState<{ id: string; qr: string; secret: string }>();
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const factorId = verifiedId ?? setup?.id;

  async function submit(form: FormData) {
    setPending(true);
    setMessage("");
    try {
      const { mfa } = createClient().auth;
      if (!factorId) {
        const { data, error } = await mfa.enroll({ factorType: "totp", issuer: "UC Marketplace" });
        if (error) throw error;
        setSetup({ id: data.id, qr: setupQrUrl(data.totp.qr_code), secret: data.totp.secret });
        return;
      }
      const code = String(form.get("code") ?? "");
      if (!/^\d{6}$/.test(code)) return setMessage("Enter all six digits.");
      const { error } = await mfa.challengeAndVerify({ factorId, code });
      if (error) throw error;
      window.location.replace("/admin/verifications");
    } catch (error) {
      setMessage(error instanceof Error && isAuthRateLimitError(error)
        ? "Too many attempts. Please wait before trying again."
        : factorId ? "Verification failed. Try the next code from your app." : "Setup unavailable. Try again or contact support.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form action={submit} className="space-y-4">
      {!factorId && <p>Connect an authenticator app to protect student records. You will need it each time you sign in.</p>}
      {setup && <>
        <p>Scan this QR code in your authenticator app, then enter the code it generates.</p>
        <Image unoptimized src={setup.qr} alt="Authenticator setup QR code" width={220} height={220} className="mx-auto" />
        <details><summary>Enter the setup key manually</summary><code className="break-all">{setup.secret}</code></details>
      </>}
      {factorId && <label className="block">Authenticator code
        <Input name="code" required autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} className="mt-2" />
      </label>}
      {message && <p role="alert" className="text-[#ba1a1a]">{message}</p>}
      <Button type="submit" disabled={pending} className="h-12 w-full">{pending ? "Please wait…" : factorId ? "Verify code" : "Set up authenticator"}</Button>
    </form>
  );
}
