begin;

-- Used by moderation RPCs, table policies and private Storage policies.
create or replace function private.is_active_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'aal' = 'aal2', false)
    and exists (
      select 1 from public.profiles
      where id = (select auth.uid()) and role = 'admin' and account_status = 'active'
    );
$$;

alter table public.notifications drop constraint notifications_type_check;
alter table public.notifications add constraint notifications_type_check check (type in (
  'message','reservation_requested','reservation_accepted','reservation_rejected',
  'reservation_cancelled','meetup_scheduled','meetup_updated','sale_completed',
  'verification_approved','verification_rejected','listing_removed',
  'account_suspended','account_reactivated','account_security'
));

create function private.notify_account_security()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.deleted_at is null and exists (select 1 from public.profiles where id = new.id and account_status <> 'disabled') then
    perform private.create_notification(new.id, 'account_security',
      case when new.email is distinct from old.email then 'Email address changed' else 'Password changed' end,
      'If you did not make this change, sign out on all devices and contact support immediately.',
      'security:' || gen_random_uuid()::text);
  end if;
  return new;
end;
$$;
revoke all on function private.notify_account_security() from public, anon, authenticated;
create trigger notify_account_security after update of email, encrypted_password on auth.users
for each row when (new.email is distinct from old.email or new.encrypted_password is distinct from old.encrypted_password)
execute function private.notify_account_security();

commit;
