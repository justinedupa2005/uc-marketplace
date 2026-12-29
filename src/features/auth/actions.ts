"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { RECOVERY_COOKIE_NAME } from "@/lib/auth/server";
import { reportOperationalEvent } from "@/lib/observability/events";
import { createClient } from "@/lib/supabase/server";

export async function logout() {
  return endSession("local");
}

export async function logoutEverywhere() {
  return endSession("global");
}

async function endSession(scope: "local" | "global") {
  let signedOut = false;

  try {
    const supabase = await createClient();
    const { error } = await supabase.auth.signOut({ scope });

    if (error) {
      reportOperationalEvent("auth_request_failed", {
        operation: "logout",
        code: error.code,
        status: error.status,
      });
    } else {
      signedOut = true;
    }
  } catch {
    reportOperationalEvent("auth_request_failed", { operation: "logout" });
  }

  if (signedOut) {
    const cookieStore = await cookies();
    cookieStore.delete(RECOVERY_COOKIE_NAME);
    revalidatePath("/", "layout");
  }

  redirect(
    signedOut
      ? "/login?authNotice=logged-out"
      : "/profile?logout=failed",
  );
}
