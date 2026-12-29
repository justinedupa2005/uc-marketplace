-- Transactional abuse-limit regressions with synthetic accounts. Limits are
-- lowered inside this transaction so the checks do not depend on tuned values.
-- Simultaneous sessions are covered by scripts/qa/lib/concurrency.mjs.
begin;
create temporary table abuse_subjects(label text primary key,id uuid not null unique);
insert into abuse_subjects values ('sender',gen_random_uuid()),('seller',gen_random_uuid()),('other',gen_random_uuid()),('newcomer',gen_random_uuid());
create temporary table abuse_resources(label text primary key,id uuid not null unique);
insert into abuse_resources values ('category',gen_random_uuid()),('listing_a',gen_random_uuid()),('listing_b',gen_random_uuid()),('listing_c',gen_random_uuid()),('draft',gen_random_uuid()),('conversation',gen_random_uuid());
create temporary table abuse_results(scenario text primary key,passed boolean not null,observed text not null);
grant select on abuse_subjects,abuse_resources to authenticated;
grant select,insert on abuse_results to authenticated;
create function pg_temp.abuse_id(p_label text) returns uuid language sql security invoker set search_path='' as $$
  select id from pg_temp.abuse_subjects where label=p_label union all select id from pg_temp.abuse_resources where label=p_label;
$$;
create function pg_temp.abuse_assert(p_scenario text,p_passed boolean,p_observed text default 'Limits and persisted rows checked') returns void language sql security invoker set search_path='' as $$
  insert into pg_temp.abuse_results values(p_scenario,coalesce(p_passed,false),p_observed);
$$;
create function pg_temp.abuse_login(p_label text) returns void language sql security invoker set search_path='' as $$
  select set_config('request.jwt.claim.sub',coalesce(pg_temp.abuse_id(p_label)::text,''),true);
$$;
create function pg_temp.abuse_rejected(p_scenario text,p_statement text,p_state text) returns void language plpgsql security invoker set search_path='' as $$
begin
  begin execute p_statement; perform pg_temp.abuse_assert(p_scenario,false,'operation unexpectedly succeeded');
  exception when others then perform pg_temp.abuse_assert(p_scenario,sqlstate=p_state,'SQLSTATE '||sqlstate); end;
end;
$$;
grant execute on function pg_temp.abuse_id(text),pg_temp.abuse_assert(text,boolean,text),pg_temp.abuse_login(text),pg_temp.abuse_rejected(text,text,text) to authenticated;

insert into auth.users(id,aud,role,email,email_confirmed_at,raw_user_meta_data)
select id,'authenticated','authenticated','qa-abuse-'||id::text||'@example.invalid',now(),jsonb_build_object('full_name','Abuse QA '||label,'student_id_number','QAA-'||replace(id::text,'-',''),'course','BSCS','year_level',1) from pg_temp.abuse_subjects;
update public.profiles set verification_status='verified' where id in(select id from pg_temp.abuse_subjects where label<>'newcomer');
insert into public.categories(id,name,slug,is_active) select id,'Abuse QA '||id::text,'abuse-qa-'||id::text,true from pg_temp.abuse_resources where label='category';
insert into public.listings(id,seller_id,category_id,title,description,price,condition,status)
select id,pg_temp.abuse_id('seller'),pg_temp.abuse_id('category'),'Abuse QA calculator','Synthetic abuse limit listing.',100,'good',case label when 'draft' then 'draft' else 'available' end
from pg_temp.abuse_resources where label like 'listing_%' or label='draft';
insert into public.conversations(id,listing_id,buyer_id,seller_id) values(pg_temp.abuse_id('conversation'),pg_temp.abuse_id('listing_a'),pg_temp.abuse_id('sender'),pg_temp.abuse_id('seller'));

-- Trusted SQL carries no student identity.
delete from private.abuse_limits;
insert into private.abuse_limits values('message',60,2),('message',3600,3),('report',3600,2),('listing_photo',3600,2),('school_id',86400,2),('avatar',86400,1),('signup',3600,2);
insert into public.messages(conversation_id,sender_id,body) select pg_temp.abuse_id('conversation'),pg_temp.abuse_id('sender'),'Seed '||n from generate_series(1,4) n;
select pg_temp.abuse_assert('trusted seed messages are neither limited nor counted',not exists(select 1 from private.abuse_events where action='message' and user_id=pg_temp.abuse_id('sender')));

-- Messages: sender only, atomic refusal, sliding windows.
select pg_temp.abuse_login('sender'); set local role authenticated;
select public.send_conversation_message(pg_temp.abuse_id('conversation'),'One');
select public.send_conversation_message(pg_temp.abuse_id('conversation'),'Two');
select pg_temp.abuse_rejected('message over the short limit is refused',format('select public.send_conversation_message(%L::uuid,%L)',pg_temp.abuse_id('conversation'),'Three'),'PT429');
select pg_temp.abuse_rejected('students cannot read the abuse ledger','select count(*) from private.abuse_events','42501');
select pg_temp.abuse_rejected('students cannot raise their own limits','update private.abuse_limits set max_events=1000','42501');
select pg_temp.abuse_rejected('students cannot clear their own history','delete from private.abuse_events','42501');
select pg_temp.abuse_rejected('students cannot call the counter directly',format('select private.record_abuse_event(%L,%L::uuid)','message',pg_temp.abuse_id('seller')),'42501');
select pg_temp.abuse_rejected('students cannot spend the shared sign-up allowance','select private.limit_signups(''{}''::jsonb)','42501');
reset role;
select pg_temp.abuse_assert('refused message leaves no message and no count',
  (select count(*)=2 from public.messages where body in('One','Two','Three'))
  and (select count(*)=2 from private.abuse_events where action='message' and user_id=pg_temp.abuse_id('sender')));
select pg_temp.abuse_login('seller'); set local role authenticated;
select public.send_conversation_message(pg_temp.abuse_id('conversation'),'Reply');
reset role;
select pg_temp.abuse_assert('one student reaching a limit does not limit another',exists(select 1 from public.messages where body='Reply'));
update private.abuse_events set occurred_at=occurred_at-interval '61 seconds' where action='message';
select pg_temp.abuse_login('sender'); set local role authenticated;
select public.send_conversation_message(pg_temp.abuse_id('conversation'),'Later');
select pg_temp.abuse_rejected('longer window still applies after the short window clears',format('select public.send_conversation_message(%L::uuid,%L)',pg_temp.abuse_id('conversation'),'Again'),'PT429');
reset role;
select pg_temp.abuse_assert('sending resumes once the short window has passed',exists(select 1 from public.messages where body='Later'));
update private.abuse_events set occurred_at=occurred_at-interval '25 hours' where action='message';
select pg_temp.abuse_login('sender'); set local role authenticated;
select public.send_conversation_message(pg_temp.abuse_id('conversation'),'Next day');
reset role;
select pg_temp.abuse_assert('ledger discards the student''s entries older than a day',(select count(*)=1 from private.abuse_events where action='message' and user_id=pg_temp.abuse_id('sender')));

-- Reports: retries are free and both kinds share one allowance.
select pg_temp.abuse_login('sender'); set local role authenticated;
select set_config('abuse.report',public.report_listing(pg_temp.abuse_id('listing_a'),'scam',null)::text,true);
select pg_temp.abuse_assert('repeated report returns the same case',(select public.report_listing(pg_temp.abuse_id('listing_a'),'scam',null)=current_setting('abuse.report')::uuid));
select public.report_student(pg_temp.abuse_id('seller'),'spam',null);
select pg_temp.abuse_rejected('listing and student reports share one limit',format('select public.report_listing(%L::uuid,%L,null)',pg_temp.abuse_id('listing_b'),'scam'),'PT429');
select pg_temp.abuse_assert('repeating an active report still works at the limit',(select public.report_listing(pg_temp.abuse_id('listing_a'),'scam',null)=current_setting('abuse.report')::uuid));
reset role;
select pg_temp.abuse_assert('only new reports are counted',(select count(*)=2 from private.abuse_events where action='report' and user_id=pg_temp.abuse_id('sender')));

-- Uploads: deletion gives nothing back; the trusted Storage write is counted.
update private.capacity_controls set pause_signups=true,pause_uploads=true;
select pg_temp.abuse_assert('operator pause refuses signup',private.limit_signups('{}')#>>'{error,http_code}'='429');
select pg_temp.abuse_rejected('operator pause refuses file creation',format('insert into storage.objects(bucket_id,name,owner_id) values(%L,%L,%L)','listing-images','blocked.png',pg_temp.abuse_id('seller')),'42501');
select pg_temp.abuse_assert('clients cannot change capacity controls',not has_table_privilege('authenticated','private.capacity_controls','UPDATE') and not has_table_privilege('anon','private.capacity_controls','UPDATE'));
update private.capacity_controls set pause_signups=false,pause_uploads=false;
select pg_temp.abuse_rejected('storage headroom reserved',format('insert into storage.objects(bucket_id,name,owner_id,metadata) values(%L,%L,%L,%L)','listing-images','large.png',pg_temp.abuse_id('seller'),'{"size":900000000}'),'42501');
select pg_temp.abuse_login('seller'); set local role authenticated;
insert into storage.objects(bucket_id,name,owner_id) values('listing-images',auth.uid()::text||'/'||pg_temp.abuse_id('draft')::text||'/'||gen_random_uuid()::text||'.png',auth.uid()::text);
with erased as(delete from storage.objects where bucket_id='listing-images' and owner_id=auth.uid()::text returning id)
select pg_temp.abuse_assert('student can still delete an unlinked photo',(select count(*)=1 from erased));
reset role;
select pg_temp.abuse_login(null);
insert into storage.objects(bucket_id,name,owner_id,version) values('listing-images',pg_temp.abuse_id('seller')::text||'/'||pg_temp.abuse_id('draft')::text||'/'||gen_random_uuid()::text||'.png',pg_temp.abuse_id('seller')::text,'v1');
update storage.objects set metadata='{"size":1}' where owner_id=pg_temp.abuse_id('seller')::text;
select pg_temp.abuse_assert('trusted Storage write counts for the owner and metadata changes do not',(select count(*)=2 from private.abuse_events where action='listing_photo' and user_id=pg_temp.abuse_id('seller')));
select pg_temp.abuse_rejected('replacing file contents counts as an upload',format('update storage.objects set version=%L where owner_id=%L','v2',pg_temp.abuse_id('seller')),'42501');
select pg_temp.abuse_login('seller'); set local role authenticated;
select pg_temp.abuse_rejected('delete and reupload does not reset the photo limit',format('insert into storage.objects(bucket_id,name,owner_id) values(%L,%L,%L)','listing-images',auth.uid()::text||'/'||pg_temp.abuse_id('draft')::text||'/'||gen_random_uuid()::text||'.png',auth.uid()::text),'42501');
reset role;
select pg_temp.abuse_login('newcomer'); set local role authenticated;
insert into storage.objects(bucket_id,name,owner_id) select 'student-verifications',auth.uid()::text||'/'||gen_random_uuid()::text||'/student-id.png',auth.uid()::text from generate_series(1,2);
select pg_temp.abuse_rejected('unverified student cannot flood school ID uploads',format('insert into storage.objects(bucket_id,name,owner_id) values(%L,%L,%L)','student-verifications',auth.uid()::text||'/'||gen_random_uuid()::text||'/student-id.png',auth.uid()::text),'42501');
insert into storage.objects(bucket_id,name,owner_id) values('avatars',auth.uid()::text||'/'||gen_random_uuid()::text||'.png',auth.uid()::text);
select pg_temp.abuse_rejected('profile photos have their own limit',format('insert into storage.objects(bucket_id,name,owner_id) values(%L,%L,%L)','avatars',auth.uid()::text||'/'||gen_random_uuid()::text||'.png',auth.uid()::text),'42501');
reset role;
select pg_temp.abuse_login(null);
insert into storage.objects(bucket_id,name) select 'listing-images','operator/'||n||'.png' from generate_series(1,4) n;
select pg_temp.abuse_assert('ownerless operator uploads are not limited',(select count(*)=4 from storage.objects where name like 'operator/%'));

-- Sign-ups: answer in the shape Supabase Auth expects from a hook.
set local role supabase_auth_admin;
select set_config('abuse.signup_1',private.limit_signups('{}')::text,true),set_config('abuse.signup_2',private.limit_signups('{}')::text,true);
select set_config('abuse.signup_3',private.limit_signups('{}')::text,true);
reset role;
select pg_temp.abuse_assert('sign-ups within the limit are allowed',current_setting('abuse.signup_1')='{}' and current_setting('abuse.signup_2')='{}');
select pg_temp.abuse_assert('sign-up over the project limit returns 429',(current_setting('abuse.signup_3')::jsonb#>>'{error,http_code}')='429',current_setting('abuse.signup_3'));
delete from auth.users where id=pg_temp.abuse_id('newcomer');
select pg_temp.abuse_assert('deleting an account removes its ledger entries',not exists(select 1 from private.abuse_events where user_id=pg_temp.abuse_id('newcomer')));

select scenario,passed,observed from pg_temp.abuse_results order by scenario;
select '__all_abuse_limit_checks_passed__' as scenario,count(*) as tests_run,bool_and(passed) and count(*)=30 as all_passed from pg_temp.abuse_results;
rollback;
