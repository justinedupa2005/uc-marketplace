-- Transactional checks of the free-only launch, paid overflow, budget and owner alerts.
begin;
create temporary table email_results(scenario text primary key,passed boolean not null,observed text not null);
create function pg_temp.email_route(p_scenario text,p_route text,p_alert text,p_emails integer default 1,p_free_failed boolean default false) returns void language plpgsql set search_path='' as $$
declare v jsonb := public.reserve_auth_email(p_emails,p_free_failed);
begin
  insert into pg_temp.email_results values(p_scenario,v->>'route'=p_route and v->>'alert' is not distinct from p_alert,v::text);
end;
$$;
create function pg_temp.email_denied(p_scenario text,p_statement text) returns void language plpgsql set search_path='' as $$
begin
  begin execute p_statement; insert into pg_temp.email_results values(p_scenario,false,'operation unexpectedly succeeded');
  exception when others then insert into pg_temp.email_results values(p_scenario,sqlstate='42501','SQLSTATE '||sqlstate); end;
end;
$$;
grant insert on pg_temp.email_results to anon,authenticated,service_role;
grant execute on function pg_temp.email_denied(text,text) to anon,authenticated,service_role;
delete from private.email_sends; delete from private.email_alerts;
delete from private.abuse_events where action='signup';
insert into pg_temp.email_results select 'paid sending is off by default',monthly_budget_usd=0 and signup_emails_per_day<free_emails_per_day and free_emails_per_day<300,to_jsonb(s)::text from private.email_overflow_settings s;

-- Free-only launch: six emails a day, five of them open to new sign-ups.
create function pg_temp.signup_allowed(p_scenario text,p_message text) returns void language plpgsql set search_path='' as $$
declare v jsonb := private.limit_signups('{}');
begin
  insert into pg_temp.email_results values(p_scenario,v#>>'{error,message}' is not distinct from p_message and (p_message is null)=(v='{}'),v::text);
end;
$$;
update private.email_overflow_settings set free_emails_per_day=6,signup_emails_per_day=5;
select pg_temp.signup_allowed('a sign-up with a free email left is allowed',null);
insert into private.email_sends(route,emails) values('free',1),('free',2);
select pg_temp.email_route('the owner hears when free places are almost gone','free','signups_almost_full');
select pg_temp.signup_allowed('the last free place is still offered',null);
select pg_temp.email_route('the owner hears when sign-ups pause','free','signups_paused');
select pg_temp.signup_allowed('sign-ups pause kindly once their free emails are used','Daily sign-up places are full. Try again tomorrow.');
select pg_temp.email_route('password resets keep the reserved free emails','free',null);
select pg_temp.email_route('with nothing free or paid left, emails wait and the owner hears','delayed','free_all_used');
select pg_temp.email_route('a failed free provider never pays without a budget','delayed',null,1,true);
update private.email_overflow_settings set monthly_budget_usd=1;
select pg_temp.signup_allowed('adding a budget reopens sign-ups',null);
update private.email_overflow_settings set monthly_budget_usd=0;
update private.email_sends set occurred_at=occurred_at-interval '25 hours';
select pg_temp.signup_allowed('sign-ups reopen when the free emails renew',null);
delete from private.email_sends;
select pg_temp.signup_allowed('accepted sign-ups hold a place before their email is sent',null);
select pg_temp.signup_allowed('a rush cannot pass the last free place','Daily sign-up places are full. Try again tomorrow.');
delete from private.email_sends; delete from private.email_alerts;

-- Paid overflow: three free a day, then ten paid emails a month.
update private.email_overflow_settings set free_emails_per_day=3,signup_emails_per_day=3,monthly_budget_usd=0.01,paid_usd_per_1000=1;

select pg_temp.email_route('free allowance is used first','free',null);
select pg_temp.email_route('a two-address change is reserved together','free',null,2);
select pg_temp.email_route('overflow uses the paid provider and tells the owner','paid','free_used_up');
select pg_temp.email_route('the owner is told once, not for every email','paid',null);
select pg_temp.email_route('a failed free provider moves to the paid one','paid','free_failed',1,true);
insert into private.email_sends(route,emails) select 'paid',1 from generate_series(1,4);
select pg_temp.email_route('the owner is warned at 80 percent of the budget','paid','budget_80');
select pg_temp.email_route('spending continues up to the budget','paid',null);
select pg_temp.email_route('a pair that would pass the budget is delayed and the owner is told','delayed','budget_reached',2);
select pg_temp.email_route('the last paid email within the budget is still sent','paid',null);
select pg_temp.email_route('a spent budget delays instead of overspending','delayed',null);
insert into pg_temp.email_results select 'paid emails never exceed the budget',sum(emails)=10,sum(emails)::text from private.email_sends where route='paid';
update private.email_sends set occurred_at=occurred_at-interval '25 hours' where route in('free','delayed');
select pg_temp.email_route('the free allowance returns after a day','free',null);
update private.email_overflow_settings set monthly_budget_usd=0;
insert into private.email_sends(route,emails) values('free',2);
select pg_temp.email_route('a zero budget never pays','delayed','free_all_used');

set local role authenticated;
select pg_temp.email_denied('students cannot reserve emails','select public.reserve_auth_email()');
select pg_temp.email_denied('students cannot silence owner alerts','select public.claim_email_alert(''budget_80'')');
select pg_temp.email_denied('students cannot change the budget','update private.email_overflow_settings set monthly_budget_usd=999');
reset role; set local role anon;
select pg_temp.email_denied('visitors cannot reserve emails','select public.reserve_auth_email()');
reset role; set local role service_role;
select public.reserve_auth_email();
select pg_temp.email_denied('the function key cannot change the budget directly','update private.email_overflow_settings set monthly_budget_usd=999');
reset role;
select scenario,passed,observed from pg_temp.email_results order by scenario;
select '__all_email_overflow_checks_passed__' as scenario,count(*) as tests_run,bool_and(passed) and count(*)=31 as all_passed from pg_temp.email_results;
rollback;
