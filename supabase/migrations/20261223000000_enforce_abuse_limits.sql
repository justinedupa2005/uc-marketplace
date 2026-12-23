-- Enforce abuse limits inside PostgreSQL. Browsers call the Data API, Storage
-- and Auth directly, so a limit in the web app alone could be skipped.
-- Forward-only: existing RPCs, policies, grants and student rows are unchanged.

begin;

-- Each row is one limit. Operators may tune max_events with a reviewed UPDATE;
-- no deployment is needed. Every number below is a starting guess, not a value
-- measured from student traffic. Windows are capped at the 24-hour ledger.
create table private.abuse_limits (
  action text not null check (action in (
    'signup', 'message', 'report', 'listing_photo', 'school_id', 'avatar'
  )),
  window_seconds integer not null check (window_seconds between 1 and 86400),
  max_events integer not null check (max_events > 0),
  primary key (action, window_seconds)
);

insert into private.abuse_limits (action, window_seconds, max_events) values
  ('signup', 3600, 500),
  ('message', 60, 20),
  ('message', 3600, 200),
  ('report', 3600, 10),
  ('report', 86400, 20),
  ('listing_photo', 3600, 50),
  ('listing_photo', 86400, 100),
  ('school_id', 86400, 5),
  ('avatar', 86400, 10);

-- Timestamps only: no message text, report targets, file names, emails or IPs.
-- Counting source rows instead would let delete-and-reupload escape the limit.
create table private.abuse_events (
  id bigint generated always as identity primary key,
  action text not null,
  -- Null only for sign-ups, which are counted for the whole project.
  user_id uuid references auth.users(id) on delete cascade,
  occurred_at timestamptz not null default clock_timestamp()
);
create index abuse_events_action_user_occurred_idx
  on private.abuse_events (action, user_id, occurred_at);

alter table private.abuse_limits enable row level security;
alter table private.abuse_events enable row level security;
revoke all on table private.abuse_limits, private.abuse_events
  from public, anon, authenticated;

create function private.record_abuse_event(p_action text, p_user_id uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_now timestamptz;
begin
  -- One caller at a time per action and student. Each later statement takes a
  -- fresh snapshot, so parallel requests cannot all see the same free slot.
  perform pg_advisory_xact_lock(
    hashtextextended('abuse:' || p_action || ':' || coalesce(p_user_id::text, 'all'), 0)
  );
  v_now := clock_timestamp();

  if exists (
    select 1 from private.abuse_limits as abuse_limit
    where abuse_limit.action = p_action
      and (
        select count(*) from private.abuse_events as event
        where event.action = p_action
          and event.user_id is not distinct from p_user_id
          and event.occurred_at > v_now - make_interval(secs => abuse_limit.window_seconds)
      ) >= abuse_limit.max_events
  ) then
    return false;
  end if;

  delete from private.abuse_events
  where action = p_action
    and user_id is not distinct from p_user_id
    and occurred_at <= v_now - interval '24 hours';
  insert into private.abuse_events (action, user_id, occurred_at)
  values (p_action, p_user_id, v_now);
  return true;
end;
$$;

-- AFTER INSERT sees only rows that were really added. A repeated report that
-- resolves to the reporter's existing active report is therefore never counted.
-- Trusted SQL without a signed-in student (seeds, restores) is not limited.
create function private.limit_message_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null
    and not private.record_abuse_event('message', new.sender_id)
  then
    raise exception 'Message limit reached. Try again later.' using errcode = 'PT429';
  end if;
  return null;
end;
$$;
create trigger messages_05_limit_abuse
after insert on public.messages
for each row execute function private.limit_message_insert();

-- Listing and student reports share one allowance.
create function private.limit_report_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null
    and not private.record_abuse_event('report', new.reporter_id)
  then
    raise exception 'Report limit reached. Try again later.' using errcode = 'PT429';
  end if;
  return null;
end;
$$;
create trigger listing_reports_05_limit_abuse
after insert on public.listing_reports
for each row execute function private.limit_report_insert();
create trigger student_reports_05_limit_abuse
after insert on public.student_reports
for each row execute function private.limit_report_insert();

-- Storage first probes the student's permission and rolls that probe back, then
-- writes the object as its own trusted role. Counting inside an RLS policy would
-- be lost with the probe. This trigger rejects at the probe, before the bytes
-- are stored, and counts at the trusted write. Rely on the object's owner_id,
-- not auth.uid(), because the trusted write has no student identity.
-- 42501 is the only suitable code Storage returns as 403 instead of 500.
create function private.limit_storage_upload()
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
  select id into v_owner_id from auth.users where id = new.owner_id::uuid;
  if v_owner_id is not null
    and not private.record_abuse_event(v_action, v_owner_id)
  then
    raise exception 'Upload limit reached. Try again later.' using errcode = '42501';
  end if;
  return null;
end;
$$;
-- A replaced file changes version; ordinary metadata updates do not count.
create trigger objects_limit_student_uploads
after insert or update of version on storage.objects
for each row execute function private.limit_storage_upload();

-- Supabase Auth "Before User Created" hook. Auth commits this call before it
-- creates the account, so the count holds under parallel sign-ups. Accounts
-- made with the admin API do not call the hook. Inactive until an operator
-- selects the function in Auth settings; see docs/abuse-limits.md.
create function private.limit_signups(event jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if private.record_abuse_event('signup', null) then
    return '{}'::jsonb;
  end if;
  return jsonb_build_object('error', jsonb_build_object(
    'http_code', 429,
    'message', 'Sign-up limit reached. Try again later.'
  ));
end;
$$;

revoke all on function private.record_abuse_event(text, uuid) from public, anon, authenticated;
revoke all on function private.limit_message_insert() from public, anon, authenticated;
revoke all on function private.limit_report_insert() from public, anon, authenticated;
revoke all on function private.limit_storage_upload() from public, anon, authenticated;
revoke all on function private.limit_signups(jsonb) from public, anon, authenticated;
grant usage on schema private to supabase_auth_admin;
grant execute on function private.limit_signups(jsonb) to supabase_auth_admin;

comment on table private.abuse_limits is
  'Operator-tunable abuse limits. Initial values are guesses pending real student traffic.';
comment on table private.abuse_events is
  'Private 24-hour ledger of counted actions. Stores no content, targets, emails or IP addresses.';

commit;
