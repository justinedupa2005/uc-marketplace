import type { NextConfig } from "next";
import { assertDeploymentEnabled, validateDeploymentEnvironment } from "./src/lib/deployment-environment";

const deployment = validateDeploymentEnvironment(process.env);
assertDeploymentEnabled(deployment.mode);

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseSource = supabaseUrl ? new URL(supabaseUrl) : null;
const localSupabase = Boolean(supabaseSource && ["localhost", "127.0.0.1", "[::1]"].includes(supabaseSource.hostname));

const authSecurityHeaders = [
  {
    key: "Cache-Control",
    value: "private, no-store, max-age=0",
  },
  {
    key: "Content-Security-Policy",
    value: "base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
  },
  {
    key: "Referrer-Policy",
    value: "no-referrer",
  },
  {
    key: "X-Content-Type-Options",
    value: "nosniff",
  },
  {
    key: "X-Frame-Options",
    value: "DENY",
  },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=()",
  },
  {
    key: "X-Robots-Tag",
    value: "noindex, nofollow, noarchive",
  },
];

const nextConfig: NextConfig = {
  experimental: {
    serverActions: {
      // Large private images go directly to Storage. Only the existing 2 MiB
      // avatar action needs multipart headroom; stay below Vercel's 4.5 MB cap.
      bodySizeLimit: "3mb",
    },
  },
  images: {
    // Local Supabase QA serves images directly; do not relax the optimizer's
    // private-network SSRF protection to test local Storage.
    unoptimized: localSupabase,
    remotePatterns: supabaseUrl
      ? [
          {
            protocol: localSupabase && supabaseSource?.protocol === "http:" ? "http" : "https",
            hostname: supabaseSource!.hostname,
            port: supabaseSource!.port,
            pathname: "/storage/v1/object/sign/listing-images/**",
          },
          {
            protocol: localSupabase && supabaseSource?.protocol === "http:" ? "http" : "https",
            hostname: supabaseSource!.hostname,
            port: supabaseSource!.port,
            pathname: "/storage/v1/object/public/avatars/**",
          },
        ]
      : [],
  },
  async headers() {
    const protectedRoutes = [
      "/login",
      "/register",
      "/register/check-email",
      "/register/resend-confirmation",
      "/forgot-password",
      "/forgot-password/enter-code",
      "/reset-password",
      "/account-status",
      "/marketplace",
      "/sell",
      "/my-listings",
      "/favorites",
      "/listing/:path*",
      "/listings/:path*",
      "/messages/:path*",
      "/reservations/:path*",
      "/notifications/:path*",
      "/profile/:path*",
      "/users/:path*",
      "/verification",
      "/admin/:path*",
      "/auth/confirm",
      "/auth/recovery",
    ].map((source) => ({ source, headers: authSecurityHeaders }));
    return [
      ...(deployment.noIndex ? [{ source: "/:path*", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" }] }] : []),
      ...protectedRoutes,
    ];
  },
};

export default nextConfig;
