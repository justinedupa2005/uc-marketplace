import retention from "../../../config/school-id-retention.json";

/** Public wording comes from the same file the deletion job reads. */
export function schoolIdRetentionNotice(policy: typeof retention = retention) {
  if (!policy.approved) {
    return {
      form: "Submitted images can remain after review.",
      policy: "Submitted IDs can remain after a review. There is no approved automatic deletion schedule yet. Encrypted recovery copies can retain earlier records.",
    };
  }
  const { retentionDays, cleanupGraceDays, abandonedUploadHours, backupExpiryDays } = policy;
  return {
    form: `We delete the image ${retentionDays} days after your request is approved or rejected.`,
    policy: `We keep your school ID image while your request is waiting for review and for ${retentionDays} days after we approve or reject it, so that mistakes and appeals can be checked. We then delete it. The cleanup can take up to ${cleanupGraceDays} more days, and encrypted recovery copies expire within ${backupExpiryDays} days after that. Uploads that were never submitted become due for deletion after ${abandonedUploadHours} hours. You can ask us to delete a reviewed image sooner. We may keep an image longer only while a specific appeal, investigation or legal duty requires it. We keep the review record, which includes the name, student number, course and year level you submitted, the decision and its date, while your account is open.`,
  };
}
