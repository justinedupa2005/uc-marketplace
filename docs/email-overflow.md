# Account emails: free launch, paid later

Status: drafted and tested locally on 23 December 2026. Not deployed. The owner
chose no spending for the first public launch, so paid sending is off. The
daily numbers are guesses.

## Free launch

Supabase Auth hands each account email (sign-up, password reset, email change,
reauthentication) to the `send-auth-email` Edge Function. It counts the email
and sends it through Brevo's free plan, which allows 300 a day.

| Emails in any 24 hours | What happens |
| --- | --- |
| Up to 230 | Everything works normally. The owner is told at 184 (80%). |
| 230 reached | New sign-ups pause and the owner is told. |
| 230 to 280 | Kept for password resets, resends and other account emails. |
| 280 to 300 | Kept for alerts to the owner. |
| Beyond that | Brevo holds the email until its allowance renews. Codes last 15 minutes, so it may arrive expired. The owner is told. |

While sign-ups are paused, the register form says: "Today's sign-up places are
full. Your details are fine and no account was created. Please come back and
register tomorrow." Places reopen gradually as earlier emails pass 24 hours.
Students who already confirmed can still log in, which needs no email.

Pausing is kinder than accepting the sign-up. Otherwise the student would get an
account they cannot open and, the next day, a code that has already expired.
Making codes last a day was rejected because the same setting also controls
password resets.

The owner gets each kind of alert at most once a day. The database records only
a route, count and time, never an address or code.

## Without a domain you own

The free launch can:

- accept about 230 new students a day, fewer if many need resends or resets;
- send confirmation and password emails with no card or purchase.

It cannot:

- **Reliably reach the inbox.** The 21 December test landed in Gmail Spam.
  [Brevo replaces a Gmail sender](https://help.brevo.com/hc/en-us/articles/14925263522578-Comply-with-Gmail-Yahoo-and-Microsoft-s-requirements-for-email-senders)
  with an address on its own domain. Students may not recognise it, and Brevo
  warns that they may mark it as spam. Some students will miss their code.
- Send from an address in the shop's name, or use Amazon SES dependably.

The "check your email" page already tells students to look in Spam. Say the same
in the launch post. A domain is the first purchase worth making later, because
it helps every student, while paid email helps only on very busy days.

## Switch on the free launch

Staging first, then production after its own approval. No AWS account is needed.

1. Apply migrations `20261223000000_enforce_abuse_limits.sql` and
   `20261223010000_add_email_overflow.sql`.
2. In Supabase **Edge Functions > Secrets**, set `APP_ORIGIN`, `EMAIL_SENDER`
   (the sender already verified in Brevo), `OWNER_ALERT_EMAIL`, `BREVO_API_KEY`
   and `SEND_EMAIL_HOOK_SECRET`. The Brevo key is an API key, not the SMTP
   password. Supabase generates the hook secret in step 4. Never put these in
   Vercel. Leave the `SES_` names unset.
3. Deploy `supabase/functions/send-auth-email`.
   The function always sends an eight-digit code, never an account link, because
   Brevo rewrites links to its own tracking address. Set
   `EMAIL_CONFIRMATION_MODE=code` in Vercel and redeploy before turning on the
   hook. Otherwise the pages tell students to look for a link nobody receives.
   In **Authentication > Sign In / Providers > Email**, set the email OTP
   expiration to 900 seconds. `auth:configure` keeps a shorter saved value.
4. In **Authentication > Hooks**, add **Send Email** with the HTTPS address
   `https://<project>.supabase.co/functions/v1/send-auth-email`, and
   **Before User Created** with the Postgres function `private.limit_signups`.
   Both are needed: the first counts emails, the second pauses sign-ups.
5. In **Authentication > Rate Limits**, raise emails to 1,000 an hour, and
   sign-up and verification requests to 100 per 5 minutes. The hooks do not
   bypass these limits. `auth:configure` keeps a stricter saved value, so it
   cannot raise them for you.
6. Turn on the free [sign-up security check](abuse-limits.md#switch-it-on).
   Without it, a bot could use up the day's 230 places.
7. On staging, set `signup_emails_per_day` to 1 and register twice. Confirm the
   second attempt shows the "tomorrow" message and the owner alert arrives.
   Then set it back to 230.

To back out, turn off both hooks. Supabase returns to its saved SMTP and
templates. Run `auth:configure` first, so those templates carry codes too.

If Brevo itself is down, the student is asked to try again. There is no second
free provider in this draft.

Supabase waits five seconds for the function, including its cold start. With only
Brevo set up, the email is sent at once and counted beside it, so a slow database
cannot use up that time. Brevo gets 3.3 seconds. The function log names the step
that failed with a code only: `BREVO_TIMED_OUT`, `BREVO_UNREACHABLE`,
`PROVIDER_REFUSED`, or a `DATABASE_` code when the email was not counted. An email
that Brevo refuses still uses one of the day's places.

### Known limit: Unsubscribe

[Brevo adds an unsubscribe header](https://help.brevo.com/hc/en-us/articles/19100260472850)
to every email, and only Enterprise customers can replace it. Gmail shows it as
**Unsubscribe**. [Brevo users report](https://community.brevo.com/t/header-of-transactional-emails-with-no-unsubscribe-links-are-wrongly-still-unsubscribable/1251)
that someone who uses it stops getting codes from that sender. If a student says
no code ever arrives, look for their address in Brevo's blocked contacts.

## Turn on paid email later

**Measure the timing on staging first.** Setting the `SES_` names brings back the
sequence of counting (0.7 s) and then sending (1.5 s for each provider). A cold
start ran out of time that way on 24 December 2026.

The paid route is built but does nothing while the budget is 0. After the free
280, it would use Amazon SES up to a monthly budget, and sign-ups would no
longer pause. Prices were checked on 23 December 2026.

| Option after the free emails | Price | Fit |
| --- | --- | --- |
| [Amazon SES](https://aws.amazon.com/ses/pricing/) | $0.10 to $0.16 per 1,000, no minimum | Cheapest. Built in |
| Brevo Starter | About $9 a month for 5,000 | Fixed cost even in quiet months |
| [Resend](https://resend.com/pricing.md) | $20 a month for 50,000 | Free plan has no automatic overage |

1. Buy a domain and verify it in Brevo and SES. Change `EMAIL_SENDER`.
2. [Request SES production access](https://docs.aws.amazon.com/ses/latest/dg/request-production-access.html).
   AWS says its first reply takes up to 96 hours. Set an AWS Budgets alert.
3. Set `SES_REGION`, `SES_ACCESS_KEY_ID` and `SES_SECRET_ACCESS_KEY`.
4. Only then set a budget. Doing this before step 3 reopens sign-ups with
   nowhere to send the extra emails.

```sql
update private.email_overflow_settings set monthly_budget_usd = 5;
```

Set it back to 0 to stop paying. The count excludes owner alerts, tax and other
AWS charges. When a budget runs out, sign-ups continue but emails wait in
Brevo's queue.

This function uses its own copy of the email templates. After editing a file in
`supabase/templates`, copy it to `templates.ts`; a test fails if they differ.
