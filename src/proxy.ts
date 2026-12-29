import { NextResponse, type NextRequest } from "next/server";

import { updateSession } from "@/lib/supabase/proxy";

export async function proxy(request: NextRequest) {
  if (process.env.UC_MAINTENANCE_MODE === "1") {
    return new NextResponse("UC Marketplace is temporarily closed for maintenance. Please try again later.", {
      status: 503,
      headers: { "Cache-Control": "no-store", "Retry-After": "900", "Content-Type": "text/plain; charset=utf-8" },
    });
  }
  return updateSession(request);
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
