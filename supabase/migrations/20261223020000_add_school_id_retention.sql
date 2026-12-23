begin;

-- School ID retention. This migration deletes nothing and schedules nothing.
-- It gives a trusted operator job (service_role) what it needs to select, claim
-- and record deletions. The files themselves are removed through the Storage
-- API: deleting storage.objects rows in SQL would orphan the stored bytes.
-- Periods come from config/school-id-retention.json with every call, so the
-- reviewed file stays the single source for the job and the policy wording.

alter table public.verifications
  add column document_deleted_at timestamptz;
alter table public.verifications
  add constraint verifications_document_deletion_check check (
    document_deleted_at is null
    or (status <> 'pending' and document_deleted_at >= reviewed_at)
  );
comment on column public.verifications.document_deleted_at is
  'When the school ID image was confirmed deleted. The review record itself is kept.';

-- One operator instruction per image: hold it, or erase it early on request.
-- Keyed by path, not by a foreign key, so that a hold outlives a closed account.
create table private.school_id_controls (
  document_path text primary key,
  control text not null check (control in ('hold', 'erase')),
  reference text not null check (char_length(btrim(reference)) between 3 and 120),
  created_at timestamptz not null default clock_timestamp()
);
comment on column private.school_id_controls.reference is
  'Request or case reference only. Never names, ID numbers or message contents.';

create table private.school_id_deletions (
  document_path text primary key,
  reason text not null check (reason in ('retention', 'request', 'abandoned')),
  claimed_at timestamptz not null default clock_timestamp(),
  deleted_at timestamptz
);
create index school_id_deletions_open_idx
  on private.school_id_deletions (claimed_at) where deleted_at is null;

alter table private.school_id_controls enable row level security;
alter table private.school_id_deletions enable row level security;
revoke all on table private.school_id_controls, private.school_id_deletions
  from public, anon, authenticated, service_role;

-- The only definition of "may be deleted". Null means keep.
create function private.school_id_deletion_reason(
  p_document_path text, p_retention_days integer, p_abandoned_hours integer
)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_control text;
  v_verification public.verifications%rowtype;
begin
  if p_retention_days is null or p_retention_days not between 0 and 365
    or p_abandoned_hours is null or p_abandoned_hours not between 0 and 720
  then
    raise exception 'Invalid school ID retention period.' using errcode = '22023';
  end if;

  select control into v_control from private.school_id_controls
  where document_path = p_document_path;
  if v_control = 'hold' then return null; end if;

  select * into v_verification from public.verifications
  where document_path = p_document_path;
  if found then
    -- An unreviewed ID is still needed, whatever its age.
    if v_verification.status = 'pending' then return null; end if;
    if v_control = 'erase' then return 'request'; end if;
    if v_verification.reviewed_at <= now() - make_interval(days => p_retention_days) then
      return 'retention';
    end if;
    return null;
  end if;

  -- No review record: an upload that was never submitted, or a closed account.
  if exists (
    select 1 from storage.objects
    where bucket_id = 'student-verifications' and name = p_document_path
      and created_at <= now() - make_interval(hours => p_abandoned_hours)
  ) then
    return 'abandoned';
  end if;
  return null;
end;
$$;

-- Images due now, plus earlier claims that were never confirmed.
create function public.list_due_school_ids(
  p_retention_days integer, p_abandoned_hours integer,
  p_limit integer default 200, p_verification_id uuid default null
)
returns table (document_path text, reason text)
language sql
stable
security definer
set search_path = ''
as $$
  select candidate.path, candidate.why
  from (
    select document.name as path, document.created_at as since,
      private.school_id_deletion_reason(document.name, p_retention_days, p_abandoned_hours) as why
    from storage.objects as document
    where document.bucket_id = 'student-verifications'
      and not exists (
        select 1 from private.school_id_deletions as claim
        where claim.document_path = document.name and claim.deleted_at is null
      )
    union all
    select claim.document_path, claim.claimed_at, claim.reason
    from private.school_id_deletions as claim
    where claim.deleted_at is null
  ) as candidate
  where candidate.why is not null
    and (p_verification_id is null
      or (storage.foldername(candidate.path))[2] = p_verification_id::text)
  order by candidate.since, candidate.path
  limit least(greatest(p_limit, 0), 1000);
$$;

-- Rechecks one image under lock immediately before its file is removed.
-- Returns false if it is no longer due (held, newly submitted, period changed).
create function public.claim_school_id_deletion(
  p_document_path text, p_retention_days integer, p_abandoned_hours integer
)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_owner text := (storage.foldername(p_document_path))[1];
  v_reason text;
begin
  -- Same first lock as submit_verification(), so an upload cannot be submitted
  -- while it is being claimed as abandoned. Closed accounts have no profile.
  perform 1 from public.profiles where id::text = v_owner for update;
  perform pg_advisory_xact_lock(hashtextextended(p_document_path, 0));

  if exists (
    select 1 from private.school_id_deletions as claim
    where claim.document_path = p_document_path and claim.deleted_at is null
  ) then
    return true;
  end if;

  v_reason := private.school_id_deletion_reason(p_document_path, p_retention_days, p_abandoned_hours);
  if v_reason is null then return false; end if;

  -- A restored backup can bring back a file that was already deleted.
  insert into private.school_id_deletions as claim (document_path, reason)
  values (p_document_path, v_reason)
  on conflict (document_path) do update
    set reason = excluded.reason, claimed_at = clock_timestamp(), deleted_at = null;
  return true;
end;
$$;

-- Records a deletion only once Storage no longer lists the file.
create function public.confirm_school_id_deletion(p_document_path text)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(p_document_path, 0));
  if exists (
    select 1 from storage.objects
    where bucket_id = 'student-verifications' and name = p_document_path
  ) then
    return false;
  end if;
  update private.school_id_deletions set deleted_at = clock_timestamp()
  where document_path = p_document_path and deleted_at is null;
  if not found then return false; end if;
  update public.verifications set document_deleted_at = now()
  where document_path = p_document_path and status <> 'pending';
  return true;
end;
$$;

-- p_control: 'hold', 'erase', or null to clear the current instruction.
create function public.set_school_id_control(
  p_verification_id uuid, p_control text, p_reference text default null
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_path text;
begin
  select document_path into v_path from public.verifications where id = p_verification_id;
  if v_path is null then
    -- A held image whose account has since been closed.
    select document_path into v_path from private.school_id_controls
    where (storage.foldername(document_path))[2] = p_verification_id::text;
  end if;
  if v_path is null then
    raise exception 'Verification request was not found.' using errcode = 'P0002';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_path, 0));
  if p_control is null then
    delete from private.school_id_controls where document_path = v_path;
    return;
  end if;
  if p_control = 'hold' and (
    exists (select 1 from private.school_id_deletions
      where document_path = v_path and deleted_at is null)
    or not exists (select 1 from storage.objects
      where bucket_id = 'student-verifications' and name = v_path)
  ) then
    raise exception 'This school ID is already deleted or being deleted.' using errcode = 'P0001';
  end if;
  if p_control = 'erase' and exists (
    select 1 from private.school_id_controls where document_path = v_path and control = 'hold'
  ) then
    raise exception 'Release the hold before requesting deletion.' using errcode = 'P0001';
  end if;
  insert into private.school_id_controls as existing (document_path, control, reference)
  values (v_path, p_control, btrim(p_reference))
  on conflict (document_path) do update
    set control = excluded.control, reference = excluded.reference, created_at = clock_timestamp();
end;
$$;

-- Counts only: no paths, students or reasons.
create function public.school_id_retention_summary(
  p_retention_days integer, p_abandoned_hours integer,
  p_grace_days integer, p_stale_pending_days integer
)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'stored', (select count(*) from storage.objects where bucket_id = 'student-verifications'),
    'due', (select count(*) from public.list_due_school_ids(p_retention_days, p_abandoned_hours, 1000)),
    'held', (select count(*) from private.school_id_controls where control = 'hold'),
    'unconfirmed', (select count(*) from private.school_id_deletions where deleted_at is null),
    'overdue', (select count(*) from public.verifications as verification
      where verification.status <> 'pending'
        and verification.reviewed_at <= now() - make_interval(days => p_retention_days + p_grace_days)
        and exists (select 1 from storage.objects as document
          where document.bucket_id = 'student-verifications' and document.name = verification.document_path)
        and not exists (select 1 from private.school_id_controls as held
          where held.document_path = verification.document_path and held.control = 'hold')),
    'stalePending', (select count(*) from public.verifications
      where status = 'pending' and submitted_at <= now() - make_interval(days => p_stale_pending_days))
  );
$$;

-- Never link a new verification to an image already claimed for deletion.
create function private.reject_claimed_school_id()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from private.school_id_deletions where document_path = new.document_path) then
    raise exception 'This school ID upload has expired.' using errcode = '23514';
  end if;
  return new;
end;
$$;
create trigger verifications_35_reject_claimed_document
before insert on public.verifications
for each row execute function private.reject_claimed_school_id();

revoke all on function
  private.school_id_deletion_reason(text, integer, integer),
  private.reject_claimed_school_id(),
  public.list_due_school_ids(integer, integer, integer, uuid),
  public.claim_school_id_deletion(text, integer, integer),
  public.confirm_school_id_deletion(text),
  public.set_school_id_control(uuid, text, text),
  public.school_id_retention_summary(integer, integer, integer, integer)
  from public, anon, authenticated;
grant execute on function
  public.list_due_school_ids(integer, integer, integer, uuid),
  public.claim_school_id_deletion(text, integer, integer),
  public.confirm_school_id_deletion(text),
  public.set_school_id_control(uuid, text, text),
  public.school_id_retention_summary(integer, integer, integer, integer)
  to service_role;

commit;
