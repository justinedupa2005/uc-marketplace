import retention from "../../../config/school-id-retention.json";

/** Public wording comes from the same file the deletion job reads. */
export function schoolIdRetentionNotice(policy: typeof retention = retention) {
  const { retentionDays, abandonedUploadHours, stalePendingDays } = policy;
  const enabled = policy.approved && policy.productionEnabled && policy.backupExpiryVerified === true;
  return {
    form: enabled
      ? `Reviewed images become due for deletion after ${retentionDays} days.`
      : "Automatic deletion is off during testing. Images may remain after review.",
    policy: [
      enabled ? "Automatic cleanup is enabled." : "Automatic cleanup is off during testing. The following schedule is our target, not a guarantee.",
      `We flag pending cases after ${stalePendingDays} days. We keep the image during review and schedule it for deletion ${retentionDays} days after approval or rejection. Unsubmitted uploads become due after ${abandonedUploadHours} hours.`,
      "You can request earlier removal of a reviewed image. A specific appeal, investigation or legal duty can delay removal.",
      "Deleting an image does not remove a verified badge. While your account is open we keep the review decision, date, reviewer, submitted identity details and consent record.",
      "Encrypted recovery copies may contain older images and records. We cannot guarantee when every backup copy will expire.",
    ].join(" "),
  };
}
