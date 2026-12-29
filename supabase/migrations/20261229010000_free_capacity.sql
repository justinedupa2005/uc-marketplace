begin;

-- Operator-only pause switches. Reserve the last 10% of the local free-plan budgets.
create table private.capacity_controls (
  id boolean primary key default true check (id),
  pause_signups boolean not null default false,
  pause_uploads boolean not null default false
);
insert into private.capacity_controls default values;
revoke all on private.capacity_controls from public, anon, authenticated;

create or replace function private.limit_storage_upload()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_action text := case new.bucket_id
    when 'listing-images' then 'listing_photo'
    when 'student-verifications' then 'school_id'
    when 'avatars' then 'avatar'
  end;
  v_owner_id uuid;
begin
  if v_action is null
    or coalesce(new.owner_id, '') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
  then return null; end if;
  perform pg_advisory_xact_lock(hashtextextended('capacity:upload', 0));
  if not exists (select 1 from private.capacity_controls where not pause_uploads)
    or pg_database_size(current_database()) >= 450000000
    or (select coalesce(sum(coalesce((metadata->>'size')::bigint, 5242880)),0)
        from storage.objects) >= 900000000
  then
    raise exception 'Upload limit reached. Try again later.' using errcode = '42501';
  end if;
  select id into v_owner_id from auth.users where id = new.owner_id::uuid;
  if v_owner_id is not null
    and not private.record_abuse_event(v_action, v_owner_id)
  then
    raise exception 'Upload limit reached. Try again later.' using errcode = '42501';
  end if;
  return null;
end;
$$;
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
  if not exists (select 1 from private.capacity_controls where not pause_signups)
    or pg_database_size(current_database()) >= 450000000
  then
    return jsonb_build_object('error', jsonb_build_object(
      'http_code', 429, 'message', 'Sign-up limit reached. Try again later.'));
  end if;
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

commit;
