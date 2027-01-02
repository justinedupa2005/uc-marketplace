# School ID retention and deletion

Approved for synthetic rehearsals only. Hosted automatic deletion is off.
The private student-verifications bucket allows the owner and active
administrators with a second factor to read an ID through the app.
Keep service credentials outside the app. Never include images in support tickets.

| Case | Operating target |
| --- | --- |
| Approved or rejected | Due 7 days after review, allow one daily cleanup cycle |
| Pending | Flag after 7 days for a person to review. Never purge automatically |
| Unsubmitted upload | Due after 24 hours |
| Early request for a reviewed image | Due on next run unless held |
| Specific appeal, investigation or legal duty | Record a reason, review date and release when resolved |
| Encrypted recovery copies | Target 7 days from capture. Expiry unverified |

Keep the review decision and submitted identity details while the account is open.
Deleting the image preserves the badge. New submissions and registrations record
the submitted policy version and server time privately. No backfill. A receipt
records a declaration and cannot establish parental permission.

For an under-18 request, pause approval. Ask the guardian to review the notice
with the student. Handle confirmation privately through support, without ID
attachments. Record the case reference, decision and date. If the relationship
cannot be confirmed, leave access restricted. Use only fictional data until the
privacy contact has reviewed the process.

## How deletion works

`scripts/privacy/school-ids.mjs` runs on the operator machine with the service
key. The key never enters the web app. For each due image the job:

1. claims it in the database, which rechecks the rule under a lock;
2. removes the file through the Storage API, because
   [deleting it in SQL leaves the file behind](https://supabase.com/docs/guides/storage/management/delete-objects);
3. confirms Storage no longer lists it, then records the time.

An interrupted run is finished by the next one. Output has counts only. The
job refuses production until `approved`, `productionEnabled` and `backupExpiryVerified` are all true.

```sh
npm run privacy:school-ids -- plan
npm run privacy:school-ids -- purge
npm run privacy:school-ids -- hold <verification id> CASE-2027-001
npm run privacy:school-ids -- erase <verification id> REQ-2027-001
npm run privacy:school-ids -- release <verification id>
```

Set `PRIVACY_ENV`, `PRIVACY_PROJECT_REF` and `PRIVACY_SERVICE_ROLE_KEY`
privately. Everything except `plan` also needs
`PRIVACY_CONFIRM=<project ref>:<command>`. Use case numbers as references,
never names or student numbers.

## Rehearse on staging

Synthetic accounts only. Steps 2 and 5 change staging and need the owner's
go-ahead.

1. `npm run staging:audit` then `npm run staging:plan`. Check for drift.
2. Back up and test a restore before applying the reviewed migration.
3. Coordinate the migration and app deployment. The ID submission RPC now requires
   a third argument for the policy version. Pause submissions during rollout and
   have students reload any open forms. Check generated types before reopening.
4. Run `plan`. Note the `stored`, `due` and `held` counts.
5. Use a newly created disposable verified fixture with a sample ID. Find its
   verification id in the admin review page address.
   - `hold` it with `REHEARSAL-1`, then run
     `purge --verification=<id> --days=0`. Expect `deleted: 0`.
   - `release` it and run the same purge. Expect `deleted: 1`.
   - Run it once more. Expect `deleted: 0`.
6. Check the result:
   - Administrator: the review page shows the deletion date and the review
     record. The `/document` address returns 410.
   - Owner: a direct Storage download fails. The account status is unchanged.
   - Another student: a direct Storage download is still refused.
   - Supabase dashboard: the file is gone from the bucket.
7. `npm run staging:verify`, then a staging backup and restore. Do not purge the
   seller and buyer images: the restore check needs one verified active
   student who still has an ID image.
8. Restore a snapshot from before step 5 into isolation and confirm that the
   deleted image is back in it. This is the exposure that backup expiry ends.

Zero-day runs are refused outside staging and without a single `--verification`.
Closed accounts and abandoned uploads are covered by the database checks, not
by this staging rehearsal.

## Before production

1. Have the 7-day period and the notice confirmed by the school privacy contact.
2. Verify expiry in the recovery vault, exported ZIPs, Drive copies, trash,
   versions and provider backups. Confirm a recent independent restore still
   works. Obtain explicit approval before pruning. Record the date and evidence
   before setting backupExpiryVerified. Never delete the sole good recovery copy.
3. Give the daily job a schedule, after the daily backup. A laptop task fits the
   current setup. A hosted scheduler would not depend on the laptop being on.
4. Enable production only after rehearsing the daily job, aligning the public
   wording and reviewing the production gate tests.
5. Run `plan` first and compare `due` with what you expect. Watch `overdue`,
   `unconfirmed` and `stalePending` weekly. `overdue` should be zero.
6. After any restore to a live project, run `purge` before reopening traffic.
   Expired images become due again on their own. Reapply `hold` and `erase`
   instructions made after that snapshot from the request log.
