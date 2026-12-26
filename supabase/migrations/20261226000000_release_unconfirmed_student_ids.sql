begin;

-- A sign-up whose email was never confirmed, such as one with a mistyped
-- address, kept its student ID forever and stopped that student from
-- registering again. Release the ID when someone else asks for it.
--
-- Only a sign-up that has proved nothing can lose its ID: its email is
-- unconfirmed, it is at least an hour old (longer than any confirmation code
-- lasts), it is a plain unverified student and it never sent a school ID.
-- Receiving the ID grants nothing either. The new account must still confirm
-- its own email and pass the school ID review.
create or replace function private.release_unconfirmed_student_id()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.student_id_number is null
    or (tg_op = 'UPDATE' and new.student_id_number is not distinct from old.student_id_number)
  then
    return new;
  end if;

  update public.profiles as holder
  set student_id_number = null
  where lower(holder.student_id_number) = lower(new.student_id_number)
    and holder.id <> new.id
    and holder.role = 'student'
    and holder.verification_status = 'unverified'
    and holder.account_status = 'active'
    and exists (
      select 1 from auth.users as auth_user
      where auth_user.id = holder.id
        and auth_user.email_confirmed_at is null
        and auth_user.created_at < now() - interval '1 hour'
    )
    and not exists (
      select 1 from public.verifications as verification
      where verification.user_id = holder.id
    );

  return new;
end;
$$;

revoke all on function private.release_unconfirmed_student_id()
  from public, anon, authenticated;

comment on function private.release_unconfirmed_student_id() is
  'Frees a requested student ID held only by a sign-up whose email stayed unconfirmed for an hour.';

-- Runs after the fields are normalized (10) and protected (20).
drop trigger if exists profiles_25_release_unconfirmed_student_id on public.profiles;
create trigger profiles_25_release_unconfirmed_student_id
before insert or update of student_id_number on public.profiles
for each row execute function private.release_unconfirmed_student_id();

commit;
