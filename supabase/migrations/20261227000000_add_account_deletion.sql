begin;

-- Students can ask for their account to be deleted, and cancel while they wait.
-- This migration deletes nothing and schedules nothing. A trusted operator job
-- (service_role, scripts/privacy/accounts.mjs) carries the requests out. Files
-- go through the Storage API and the login through the Auth API, because SQL
-- cannot remove stored bytes or safely clear Auth's own tables.
--
-- Accounts keep their row. Other students' chats, reservations and reports
-- point at it, so deletion removes what identifies the person instead.
create table private.account_deletion_requests (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  requested_at timestamptz not null default now(),
  -- From here the request can no longer be cancelled: files are being removed.
  started_at timestamptz,
  erased_at timestamptz,
  finished_at timestamptz,
  constraint account_deletion_requests_order_check check (
    (erased_at is null or started_at is not null)
    and (finished_at is null or erased_at is not null)
  )
);
create index account_deletion_requests_open_idx
  on private.account_deletion_requests (requested_at) where finished_at is null;
alter table private.account_deletion_requests enable row level security;
revoke all on table private.account_deletion_requests
  from public, anon, authenticated, service_role;

create function private.has_open_reservation(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.reservations
    where (buyer_id = p_user_id or seller_id = p_user_id)
      and status in ('pending', 'accepted')
  );
$$;

-- Null means that the account may be deleted now. Everything else needs a person.
create function private.account_deletion_blocker(p_user_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when private.has_open_reservation(p_user_id) then 'reservation'
    when exists (
      select 1 from public.profiles
      where id = p_user_id and (role <> 'student' or account_status <> 'active')
    ) or exists (
      select 1 from public.student_reports
      where subject_id = p_user_id and status in ('pending', 'reviewing')
    ) or exists (
      select 1 from public.listing_reports
      where seller_id = p_user_id and status in ('pending', 'reviewing')
    ) or exists (
      select 1 from private.school_id_controls
      where (storage.foldername(document_path))[1] = p_user_id::text and control = 'hold'
    ) then 'review'
  end;
$$;

create function public.request_account_deletion()
returns timestamptz
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_requested_at timestamptz;
begin
  perform 1 from public.profiles
  where id = v_user_id and role = 'student' and account_status = 'active'
  for update;
  if not found then
    raise exception 'An active student account is required.' using errcode = '42501';
  end if;
  if private.has_open_reservation(v_user_id) then
    raise exception 'Finish or cancel open reservations first.' using errcode = 'P0001';
  end if;
  insert into private.account_deletion_requests (user_id) values (v_user_id)
  on conflict (user_id) do nothing;
  select requested_at into v_requested_at
  from private.account_deletion_requests where user_id = v_user_id;
  return v_requested_at;
end;
$$;

-- False means that there was nothing left to cancel.
create function public.cancel_account_deletion()
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  delete from private.account_deletion_requests
  where user_id = (select auth.uid()) and started_at is null;
  return found;
end;
$$;

create function public.get_account_deletion_request()
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select requested_at from private.account_deletion_requests
  where user_id = (select auth.uid());
$$;

create function public.list_due_account_deletions(p_wait_days integer, p_limit integer default 50)
returns table (user_id uuid, blocker text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_wait_days is null or p_wait_days not between 0 and 90 then
    raise exception 'Invalid account deletion waiting period.' using errcode = '22023';
  end if;
  return query
  select request.user_id,
    case when request.erased_at is null then private.account_deletion_blocker(request.user_id) end
  from private.account_deletion_requests as request
  where request.finished_at is null
    and (request.started_at is not null
      or request.requested_at <= now() - make_interval(days => p_wait_days))
  order by request.requested_at, request.user_id
  limit least(greatest(p_limit, 0), 500);
end;
$$;

-- Rechecks one request under lock. After true, the student can no longer cancel.
create function public.start_account_deletion(p_user_id uuid, p_wait_days integer)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if p_wait_days is null or p_wait_days not between 0 and 90 then
    raise exception 'Invalid account deletion waiting period.' using errcode = '22023';
  end if;
  perform 1 from public.profiles where id = p_user_id for update;
  if exists (
    select 1 from private.account_deletion_requests
    where user_id = p_user_id and erased_at is not null and finished_at is null
  ) then
    return true;
  end if;
  if private.account_deletion_blocker(p_user_id) is not null then return false; end if;
  update private.account_deletion_requests
  set started_at = coalesce(started_at, now())
  where user_id = p_user_id and finished_at is null
    and (started_at is not null or requested_at <= now() - make_interval(days => p_wait_days));
  return found;
end;
$$;

create function public.list_account_files(p_user_id uuid)
returns table (bucket_id text, name text)
language sql
stable
security definer
set search_path = ''
as $$
  select document.bucket_id, document.name
  from storage.objects as document
  where document.bucket_id in ('avatars', 'listing-images', 'student-verifications')
    and (document.owner_id = p_user_id::text or (storage.foldername(document.name))[1] = p_user_id::text)
    and exists (
      select 1 from private.account_deletion_requests
      where user_id = p_user_id and started_at is not null and finished_at is null
    )
  order by document.bucket_id, document.name;
$$;

-- Removes the personal details. Refuses while any file is still listed.
-- Messages, reservations and reports stay, without a name on them.
create function public.erase_account(p_user_id uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_request private.account_deletion_requests%rowtype;
begin
  -- Same first lock as the listing, reservation and verification functions.
  perform 1 from public.listings where seller_id = p_user_id order by id for update;
  perform 1 from public.profiles where id = p_user_id for update;
  select * into v_request from private.account_deletion_requests
  where user_id = p_user_id for update;
  if not found or v_request.started_at is null then return false; end if;
  if v_request.erased_at is not null then return true; end if;
  if private.account_deletion_blocker(p_user_id) is not null
    or exists (select 1 from public.list_account_files(p_user_id))
  then
    return false;
  end if;

  delete from public.listing_images
  where listing_id in (select id from public.listings where seller_id = p_user_id);
  delete from public.listings where seller_id = p_user_id and status = 'draft';
  update public.listings
  set status = 'removed', description = 'This student deleted their account.'
  where seller_id = p_user_id;
  delete from public.favorites where user_id = p_user_id;
  delete from public.verifications where user_id = p_user_id;
  update public.profiles
  set full_name = null, student_id_number = null, course = null, year_level = null,
    avatar_path = null, verification_status = 'unverified', account_status = 'disabled'
  where id = p_user_id;
  -- Last, because the changes above can create notifications.
  delete from public.notifications where user_id = p_user_id;
  update private.account_deletion_requests set erased_at = now() where user_id = p_user_id;
  return true;
end;
$$;

-- Records the end only once Auth has cleared the login.
create function public.confirm_account_deletion(p_user_id uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from auth.users where id = p_user_id and deleted_at is not null) then
    return false;
  end if;
  update private.account_deletion_requests set finished_at = now()
  where user_id = p_user_id and erased_at is not null and finished_at is null;
  return found;
end;
$$;

-- Counts only.
create function public.account_deletion_summary(p_wait_days integer, p_deadline_days integer)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'waiting', count(*) filter (where finished_at is null),
    'due', (select count(*) from public.list_due_account_deletions(p_wait_days, 500) where blocker is null),
    'blocked', (select count(*) from public.list_due_account_deletions(p_wait_days, 500) where blocker is not null),
    'overdue', count(*) filter (where finished_at is null
      and requested_at <= now() - make_interval(days => p_deadline_days)),
    'finished', count(*) filter (where finished_at is not null)
  )
  from private.account_deletion_requests;
$$;

revoke all on function
  private.has_open_reservation(uuid),
  private.account_deletion_blocker(uuid),
  public.request_account_deletion(),
  public.cancel_account_deletion(),
  public.get_account_deletion_request(),
  public.list_due_account_deletions(integer, integer),
  public.start_account_deletion(uuid, integer),
  public.list_account_files(uuid),
  public.erase_account(uuid),
  public.confirm_account_deletion(uuid),
  public.account_deletion_summary(integer, integer)
  from public, anon, authenticated;
grant execute on function
  public.request_account_deletion(),
  public.cancel_account_deletion(),
  public.get_account_deletion_request()
  to authenticated;
grant execute on function
  public.list_due_account_deletions(integer, integer),
  public.start_account_deletion(uuid, integer),
  public.list_account_files(uuid),
  public.erase_account(uuid),
  public.confirm_account_deletion(uuid),
  public.account_deletion_summary(integer, integer)
  to service_role;

commit;
