import type { NextConfig } from "next";
import { assertDeploymentEnabled, validateDeploymentEnvironment } from "./src/lib/deployment-environment";

const deployment = validateDeploymentEnvironment(process.env);
assertDeploymentEnabled(deployment.mode);

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseSource = supabaseUrl ? new URL(supabaseUrl) : null;
const localSupabase = Boolean(supabaseSource && ["localhost", "127.0.0.1", "[::1]"].includes(supabaseSource.hostname));

// Next.js needs inline scripts and styles without a per-request nonce, which
// would make every page dynamic. The policy still stops foreign scripts,
// frames, form targets, and data being sent to other hosts.
const supabaseHosts = supabaseSource ? `${supabaseSource.origin} ${supabaseSource.origin.replace(/^http/, "ws")}` : "";
const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""} https://challenges.cloudflare.com`,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' blob: data: ${supabaseSource?.origin ?? ""}`.trim(),
  "font-src 'self'",
  `connect-src 'self' ${supabaseHosts}`.trim(),
  "frame-src https://challenges.cloudflare.com",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000" },
];

// Later matches win, so account pages keep their stricter referrer rule.
const accountPageHeaders = [
  { key: "Cache-Control", value: "private, no-store, max-age=0" },
  { key: "Referrer-Policy", value: "no-referrer" },
  { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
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
    ].map((source) => ({ source, headers: accountPageHeaders }));
    return [
      { source: "/:path*", headers: securityHeaders },
      ...(deployment.noIndex ? [{ source: "/:path*", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" }] }] : []),
      ...protectedRoutes,
    ];
  },
};

export default nextConfig;
