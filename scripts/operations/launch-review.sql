-- Read-only operator review. Never return identities, documents or credentials.
select
  (select count(*) from public.profiles where role = 'admin' and account_status = 'active') as active_admins,
  (select count(*) from public.profiles p where role = 'admin' and account_status = 'active'
    and not exists (select 1 from auth.mfa_factors f where f.user_id = p.id
      and f.factor_type = 'totp' and f.status = 'verified')) as admins_without_totp,
  (select count(*) from auth.users where deleted_at is null and
    (lower(email) like '%@example.test' or lower(email) like '%@example.invalid'
     or raw_app_meta_data ?| array['qa_run_id','staging_fixture'])) as possible_fixtures,
  (select monthly_budget_usd = 0 from private.email_overflow_settings where id) as paid_email_disabled,
  (select count(*) from private.email_sends where route = 'paid' and occurred_at >= now()-interval '30 days') as recent_paid_batches;
