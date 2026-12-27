# Free public launch: steps in order

Written 23 December 2026 for a launch on free plans only. Nothing here has been
run on staging or production. **Needed** means before you post the site
publicly. **Can wait** means soon after.

## A. Apply the change

1. **Needed.** In a clean checkout, on a new branch, run
   `git apply --check launch.patch`, then `git apply launch.patch`. If the check
   fails on every file, add `--ignore-whitespace` to both (line endings differ).
2. **Needed.** Run `npm.cmd run check` and `npm.cmd run test:db`. Expect 23
   migrations and 630 database checks with none failed. Open a pull request into
   `staging` and wait for CI on the merged commit.

## B. Try it on staging

3. **Needed.** Run `npm.cmd run staging:plan`. Expect 3 pending migrations and no
   drift. Then run `staging:migrate`, `staging:audit` and `db:types:check`.
   Migrate before deploying, because the new pages read a new column.
4. **Needed.** Set up free email as in [email overflow](email-overflow.md#switch-on-the-free-launch):
   secrets, `send-auth-email` function, both hooks and rate limits. Set
   `EMAIL_CONFIRMATION_MODE` to `code` in the staging Vercel project before the
   step 5 deploy, because the function sends codes, not links. Set the email OTP
   expiration to 900 seconds. Run
   `npm.cmd run auth:plan -- staging`, then `auth:configure` to apply the new name.
5. **Needed.** Create a free Cloudflare Turnstile widget for both site addresses.
   Set `NEXT_PUBLIC_TURNSTILE_SITE_KEY` in Vercel for both Production and Preview,
   as a readable value and not a Sensitive one, deploy staging, confirm the
   check appears, and only then turn on CAPTCHA in Supabase. The other order
   locks everyone out of login.
6. **Needed.** Staging sign-ups are normally off. Turn them on for this test and
   off again afterwards. Check with test accounts:
   - register, confirm and reset a password from a real inbox. Codes last
     15 minutes;
   - the emails hold a code and no link to the site. Brevo rewrote staging links
     on 20 and 25 December, and a tracking address must not carry a login link;
   - the "come back tomorrow" message, using the one-a-day test in the email guide;
   - one refused photo upload, one report and one chat;
   - the [school ID rehearsal](school-id-retention.md#rehearse-on-staging).

   The automated staging runners cannot pass CAPTCHA. Turn it off while they run.

## C. Decide before opening

7. **Needed.** Ask Vercel support in writing whether a free student marketplace,
   with no fees, ads or paid placement, may use Hobby. The
   [terms](https://vercel.com/legal/terms) allow only personal or non-commercial
   use and let Vercel remove a Hobby site without notice. Students earn money
   from their sales, so do not assume the answer is yes.
8. **Needed.** Have the school privacy contact confirm the notice at `/policies`
   and the 30 days for school IDs.
9. **Needed.** Make the laptop recovery vault delete snapshots after 7 days. The
   ID notice promises this, and that vault's scripts are not in this repository.
10. **Needed.** After 7, 8 and 9, make one small wording change: remove "Pre-launch
    draft" and "Do not upload a real ID during testing", and set both flags in
    `config/school-id-retention.json` and `productionEnabled` in
    `config/account-deletion.json` to `true` with their tests. Until then the
    site tells students not to use it. This patch leaves that wording in place.

## D. Go live

11. **Needed.** Take a fresh production backup and confirm that it restores. The
    free Supabase plan includes no automatic backups.
12. **Needed.** On production, preview the 3 migrations with
    `npx.cmd supabase db push --dry-run --linked`, after checking which project is
    linked. Apply them, then repeat step 4 and step 5 for production, in that order.
13. **Needed.** Deploy the approved commit with `UC_APPROVED_RELEASE_SHA` set, as in
    [production release approval](deployment-environment.md#production-release-approval).
    Test register, confirm, login and reset while the site is still protected.
14. **Needed.** Turn off Vercel deployment protection for production only. Post the
    link, and tell students to look in Spam for the confirmation email.

## E. After launch

15. **Needed within the first week.** Run `npm.cmd run privacy:school-ids -- plan`,
    then `purge`, at least weekly. Do the same with `privacy:accounts` for
    [account deletion](account-deletion.md). Nothing is deleted unless these run.
16. **Can wait.** Keep a second backup copy away from the laptop.
17. **Can wait.** Finish the phone and screen-reader checks.
18. **Can wait.** Buy a domain, the first thing worth paying for. It helps emails
    avoid Spam.

## Free limits to watch

| Service | Free limit | What happens |
| --- | --- | --- |
| Brevo | 300 emails a day | Sign-ups pause at 230 and reopen as emails pass 24 hours |
| [Supabase](https://supabase.com/pricing) | 500 MB database, 1 GB files, 5 GB transfer a month | Photos will probably reach a limit first |
| Supabase | Pauses after 1 week without activity | Open the dashboard and resume it |
| [Vercel Hobby](https://vercel.com/docs/limits/fair-use-guidelines) | 100 GB transfer, 1 million function calls a month | The site can be paused, usually for 30 days |
