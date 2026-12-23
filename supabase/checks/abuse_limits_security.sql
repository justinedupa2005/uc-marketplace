-- Read-only abuse-limit catalog checks. Run after all migrations.
with counters as (
  select function.* from pg_proc function where function.oid in (
    to_regprocedure('private.record_abuse_event(text,uuid)'),
    to_regprocedure('private.limit_message_insert()'),
    to_regprocedure('private.limit_report_insert()'),
    to_regprocedure('private.limit_storage_upload()'),
    to_regprocedure('private.limit_signups(jsonb)')
  )
), checks(check_name, passed) as (
  values
    ('abuse functions are volatile security definer with fixed search paths',
      (select count(*) = 5 and bool_and(provolatile = 'v' and prosecdef and coalesce(proconfig,'{}'::text[]) @> array['search_path=""']::text[]) from counters)),
    ('abuse functions cannot be called by clients',
      (select count(*) = 5 and bool_and(not has_function_privilege('authenticated',oid,'EXECUTE') and not has_function_privilege('anon',oid,'EXECUTE')) from counters)),
    ('only Supabase Auth is granted the sign-up hook',
      has_function_privilege('supabase_auth_admin','private.limit_signups(jsonb)','EXECUTE')
      and has_schema_privilege('supabase_auth_admin','private','USAGE')
      and not has_function_privilege('supabase_auth_admin','private.record_abuse_event(text,uuid)','EXECUTE')),
    ('limits and ledger are closed to clients',
      (select count(*) = 2 and bool_and(relrowsecurity) from pg_class where oid in ('private.abuse_limits'::regclass,'private.abuse_events'::regclass))
      and not exists(select 1 from unnest(array['anon','authenticated']) role cross join unnest(array['private.abuse_limits','private.abuse_events']) relation cross join unnest(array['SELECT','INSERT','UPDATE','DELETE']) privilege where has_table_privilege(role,relation,privilege))),
    ('every action has at least one configured limit',
      (select count(distinct action) = 6 from private.abuse_limits)),
    ('message, report and upload triggers are enabled after insert',
      (select count(*) = 4 and bool_and(tgenabled = 'O' and (tgtype & 7) = 5) from pg_trigger where not tgisinternal and (tgrelid::regclass::text,tgname) in (
        ('messages','messages_05_limit_abuse'),('listing_reports','listing_reports_05_limit_abuse'),
        ('student_reports','student_reports_05_limit_abuse'),('storage.objects','objects_limit_student_uploads')))),
    ('counting is serialized per action and student',
      pg_get_functiondef(to_regprocedure('private.record_abuse_event(text,uuid)')) ilike '%pg_advisory_xact_lock%abuse_limits%insert into private.abuse_events%')
)
select check_name, coalesce(passed, false) as passed from checks
union all
select '__all_abuse_limit_security_checks_passed__', bool_and(coalesce(passed, false)) from checks
order by check_name;
