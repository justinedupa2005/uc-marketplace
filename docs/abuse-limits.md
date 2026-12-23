# Abuse limits

Status: written and tested locally on 23 December 2026. Not applied to staging
or production. Every number is a starting guess, not measured student traffic.

## What is enforced

Browsers talk to the Supabase Data API, Storage and Auth directly. The limits
therefore live in PostgreSQL and Supabase Auth, where skipping the web app does
not skip the limit.

| Limit | Starting guess | Counted per | Who might notice |
| --- | --- | --- | --- |
| Sign-ups | 230 a day while email is free, and 500 an hour | Whole project | On a busy launch day, later students are asked to return tomorrow. |
| Messages | 20 a minute and 200 an hour | Sender | Someone sending many one-word messages, or a very busy seller |
| Reports | 10 an hour and 20 a day | Reporter, listings and students together | Unlikely |
| Listing photos | 50 an hour and 100 a day | Student | Someone listing more than 10 items with 5 photos each in an hour |
| School ID images | 5 a day | Student | Someone whose upload succeeds but whose submission keeps failing |
| Profile photos | 10 a day | Student | Unlikely |

- **Sign-ups.** The daily number follows the
  [free email allowance](email-overflow.md) and disappears once a paid email
  budget is set. The hourly number only stops floods. Neither is per network: a campus shares addresses, and
  sign-ups made through the app reach Supabase from the web host's address.
- **Sign-up security check.** A Cloudflare Turnstile check makes automated
  sign-ups costly. Without it, a flood could use up the day's free sign-ups.
- **Messages.** The count covers all of a sender's conversations.
- **Reports.** Repeating an active report returns the existing case and is free.
- **Uploads.** Deleting a file gives nothing back. At 5 MiB each, 100 listing
  photos is about 500 MiB a day from one student. These are rate limits, not a
  cap on what a student may keep in storage.

`private.abuse_events` keeps an action name, account ID and time. It holds no
message text, report target, file name, email or IP address. A student's entries
older than 24 hours are removed at their next counted action of the same kind.

## Switch it on

Do staging first, then repeat for production after its own approval.

1. Apply migration `20261223000000_enforce_abuse_limits.sql` through the normal
   reviewed process. Message, report and upload limits start immediately.
2. After the migration, open Supabase **Authentication > Hooks**, add
   **Before User Created**, choose Postgres, schema `private`, function
   `limit_signups`. Enabling it before the migration would block every sign-up.
   Apply `20261223010000_add_email_overflow.sql` as well; it adds the daily pause.
3. Create a Turnstile widget in Cloudflare for the app's domain. Set
   `NEXT_PUBLIC_TURNSTILE_SITE_KEY` in Vercel and deploy. Confirm the check
   appears on register, login, forgot password, resend and change password.
4. Only then turn on CAPTCHA in Supabase **Authentication > Bot and Abuse
   Protection** with the Turnstile secret key. It covers login and recovery as
   well as sign-up, so turning it on before step 3 locks everyone out of login.
5. Run `npm run auth:plan` for the environment. `signupLimitHookEnabled` and
   `captchaEnabled` should both be `true`.

The privacy notice at `/policies` names Cloudflare and Brevo. The staging
and QA runners sign in without a browser and cannot pass a CAPTCHA, so keep it
off in staging while they run.

To back out, turn off CAPTCHA before removing the site key, and turn off the
hook before removing its function.

## Change a number

Run a reviewed statement. It applies to the next request.

```sql
update private.abuse_limits set max_events = 40
where action = 'message' and window_seconds = 60;
```

## Known gaps

- Opening many conversations is not limited, only the messages sent in them.
- A determined person with many verified accounts gets one allowance per account.
- Storage's real upload path, the Auth hook and Turnstile were checked against
  Supabase's published source and local stand-ins, not a running Supabase
  project. Confirm all three on staging, including one refused photo upload.
