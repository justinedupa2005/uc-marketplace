-- Count account emails and keep them inside the free daily allowance. Counted
-- here because the free provider accepts messages over its limit and silently
-- holds them back until their links have expired. New sign-ups pause before that
-- happens. A monthly budget can later pay for overflow; it starts at zero.
-- Forward-only. Used only by the send-auth-email Edge Function.

begin;

-- One row. The owner chose no spending for launch. The counts are guesses.
create table private.email_overflow_settings (
  id boolean primary key default true check (id),
  -- Brevo's free plan allows 300 a day. Keep some for operational alerts.
  free_emails_per_day integer not null default 280 check (free_emails_per_day >= 0),
  -- With no budget, sign-ups pause here. The rest is for password resets and resends.
  signup_emails_per_day integer not null default 230 check (signup_emails_per_day >= 0),
  -- Zero turns paid sending off.
  monthly_budget_usd numeric(8, 2) not null default 0 check (monthly_budget_usd >= 0),
  paid_usd_per_1000 numeric(8, 4) not null default 0.16 check (paid_usd_per_1000 > 0)
);
insert into private.email_overflow_settings default values;

-- No recipients, subjects, links or account IDs.
create table private.email_sends (
  id bigint generated always as identity primary key,
  route text not null check (route in ('free', 'paid', 'delayed')),
  emails smallint not null check (emails between 1 and 2),
  occurred_at timestamptz not null default clock_timestamp()
);
create index email_sends_occurred_idx on private.email_sends (occurred_at);

create table private.email_alerts (
  kind text not null check (kind in (
    'signups_almost_full', 'signups_paused', 'free_all_used',
    'free_used_up', 'budget_80', 'budget_reached', 'free_failed', 'paid_failed'
  )),
  day date not null,
  primary key (kind, day)
);

alter table private.email_overflow_settings enable row level security;
alter table private.email_sends enable row level security;
alter table private.email_alerts enable row level security;
revoke all on table private.email_overflow_settings, private.email_sends,
  private.email_alerts from public, anon, authenticated;

-- True for the first caller each day, so the owner gets one email per problem.
create function public.claim_email_alert(p_kind text)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  insert into private.email_alerts (kind, day)
  values (p_kind, (now() at time zone 'Asia/Manila')::date)
  on conflict do nothing;
  return found;
end;
$$;

-- Returns {"route": "free" | "paid" | "delayed", "alert": kind or null}.
-- "delayed" means nothing free or paid is left: the free provider holds the
-- message and delivers it when its allowance renews. The student sees no error.
create function public.reserve_auth_email(p_emails integer default 1, p_free_failed boolean default false)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_settings private.email_overflow_settings%rowtype;
  v_free_used integer;
  v_paid_used integer;
  v_paid_limit integer;
  v_route text;
  v_alert text;
begin
  if p_emails is null or p_emails not between 1 and 2 then
    raise exception 'Reserve one or two emails.' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('auth-email', 0));
  select * into strict v_settings from private.email_overflow_settings;

  -- A rolling day can never exceed the provider's day, whatever its time zone.
  -- Held messages use up the allowance of the day they are released.
  select coalesce(sum(emails), 0) into v_free_used from private.email_sends
  where route in ('free', 'delayed') and occurred_at > clock_timestamp() - interval '24 hours';
  -- Providers bill calendar months in UTC.
  select coalesce(sum(emails), 0) into v_paid_used from private.email_sends
  where route = 'paid'
    and occurred_at >= date_trunc('month', now() at time zone 'UTC') at time zone 'UTC';
  v_paid_limit := least(
    floor(v_settings.monthly_budget_usd * 1000 / v_settings.paid_usd_per_1000), 2000000000
  );

  if not coalesce(p_free_failed, false)
    and v_free_used + p_emails <= v_settings.free_emails_per_day
  then
    v_route := 'free';
    if v_paid_limit = 0 then
      v_alert := case
        when v_free_used + p_emails >= v_settings.signup_emails_per_day then 'signups_paused'
        when v_free_used + p_emails >= v_settings.signup_emails_per_day * 0.8 then 'signups_almost_full'
      end;
    end if;
  elsif v_paid_used + p_emails <= v_paid_limit then
    v_route := 'paid';
    v_alert := case
      when v_paid_used + p_emails >= v_paid_limit * 0.8 then 'budget_80'
      when coalesce(p_free_failed, false) then 'free_failed'
      else 'free_used_up'
    end;
  else
    v_route := 'delayed';
    v_alert := case
      when v_paid_limit > 0 then 'budget_reached'
      when coalesce(p_free_failed, false) then null
      else 'free_all_used'
    end;
  end if;

  insert into private.email_sends (route, emails) values (v_route, p_emails);
  delete from private.email_sends where occurred_at < now() - interval '62 days';
  if v_alert is not null and not public.claim_email_alert(v_alert) then
    v_alert := null;
  end if;
  return jsonb_build_object('route', v_route, 'alert', v_alert);
end;
$$;

-- Supabase Auth's Before User Created hook. Replaces the version that only
-- stopped floods: with no budget it also refuses a sign-up whose confirmation
-- email could not be sent today. No account is made, so the student can simply
-- return, instead of holding an account and a link that arrives expired.
create or replace function private.limit_signups(event jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_settings private.email_overflow_settings%rowtype;
  v_since timestamptz;
begin
  -- One sign-up at a time, so a rush cannot pass the last free place together.
  perform pg_advisory_xact_lock(hashtextextended('abuse:signup:all', 0));
  select * into strict v_settings from private.email_overflow_settings;
  v_since := clock_timestamp() - interval '24 hours';
  -- Auth sends the email after this hook, so count accepted sign-ups as well.
  if v_settings.monthly_budget_usd = 0 and greatest(
    (select coalesce(sum(emails), 0) from private.email_sends where occurred_at > v_since),
    (select count(*) from private.abuse_events where action = 'signup' and occurred_at > v_since)
  ) >= v_settings.signup_emails_per_day then
    return jsonb_build_object('error', jsonb_build_object(
      'http_code', 429,
      'message', 'Daily sign-up places are full. Try again tomorrow.'
    ));
  end if;
  if private.record_abuse_event('signup', null) then
    return '{}'::jsonb;
  end if;
  return jsonb_build_object('error', jsonb_build_object(
    'http_code', 429,
    'message', 'Sign-up limit reached. Try again later.'
  ));
end;
$$;

revoke all on function public.claim_email_alert(text) from public, anon, authenticated;
revoke all on function public.reserve_auth_email(integer, boolean) from public, anon, authenticated;
grant execute on function public.claim_email_alert(text) to service_role;
grant execute on function public.reserve_auth_email(integer, boolean) to service_role;

comment on table private.email_overflow_settings is
  'Free email allowance and monthly paid budget. A budget of zero keeps every email free.';

commit;
