# UC Marketplace pre-launch plan and evidence

Reviewed 23 December 2026. Keep production protected. The protected release
is `68d4b5d`. The draft notices in this branch require review and a separate
release. Older Step 9 documents describe staging and historical checkpoints.

## 1. Resolve hosting before accepting real listings

The proposed paid homepage promotion generates revenue. Treat this model as
ineligible for [Vercel Hobby](https://vercel.com/legal/terms#4-hobby-plan).
There is no payment or promotion feature in this change. Keep testing private
and non-commercial. For a real marketplace, obtain confirmation of eligibility
for the actual use or choose a compatible zero-cost host before launch.
Do not add billing or assume that switching off featured placements alone
settles eligibility for real sales.

Vercel protection covers the web deployment. It does not disable the
Supabase API. Production email registration was enabled at review time.
Decide whether to pause signups at the provider during private testing.
Do not rely on the wording of a form to enforce an enrollment restriction.

## 2. Approve the student notices

Review the privacy policy and terms at `/policies` with the responsible
operator and school privacy contact. Confirm who operates the service,
the contact person, the purpose and basis for each kind of processing,
which providers receive data, applicable student age and consent rules,
retention periods and the process for exercising rights. Confirm the
support inbox is staffed. Review the [NPC guidance on the right to be
informed](https://privacy.gov.ph/the-right-to-be-informed/). The current
draft does not establish approval or record acceptance of binding terms.

The terms cover eligibility, accurate descriptions, prohibited items,
safe exchanges, reports, suspension, disputes and appeals. Review the
rules with moderators and decide how quickly reports will be handled.
Remove test-only wording only after all release decisions are recorded.

## 3. Resolve ID retention and deletion

Production storage metadata showed a private 5 MiB verification bucket.
Policies restrict access to owners and authorized reviewers, prevent
replacement and protect submitted documents from ordinary deletion.
An unsubmitted object may be removed after a confirmed rejection. An
ambiguous upload outcome needs reconciliation before cleanup.

A draft rule, deletion job and rehearsal are in
[school ID retention](school-id-retention.md).

**Open decision.** No production retention period has been approved.
Do not accept real IDs or assume account closure or rejection deletes
the image. Include existing images, abandoned uploads, appeals, legal
holds, database metadata and encrypted recovery copies in the decision.

1. Verify the requester through their registered account. Never request an
   ID by email. Record the request reference and responsible reviewer.
2. Confirm ownership, review status and any hold. Prepare a private list
   of exact object versions and related records. Obtain deletion approval.
3. Rehearse with synthetic data on staging. Design a privileged job to
   reconcile the references and delete approved files through Storage.
   Check access as owner, reviewer and unrelated user after deletion.
4. Apply an approved backup expiry policy and reconcile deletions after
   restoration before reopening traffic. Record the outcome without ID
   images or storage links. No production purge is enabled.

## 4. Rehearse moderation

The focused Playwright staging run on the protected release passed 93
browser checks with seven temporary accounts. It covered non-admin redirects,
rejection and resubmission, approval, cross-account file denial, buyer
reports, listing-report confidentiality, admin resolution and dismissal,
listing removal, suspension of an active session and reactivation.
The admin listing screen was visually inspected. The test runner confirmed
fixture cleanup and revoked temporary access. This was a browser rehearsal
with synthetic data. Have the designated moderators practice the steps in
[the moderation checklist](reporting-moderation.md#acceptance-checks-before-launch)
before handling live appeals.

## 5. Maintain recoverability

Windows task `UCMarketplace-Production-backup` runs daily at 08:00 local
time on the operator laptop. It uses Docker Desktop, the Windows credential
store, a TLS-verified read-only dump session and an encrypted local restic
vault. It inventories the objects before and after capture. Only a successful
integrity check and isolated restore updates `verified.json`. The drill
checks database counts, object metadata and hashes. It does not provision
Supabase roles, settings, SMTP or restore live file service access.

Local files are under `%LOCALAPPDATA%\UCMarketplace\production-recovery`.
The Windows task invokes `watch.py backup`. This checks Docker Desktop,
starts it if needed, then calls `daily.py`. Both a direct run and a
Task Scheduler run passed capture, integrity checking and isolated restore.
Read `RECOVERY.txt` for prerequisites. To repeat a drill for a daily
snapshot run the following from the operator account with Docker running.

```powershell
$root = Join-Path $env:LOCALAPPDATA 'UCMarketplace\production-recovery'
$receipt = Get-Content "$root\verified.json" -Raw | ConvertFrom-Json
python -I "$root\daily.py" $receipt.snapshot
```

The laptop is a single point of failure. Plan a second separately secured
copy and credential recovery before accepting real student data.

Snapshots expire after 7 days, approved by the owner on 26 December 2026.
After each daily capture, `watch.py backup` runs `expire.py apply`. It deletes
every snapshot that would pass 7 days before the next daily run and removes the
bytes from the vault. It runs even when the capture failed. It never deletes the
snapshot in `verified.json`. If that one is too old it stays and the task reports
`BACKUP_EXPIRY_HELD`, so a long gap in good backups needs fixing the same day.
The monitor reports `BACKUP_EXPIRY_OVERDUE` when any snapshot is over 8 days
old. A laptop that is off deletes nothing until it is on again. Run
`python -I "$root\expire.py" plan` to see what is due without deleting.

Review disk space, provider transfer limits and
backup size weekly. The local job stops above 150 MiB of stored files,
above 1,000 files or below 2 GiB free disk. These are operator safeguards,
not provider quotas. Failed checks require investigation.

## 6. Respond to alerts

Windows task `UCMarketplace-Production-monitor` samples a 15-minute window
every 15 minutes using `watch.py monitor`. Windows accepted an explicit
test notification. The scheduled check returned no incidents. Inspect
`monitor.json` and `backup.json` in the same folder.
Check Windows Task Scheduler history and last run time if a file stops
updating. Both tasks need the laptop awake, signed in and connected.
Desktop alerts cannot warn about a powered-off laptop. Repeated identical
alerts are limited to once per hour.

Review the verified backup age (alert at 36 hours), database pressure,
slow queries, service failures, authentication failures, deployment identity,
access protection, temporary access and Vercel runtime and request logs.
Keep the pinned Vercel CLI available under the workspace's ignored QA
tools. Renew provider logins interactively when needed. Update the expected
deployment and protection state only after authorized changes. Do not
silence missing telemetry. During an incident keep public traffic closed,
preserve minimal evidence, stop affected writes and rehearse any recovery
in isolation. Never restore over production as a diagnostic step.

## 7. Review abuse before onboarding

| Area | Current controls | Remaining risk |
| --- | --- | --- |
| Registration | Email confirmation, 30 email sends per hour, 60-second SMTP frequency setting | CAPTCHA disabled. Registration bursts can exhaust delivery capacity. |
| Uploads | Verification status and ownership checks, 5 MiB per ID or listing image, five images per listing | Repeated and abandoned uploads can consume storage. |
| Chat | Verified active student, conversation access, 2,000-character message limit | Repeated short messages can still flood a recipient. |
| Reports | One active report per reporter and target, restricted review | Many different targets can still be reported. |

Local review alerts start at 10 registrations overall, 20 retained uploads
per owner, 60 messages per sender or five reports per reporter in 15 minutes.
These initial thresholds are for triage. They do not reject requests.
Server-enforced limits are written but not yet applied to staging or
production. See [abuse limits](abuse-limits.md) for values and rollout, and
[email overflow](email-overflow.md) for launch-day sign-up emails.
Review legitimate bursts before intervening. Deleted uploads and failed
attempts may be absent. Test server-enforced limits with concurrent clients
and direct API calls on isolated fixtures before wider onboarding. Ensure
normal retries, shared campus networks and genuine reporting still work.

## 8. Final decision

Recheck the exact reviewed commit in CI and protected staging, test the
notices and updated controls, verify recovery and alert receipts, and run
protected production smoke checks again. Require explicit owner approval
before changing public access. Keep staging and previews protected.
