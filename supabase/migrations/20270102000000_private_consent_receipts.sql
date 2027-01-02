begin;

-- Never infer consent for old accounts or submissions. No ID numbers or images here.
create table private.registration_receipts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  policy_version text not null,
  accepted_at timestamptz not null default now()
);
create table private.verification_receipts (
  verification_id uuid primary key references public.verifications(id) on delete cascade,
  policy_version text not null,
  accepted_at timestamptz not null default now()
);
alter table private.registration_receipts enable row level security;
alter table private.verification_receipts enable row level security;
revoke all on private.registration_receipts, private.verification_receipts from public, anon, authenticated, service_role;

create function private.record_registration_receipt()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.deleted_at is not null then
    delete from private.registration_receipts where user_id = new.id;
  elsif tg_op = 'INSERT' and new.raw_user_meta_data->>'policy_version' = '2027-01-02' then
    insert into private.registration_receipts(user_id, policy_version)
    values (new.id, new.raw_user_meta_data->>'policy_version');
  end if;
  return new;
end;
$$;
revoke all on function private.record_registration_receipt() from public, anon, authenticated, service_role;
create trigger record_registration_receipt after insert or update of deleted_at on auth.users
for each row execute function private.record_registration_receipt();

-- Reuse the original ownership, storage and concurrency checks in the same transaction.
alter function public.submit_verification(uuid,text) set schema private;
revoke all on function private.submit_verification(uuid,text) from public, anon, authenticated, service_role;
create function public.submit_verification(p_verification_id uuid, p_document_path text, p_policy_version text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  submitted uuid;
begin
  if p_policy_version is distinct from '2027-01-02' then
    raise exception 'Review the current privacy notice before submitting.' using errcode = '22023';
  end if;
  submitted := private.submit_verification(p_verification_id, p_document_path);
  insert into private.verification_receipts(verification_id, policy_version)
  values (submitted, p_policy_version);
  return submitted;
end;
$$;
revoke all on function public.submit_verification(uuid,text,text) from public, anon, authenticated, service_role;
grant execute on function public.submit_verification(uuid,text,text) to authenticated;
notify pgrst, 'reload schema';
commit;
