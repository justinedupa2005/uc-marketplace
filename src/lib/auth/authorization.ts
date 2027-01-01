import "server-only";

import { cache } from "react";
import { redirect } from "next/navigation";

import { isAuthServiceUnavailable } from "@/lib/auth/errors";
import { getSafeNextPath } from "@/lib/auth/redirects";
import { getValidatedUser, hasRecoveryMarker } from "@/lib/auth/server";

export type AccountRole = "student" | "admin";
export type VerificationStatus =
  | "unverified"
  | "pending"
  | "verified"
  | "rejected";
export type AccountStatus = "active" | "suspended" | "disabled";

export type AuthorizationProfile = {
  role: AccountRole;
  verification_status: VerificationStatus;
  account_status: AccountStatus;
};

export type ProfileAccessIssue = "missing" | "invalid" | "unavailable";

type ValidatedAuth = Awaited<ReturnType<typeof getValidatedUser>>;

export type AuthorizedAccessContext = {
  supabase: ValidatedAuth["supabase"];
  user: NonNullable<ValidatedAuth["user"]>;
  profile: AuthorizationProfile;
};

const accountRoles = new Set<string>(["student", "admin"]);
const verificationStatuses = new Set<string>([
  "unverified",
  "pending",
  "verified",
  "rejected",
]);
const accountStatuses = new Set<string>([
  "active",
  "suspended",
  "disabled",
]);

function matchesRouteRoot(pathname: string, root: string) {
  return pathname === root || pathname.startsWith(`${root}/`);
}

export function parseAuthorizationProfile(
  value: unknown,
): AuthorizationProfile | null {
  if (!value || typeof value !== "object") {
    return null;
  }

  const profile = value as Record<string, unknown>;

  if (
    typeof profile.role !== "string" ||
    !accountRoles.has(profile.role) ||
    typeof profile.verification_status !== "string" ||
    !verificationStatuses.has(profile.verification_status) ||
    typeof profile.account_status !== "string" ||
    !accountStatuses.has(profile.account_status)
  ) {
    return null;
  }

  return {
    role: profile.role as AccountRole,
    verification_status: profile.verification_status as VerificationStatus,
    account_status: profile.account_status as AccountStatus,
  };
}

export function isActiveAdmin(profile: AuthorizationProfile | null) {
  return profile?.role === "admin" && profile.account_status === "active";
}

export function isVerifiedActiveStudent(
  profile: AuthorizationProfile | null,
) {
  return (
    profile?.role === "student" &&
    profile.verification_status === "verified" &&
    profile.account_status === "active"
  );
}

export function needsStudentVerification(
  profile: AuthorizationProfile | null,
) {
  return (
    profile?.role === "student" &&
    profile.account_status === "active" &&
    profile.verification_status !== "verified"
  );
}

export function getAuthorizedDestination(
  profile: AuthorizationProfile | null,
  requestedPath?: string | null,
) {
  const candidate = requestedPath
    ? getSafeNextPath(requestedPath, "")
    : "";
  const pathname = candidate.split("?", 1)[0];

  // Students keep access to their own account and notification inbox while
  // marketplace access is restricted. Mutations recheck active status, and
  // linked marketplace resources retain their normal authorization checks.
  if (profile && (matchesRouteRoot(pathname, "/notifications") || matchesRouteRoot(pathname, "/profile"))) {
    return candidate;
  }

  if (!profile || profile.account_status !== "active") {
    return "/account-status";
  }

  if (profile.role === "admin") {
    return candidate &&
      (matchesRouteRoot(pathname, "/admin") ||
        matchesRouteRoot(pathname, "/profile"))
      ? candidate
      : "/admin/verifications";
  }

  if (profile.verification_status === "pending" &&
      (pathname === "/marketplace" || /^\/listing\/[^/]+$/.test(pathname))) {
    return candidate;
  }

  if (profile.verification_status !== "verified") {
    return candidate &&
      (matchesRouteRoot(pathname, "/profile") ||
        matchesRouteRoot(pathname, "/verification"))
      ? candidate
      : "/verification";
  }

  return candidate && !matchesRouteRoot(pathname, "/admin")
    ? candidate
    : "/marketplace";
}

export const getCurrentAccessContext = cache(async () => {
  const auth = await getValidatedUser();

  if (!auth.user) {
    return {
      ...auth,
      profile: null,
      profileIssue: null as ProfileAccessIssue | null,
    };
  }

  try {
    const { data, error } = await auth.supabase
      .from("profiles")
      .select("role, verification_status, account_status")
      .eq("id", auth.user.id)
      .maybeSingle();

    if (error) {
      return {
        ...auth,
        profile: null,
        profileIssue: "unavailable" as const,
      };
    }

    const profile = parseAuthorizationProfile(data);

    return {
      ...auth,
      profile,
      profileIssue: profile
        ? null
        : data
          ? ("invalid" as const)
          : ("missing" as const),
    };
  } catch {
    return {
      ...auth,
      profile: null,
      profileIssue: "unavailable" as const,
    };
  }
});

function getLoginPath(nextPath: string, authUnavailable = false) {
  const safeNextPath = getSafeNextPath(nextPath);
  const params = new URLSearchParams({ next: safeNextPath });

  if (authUnavailable) {
    params.set("auth", "unavailable");
  }

  return `/login?${params.toString()}`;
}

function toAuthorizedContext(
  access: Awaited<ReturnType<typeof getCurrentAccessContext>>,
): AuthorizedAccessContext {
  return {
    supabase: access.supabase,
    user: access.user!,
    profile: access.profile!,
  };
}

async function hasSecondFactor(access: AuthorizedAccessContext) {
  try {
    const { data, error } = await access.supabase.auth.getClaims();
    return !error && data?.claims.sub === access.user.id && data.claims.aal === "aal2";
  } catch {
    return false;
  }
}

async function requireProfile(nextPath: string) {
  let access: Awaited<ReturnType<typeof getCurrentAccessContext>>;

  try {
    access = await getCurrentAccessContext();
  } catch (error) {
    redirect(getLoginPath(nextPath, isAuthServiceUnavailable(error)));
  }

  if (!access.user) {
    redirect(
      getLoginPath(nextPath, isAuthServiceUnavailable(access.error)),
    );
  }

  if (await hasRecoveryMarker(access.user.id)) {
    redirect("/reset-password");
  }

  if (!access.profile) {
    redirect("/account-status");
  }

  return toAuthorizedContext(access);
}

export async function requireAdminChallenge() {
  const access = await requireProfile("/admin/verifications");
  if (!isActiveAdmin(access.profile) || await hasSecondFactor(access)) {
    redirect(getAuthorizedDestination(access.profile));
  }
  return access;
}

export async function requireAuthenticatedProfile(nextPath = "/profile") {
  const access = await requireProfile(nextPath);
  if (isActiveAdmin(access.profile) && !(await hasSecondFactor(access))) redirect("/admin-security");
  return access;
}

export async function requireActiveProfile(nextPath = "/profile") {
  const access = await requireAuthenticatedProfile(nextPath);
  if (access.profile.account_status !== "active") {
    redirect("/account-status");
  }
  return access;
}

export async function requireActiveStudent(nextPath = "/verification") {
  const access = await requireActiveProfile(nextPath);

  if (access.profile.role !== "student") {
    redirect(getAuthorizedDestination(access.profile));
  }

  return access;
}

export async function requireListingReader(nextPath: string) {
  const access = await requireActiveStudent(nextPath);
  const status = access.profile.verification_status;
  if (status !== "verified" && status !== "pending") redirect("/verification");
  return { ...access, readOnly: status === "pending" };
}

export async function requireVerifiedActiveStudent(
  nextPath = "/marketplace",
) {
  const access = await requireActiveStudent(nextPath);

  if (!isVerifiedActiveStudent(access.profile)) {
    redirect("/verification");
  }

  return access;
}

export async function getActiveAdmin() {
  let access: Awaited<ReturnType<typeof getCurrentAccessContext>>;

  try {
    access = await getCurrentAccessContext();
  } catch {
    return null;
  }

  if (
    !access.user ||
    !isActiveAdmin(access.profile) ||
    (await hasRecoveryMarker(access.user.id))
  ) {
    return null;
  }

  const admin = toAuthorizedContext(access);
  return await hasSecondFactor(admin) ? admin : null;
}

export async function requireActiveAdmin(nextPath = "/admin/verifications") {
  const access = await requireActiveProfile(nextPath);

  if (!isActiveAdmin(access.profile)) {
    redirect(getAuthorizedDestination(access.profile));
  }

  return access;
}

export async function redirectAuthenticatedUser() {
  let access: Awaited<ReturnType<typeof getCurrentAccessContext>>;

  try {
    access = await getCurrentAccessContext();
  } catch {
    // A temporary Auth outage should not make public auth pages fail.
    return;
  }

  if (!access.user) {
    return;
  }

  if (await hasRecoveryMarker(access.user.id)) {
    redirect("/reset-password");
  }

  redirect(getAuthorizedDestination(access.profile));
}
