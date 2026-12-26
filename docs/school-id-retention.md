# School ID retention and deletion

Status: **draft, not run on any hosted project**. The owner chose 30 days on
23 December 2026. The notice, the recovery-copy period and production use are
not approved yet, so `approved` stays false.

## What happens today

- Images sit in the private `student-verifications` bucket. The owner and any
  active administrator can read them, before and after review.
- Students cannot delete a submitted image, and nothing else deletes one.
- Deleting an account removes the review record but leaves its image behind.
- The laptop recovery vault deletes snapshots after 7 days, since 26 December
  2026. See [recoverability](prelaunch-readiness.md#5-maintain-recoverability).

## Proposed rule

| Case | Deleted |
| --- | --- |
| Approved or rejected request | 30 days after the decision |
| Request waiting for review | Never while pending. Counted as stale after 14 days |
| Upload never submitted, or account closed | Once the file is 24 hours old |
| Student asks sooner, already reviewed | At the next run |
| Appeal, investigation or legal duty | Held until released |
| Encrypted recovery copies | 7 days after the snapshot |

The review record (submitted name, student number, course, year level,
decision and date) stays while the account is open. All periods live in
`config/school-id-retention.json`. The job and the public wording both read it.

### Policy wording

The policies page shows this once `approved` is true. Until then it keeps
saying that no deletion schedule is approved.

> We keep your school ID image while your request is waiting for review and
> for 30 days after we approve or reject it, so that mistakes and appeals
> can be checked. We then delete it. The cleanup can take up to 7 more days,
> and encrypted recovery copies expire within 7 days after that. Uploads
> that were never submitted become due for deletion after 24 hours. You can
> ask us to delete a reviewed image sooner. We may keep an image longer only
> while a specific appeal, investigation or legal duty requires it. We keep
> the review record, which includes the name, student number, course and
> year level you submitted, the decision and its date, while your account is
> open.

The upload form shows: "We delete the image 30 days after your request is
approved or rejected."

### Guesses to confirm

1. **30 days** is the owner's choice. Philippine rules give no number. The
   [implementing rules](https://privacy.gov.ph/wp-content/uploads/2023/06/IRR_RA-10173-as-amended.pdf)
   say data shall not be kept longer than necessary (section 19) and that
   people must be told the storage period (section 34). It rests on a judgement
   about how late an appeal may arrive. Confirm it with the school privacy
   contact. This is not legal advice.
2. **7 days for recovery copies** copies the approved staging period. No
   production period has been approved.
3. **7 days of cleanup slack** allows for a laptop that is off or asleep.
4. **24 hours and 14 days** are operating choices, not legal ones.
5. **Keeping the review record while the account is open** needs the same
   approval. It still holds personal data, including the student number.

## How deletion works

`scripts/privacy/school-ids.mjs` runs on the operator machine with the service
key. The key never enters the web app. For each due image the job:

1. claims it in the database, which rechecks the rule under a lock;
2. removes the file through the Storage API, because
   [deleting it in SQL leaves the file behind](https://supabase.com/docs/guides/storage/management/delete-objects);
3. confirms Storage no longer lists it, then records the time.

An interrupted run is finished by the next one. Output has counts only. The
job refuses production until `approved` and `productionEnabled` are both true.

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

1. `npm run staging:audit` then `npm run staging:plan`. Expect three
   pending migrations (abuse limits, email overflow, school ID retention) and
   no drift.
2. `npm run staging:migrate`, then `npm run staging:audit` and
   `npm run db:types:check`. The types in this draft were edited by hand, so
   regenerate them if that check fails.
3. Deploy the matching application commit. Apply the migration first: the new
   pages read a column that older databases do not have.
4. Run `plan`. Note the `stored`, `due` and `held` counts.
5. Use the approved ID of `staging-suspended@example.test`. Find its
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

1. Have the 30-day period and the notice confirmed by the school privacy contact.
2. Done 26 December 2026: the production recovery vault expires snapshots after
   7 days. Its scripts are not in this repository. Its restore drill passes with
   any number of ID images, including none. A laptop that is off delays expiry,
   so watch for `BACKUP_EXPIRY_OVERDUE`.
3. Give the daily job a schedule, after the daily backup. A laptop task fits the
   current setup. A hosted scheduler would not depend on the laptop being on.
4. Set both flags to true in the same release, so the published wording and the
   running job change together. The test that pins them to false must change too.
5. Run `plan` first and compare `due` with what you expect. Watch `overdue`,
   `unconfirmed` and `stalePending` weekly. `overdue` should be zero.
6. After any restore to a live project, run `purge` before reopening traffic.
   Expired images become due again on their own. Reapply `hold` and `erase`
   instructions made after that snapshot from the request log.
