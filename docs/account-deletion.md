# Account deletion

Status: tested locally against real Supabase Auth and Storage on 27 December
2026. Not applied to staging or production. `productionEnabled` is false.

Students open **Profile > Delete Account**, tick a box and confirm. They can
cancel for 14 days. The policies page promises completion within 30 days, so
the job must run at least weekly once the site is public. Nothing deletes an
account unless it runs. Periods live in `config/account-deletion.json`, which
the job, the page and the policy all read.

## What happens to the data

| Data | Result |
| --- | --- |
| Name, email, password, student number, course, year level | Cleared |
| Avatar, listing photos, school ID image | Deleted through Storage |
| Review record, favorites, notifications, draft listings | Deleted |
| Other listings | Taken down, description replaced |
| Messages sent, past reservations, reports, moderation history | Kept without a name |
| Encrypted recovery copies | Follow the vault's own expiry |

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
