# Account deletion

Automatic production deletion is disabled. Students can submit and cancel a
request from **Profile > Delete Account**. The cancellation period is 14 days.
Target completion within 30 days when active. Review open requests daily.
Use the registered inbox to verify a support request. Never ask for passwords,
codes or ID photos. Acknowledge the case privately and explain any delay.
After confirming removal from Auth, Storage and the application, reply in the
existing support thread with the completion date and any records still retained.
Do not keep a separate contact list. These replies are manual.

## What happens to the data

| Data | Result |
| --- | --- |
| Name, email, password, student number, course, year level | Cleared |
| Avatar, listing photos, school ID image | Deleted through Storage |
| Review record, consent receipts, favorites, notifications, draft listings | Deleted |
| Other listings | Taken down, description replaced |
| Messages sent, past reservations, reports, moderation history | Account name cleared. Free text may still identify someone |
| Encrypted recovery copies | Expiry is unverified. Reapply deletions after restore |

The account row stays because other students' records point at it. Supabase Auth
calls this a soft delete. The same email and student number can register again.

## Requests that wait for a person

The job skips and counts these as `blocked`:

- an open reservation (students are also told this when they ask);
- a pending or reviewing report about the student or their listings;
- a hold on their school ID image;
- a suspended or disabled account. These students see the contact address instead.

## Running the job

It runs on the operator machine with the service key, like
[school ID retention](school-id-retention.md). Output has counts only.

```sh
npm run privacy:accounts -- plan
npm run privacy:accounts -- purge
```

Set `PRIVACY_ENV`, `PRIVACY_PROJECT_REF` and `PRIVACY_SERVICE_ROLE_KEY`
privately. `purge` also needs `PRIVACY_CONFIRM=<project ref>:purge`. For a
staging rehearsal, use `purge --user=<id> --days=0` on a synthetic account.
An interrupted run is finished by the next one. Watch `overdue` and `blocked`.

After restoring a backup to a live project, check for students who were deleted
after that snapshot and delete them again before reopening traffic.

## Before production

1. Apply `20261227000000_add_account_deletion.sql` before deploying the app. If
   the app comes first, only the Delete Account page is unavailable.
2. Rehearse one request, cancellation and deletion on staging.
3. Set `productionEnabled` to true, with its test, in the same release that
   removes the pre-launch wording.
