-- Transactional check of releasing student IDs held by unconfirmed sign-ups.
-- Every fixture is synthetic and rolled back.
begin;

create temporary table release_results (
  scenario text primary key, passed boolean not null, observed text not null
);

create function pg_temp.sign_up(p_id uuid, p_student_id text, p_confirmed boolean default false, p_age interval default interval '0')
returns text language plpgsql set search_path = '' as $$
begin
  insert into auth.users (id, email, email_confirmed_at, created_at, raw_user_meta_data)
  values (p_id, p_id::text || '@example.test', case when p_confirmed then now() end, now() - p_age,
    jsonb_build_object('full_name', 'Synthetic Student', 'student_id_number', p_student_id, 'course', 'BSIT', 'year_level', '1'));
  return 'created';
exception when unique_violation then
  return 'refused';
end;
$$;

create function pg_temp.id_of(p_id uuid)
returns text language sql set search_path = '' as $$
  select coalesce(student_id_number, 'none') from public.profiles where id = p_id
$$;

create function pg_temp.check_release(p_scenario text, p_observed text, p_expected text)
returns void language sql set search_path = '' as $$
  insert into pg_temp.release_results values (p_scenario, p_observed is not distinct from p_expected, coalesce(p_observed, 'null'))
$$;

-- Each case: an existing holder, then a second sign-up asking for the same ID.
do $$
declare
  item record;
  holder uuid;
  claimant uuid;
  result text;
  expected text;
begin
  for item in select * from (values
    ('abandoned', false, interval '2 hours', true),
    ('recent', false, interval '59 minutes', false),
    ('confirmed', true, interval '30 days', false),
    ('verified', false, interval '30 days', false),
    ('pending', false, interval '30 days', false),
    ('rejected', false, interval '30 days', false),
    ('suspended', false, interval '30 days', false),
    ('admin', false, interval '30 days', false),
    ('submitted', false, interval '30 days', false)
  ) as cases(label, confirmed, age, released)
  loop
    holder := gen_random_uuid();
    claimant := gen_random_uuid();
    perform pg_temp.sign_up(holder, 'REL-' || upper(item.label), item.confirmed, item.age);
    if item.label in ('verified', 'pending', 'rejected') then
      update public.profiles set verification_status = item.label where id = holder;
    elsif item.label = 'suspended' then
      update public.profiles set account_status = 'suspended' where id = holder;
    elsif item.label = 'admin' then
      update public.profiles set role = 'admin' where id = holder;
    elsif item.label = 'submitted' then
      insert into storage.objects (bucket_id, name, owner_id)
      values ('student-verifications', holder::text || '/' || holder::text || '/student-id.png', holder::text);
      insert into public.verifications (id, user_id, document_path, status, full_name_snapshot, student_id_number_snapshot, course_snapshot, year_level_snapshot)
      select holder, holder, holder::text || '/' || holder::text || '/student-id.png', 'pending', full_name, student_id_number, course, year_level
      from public.profiles where id = holder;
      update public.profiles set verification_status = 'unverified' where id = holder;
    end if;

    result := pg_temp.sign_up(claimant, lower('REL-' || item.label));
    expected := case when item.released then 'created' else 'refused' end;
    perform pg_temp.check_release(item.label || ' holder: second sign-up', result, expected);
    perform pg_temp.check_release(item.label || ' holder: ID afterwards', pg_temp.id_of(holder),
      case when item.released then 'none' else 'REL-' || upper(item.label) end);
    if item.released then
      perform pg_temp.check_release('new sign-up holds the ID', pg_temp.id_of(claimant), 'REL-' || upper(item.label));
      perform pg_temp.check_release('new sign-up gains no status',
        (select role || '/' || verification_status || '/' || account_status from public.profiles where id = claimant),
        'student/unverified/active');
      perform pg_temp.check_release('released account keeps its other details',
        (select full_name || '/' || course || '/' || year_level from public.profiles where id = holder),
        'Synthetic Student/BSIT/1');
      perform pg_temp.check_release('released account cannot take the ID back',
        (select pg_temp.sign_up(gen_random_uuid(), 'REL-' || upper(item.label))), 'refused');
    end if;
  end loop;
end;
$$;

-- A signed-in student correcting their own ID follows the same rule.
do $$
declare
  student uuid := gen_random_uuid();
  abandoned uuid := gen_random_uuid();
  owner uuid := gen_random_uuid();
  result text;
begin
  perform pg_temp.sign_up(student, 'REL-OWN', true, interval '1 day');
  perform pg_temp.sign_up(abandoned, 'REL-EDIT-FREE', false, interval '1 day');
  perform pg_temp.sign_up(owner, 'REL-EDIT-TAKEN', true, interval '1 day');
  perform set_config('request.jwt.claim.sub', student::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', student, 'role', 'authenticated')::text, true);

  set local role authenticated;
  begin
    update public.profiles set student_id_number = 'rel-edit-taken' where id = student;
    result := 'saved';
  exception when unique_violation then
    result := 'refused';
  end;
  reset role;
  perform pg_temp.check_release('edit cannot take a confirmed student''s ID', result || '/' || pg_temp.id_of(owner), 'refused/REL-EDIT-TAKEN');

  set local role authenticated;
  update public.profiles set student_id_number = 'rel-edit-free' where id = student;
  reset role;
  perform pg_temp.check_release('edit can use an abandoned ID', pg_temp.id_of(student) || '/' || pg_temp.id_of(abandoned), 'REL-EDIT-FREE/none');
end;
$$;

insert into release_results
select 'release function is not callable by clients',
  not has_function_privilege('anon', 'private.release_unconfirmed_student_id()', 'execute')
    and not has_function_privilege('authenticated', 'private.release_unconfirmed_student_id()', 'execute'),
  'privileges checked';

select scenario, passed, observed from release_results order by scenario;

rollback;
