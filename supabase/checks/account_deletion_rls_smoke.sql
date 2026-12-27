-- Transactional account deletion regressions; synthetic rows, rolled back.
-- Storage and Auth HTTP are not emulated: SQL on storage.objects and
-- auth.users stands in for them.
begin;
-- Hosted Storage refuses SQL deletes without this. Local to this transaction.
select set_config('storage.allow_delete_query', 'true', true);
create temporary table qa_del_people(label text primary key,id uuid not null unique);
insert into qa_del_people select label,gen_random_uuid()
from unnest(array['admin','leaver','friend','busy','reported','held','fresh','suspended']) label;
create temporary table qa_del_rows(label text primary key,id uuid not null unique);
insert into qa_del_rows select label,gen_random_uuid()
from unnest(array['category','sold','available','draft','busy','chat','busychat','verification','heldverification']) label;
create temporary table qa_del_results(scenario text primary key,passed boolean not null);
grant select on qa_del_people,qa_del_rows to authenticated,service_role;
grant select,insert on qa_del_results to authenticated,service_role;
create function pg_temp.ok(p_scenario text,p_passed boolean) returns void language sql set search_path='' as $$
  insert into pg_temp.qa_del_results values(p_scenario,coalesce(p_passed,false)); $$;
create function pg_temp.rejected(p_scenario text,p_sql text,p_state text) returns void language plpgsql set search_path='' as $$
begin
  begin execute p_sql; perform pg_temp.ok(p_scenario,false);
  exception when others then perform pg_temp.ok(p_scenario,sqlstate=p_state); end;
end; $$;
create function pg_temp.who(p_label text) returns uuid language sql stable set search_path='' as $$ select id from pg_temp.qa_del_people where label=p_label $$;
create function pg_temp.item(p_label text) returns uuid language sql stable set search_path='' as $$ select id from pg_temp.qa_del_rows where label=p_label $$;
create function pg_temp.act_as(p_label text) returns void language sql set search_path='' as $$
  select set_config('request.jwt.claim.sub',coalesce(pg_temp.who(p_label)::text,''),true),
    set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.who(p_label),'role','authenticated')::text,true); $$;
grant execute on function pg_temp.ok(text,boolean),pg_temp.rejected(text,text,text),pg_temp.who(text),pg_temp.item(text),pg_temp.act_as(text) to authenticated,service_role;

insert into auth.users(id,aud,role,email,email_confirmed_at,raw_user_meta_data)
select id,'authenticated','authenticated','qa-del-'||id::text||'@example.invalid',now(),
  jsonb_build_object('full_name','Deletion QA '||label,'student_id_number','QAD-'||replace(id::text,'-',''),'course','BSCS','year_level',1) from qa_del_people;
insert into storage.objects(bucket_id,name,owner_id)
select 'student-verifications',pg_temp.who(v.owner)::text||'/'||pg_temp.item(v.row_label)::text||'/student-id.png',pg_temp.who(v.owner)::text
from (values('verification','leaver'),('heldverification','held')) v(row_label,owner);
insert into public.verifications(id,user_id,full_name_snapshot,student_id_number_snapshot,course_snapshot,year_level_snapshot,document_path)
select pg_temp.item(v.row_label),pg_temp.who(v.owner),'Deletion QA','QAD-1','BSCS',1,pg_temp.who(v.owner)::text||'/'||pg_temp.item(v.row_label)::text||'/student-id.png'
from (values('verification','leaver'),('heldverification','held')) v(row_label,owner);
update public.verifications set status='approved',reviewed_by=pg_temp.who('admin'),reviewed_at=now() where id in (pg_temp.item('verification'),pg_temp.item('heldverification'));
update public.profiles set verification_status='verified' where id in (select id from qa_del_people);
update public.profiles set role='admin' where id=pg_temp.who('admin');
update public.profiles set account_status='suspended' where id=pg_temp.who('suspended');
insert into public.categories(id,name,slug) values(pg_temp.item('category'),'Deletion QA','deletion-qa-'||pg_temp.item('category')::text);
insert into public.listings(id,seller_id,category_id,title,description,price,condition,status)
select pg_temp.item(v.label),pg_temp.who(v.owner),pg_temp.item('category'),'Deletion QA '||v.label,'Synthetic listing with a private detail.',10,'good',v.status
from (values('sold','leaver','sold'),('available','leaver','available'),('draft','leaver','draft'),('busy','busy','reserved')) v(label,owner,status);
insert into storage.objects(bucket_id,name,owner_id)
select 'listing-images',pg_temp.who('leaver')::text||'/'||pg_temp.item('available')::text||'/'||gen_random_uuid()::text||'.png',pg_temp.who('leaver')::text
union all select 'avatars',pg_temp.who('leaver')::text||'/'||gen_random_uuid()::text||'.png',pg_temp.who('leaver')::text
union all select 'avatars',pg_temp.who('friend')::text||'/'||gen_random_uuid()::text||'.png',pg_temp.who('friend')::text;
insert into public.listing_images(listing_id,storage_path,is_cover,sort_order)
select pg_temp.item('available'),name,true,0 from storage.objects where bucket_id='listing-images' and owner_id=pg_temp.who('leaver')::text;
update public.profiles set avatar_path=(select name from storage.objects where bucket_id='avatars' and owner_id=pg_temp.who('leaver')::text) where id=pg_temp.who('leaver');
insert into public.conversations(id,listing_id,buyer_id,seller_id) values
  (pg_temp.item('chat'),pg_temp.item('sold'),pg_temp.who('friend'),pg_temp.who('leaver'));
insert into public.messages(conversation_id,sender_id,body) values
  (pg_temp.item('chat'),pg_temp.who('leaver'),'From the leaver'),(pg_temp.item('chat'),pg_temp.who('friend'),'From the friend');
insert into public.reservations(listing_id,buyer_id,seller_id,status,responded_at,completed_at) values
  (pg_temp.item('sold'),pg_temp.who('friend'),pg_temp.who('leaver'),'completed',now(),now()),
  (pg_temp.item('busy'),pg_temp.who('friend'),pg_temp.who('busy'),'accepted',now(),null);
insert into public.favorites(user_id,listing_id) values(pg_temp.who('leaver'),pg_temp.item('busy'));

set local role authenticated;
select pg_temp.act_as('leaver');
select pg_temp.ok('no request exists at first',public.get_account_deletion_request() is null);
select pg_temp.ok('a student can ask for deletion',public.request_account_deletion() is not null);
select pg_temp.ok('asking again keeps the first request',public.request_account_deletion()=public.get_account_deletion_request());
select pg_temp.ok('asking changes nothing yet',(select full_name is not null and account_status='active' from public.profiles where id=pg_temp.who('leaver')));
select pg_temp.ok('a student can cancel',public.cancel_account_deletion());
select pg_temp.ok('a cancelled request is gone',public.get_account_deletion_request() is null);
select pg_temp.ok('cancelling twice reports nothing to cancel',not public.cancel_account_deletion());
select public.request_account_deletion();
select pg_temp.act_as('friend');
select pg_temp.ok('another student cannot see the request',public.get_account_deletion_request() is null);
select pg_temp.ok('another student cannot cancel it',not public.cancel_account_deletion());
select pg_temp.rejected('an open reservation as buyer prevents a request','select public.request_account_deletion()','P0001');
select pg_temp.act_as('busy');
select pg_temp.rejected('an open reservation as seller prevents a request','select public.request_account_deletion()','P0001');
select pg_temp.act_as('suspended');
select pg_temp.rejected('a suspended student cannot request','select public.request_account_deletion()','42501');
select pg_temp.act_as('admin');
select pg_temp.rejected('an administrator cannot request','select public.request_account_deletion()','42501');
select pg_temp.act_as(label) from (values('reported')) v(label);
select public.request_account_deletion();
select pg_temp.act_as('held');
select public.request_account_deletion();
select pg_temp.act_as('fresh');
select public.request_account_deletion();
select pg_temp.rejected('students cannot list due accounts','select public.list_due_account_deletions(0)','42501');
select pg_temp.rejected('students cannot start a deletion','select public.start_account_deletion(gen_random_uuid(),0)','42501');
select pg_temp.rejected('students cannot list files','select public.list_account_files(gen_random_uuid())','42501');
select pg_temp.rejected('students cannot erase accounts','select public.erase_account(gen_random_uuid())','42501');
select pg_temp.rejected('students cannot confirm a deletion','select public.confirm_account_deletion(gen_random_uuid())','42501');
select pg_temp.rejected('students cannot read deletion counts','select public.account_deletion_summary(14,30)','42501');
reset role;

insert into public.student_reports(reporter_id,subject_id,reason) values(pg_temp.who('friend'),pg_temp.who('reported'),'scam');
update private.account_deletion_requests set requested_at=now()-interval '15 days' where user_id<>pg_temp.who('fresh');

set local role service_role;
select public.set_school_id_control(pg_temp.item('heldverification'),'hold','CASE-1');
select pg_temp.ok('only waited requests are due, with their blockers',
  (select jsonb_object_agg(p.label,coalesce(d.blocker,'none'))='{"leaver":"none","reported":"review","held":"review"}'::jsonb
   from public.list_due_account_deletions(14) d join qa_del_people p on p.id=d.user_id));
select pg_temp.rejected('a missing waiting period is refused','select public.list_due_account_deletions(null)','22023');
select pg_temp.ok('a request still waiting cannot start',not public.start_account_deletion(pg_temp.who('fresh'),14));
select pg_temp.ok('an open report stops a deletion',not public.start_account_deletion(pg_temp.who('reported'),14));
select pg_temp.ok('a school ID hold stops a deletion',not public.start_account_deletion(pg_temp.who('held'),14));
select pg_temp.ok('a student without a request cannot be deleted',not public.start_account_deletion(pg_temp.who('friend'),0) and not public.erase_account(pg_temp.who('friend')));
select pg_temp.ok('files are not listed before the start',not exists(select 1 from public.list_account_files(pg_temp.who('leaver'))));
select pg_temp.ok('erasing needs a start',not public.erase_account(pg_temp.who('leaver')));
select pg_temp.ok('a due request can start',public.start_account_deletion(pg_temp.who('leaver'),14));
select pg_temp.ok('starting again continues an interrupted run',public.start_account_deletion(pg_temp.who('leaver'),14));
select pg_temp.ok('only the leaving student''s files are listed',(select count(*)=3 and bool_and(name like pg_temp.who('leaver')::text||'/%') from public.list_account_files(pg_temp.who('leaver'))));
select pg_temp.ok('erasing is refused while files remain',not public.erase_account(pg_temp.who('leaver')));
reset role;
set local role authenticated;
select pg_temp.act_as('leaver');
select pg_temp.ok('a started deletion cannot be cancelled',not public.cancel_account_deletion() and public.get_account_deletion_request() is not null);
reset role;
delete from storage.objects where owner_id=pg_temp.who('leaver')::text;
select set_config('request.jwt.claim.sub','',true),set_config('request.jwt.claims','{}',true);
set local role service_role;
select pg_temp.ok('erasing succeeds once files are gone',public.erase_account(pg_temp.who('leaver')));
select pg_temp.ok('erasing twice is safe',public.erase_account(pg_temp.who('leaver')));
select pg_temp.ok('the end is refused while the login exists',not public.confirm_account_deletion(pg_temp.who('leaver')));
select pg_temp.ok('an interrupted deletion stays due',exists(select 1 from public.list_due_account_deletions(14) where user_id=pg_temp.who('leaver') and blocker is null)
  and public.start_account_deletion(pg_temp.who('leaver'),14));
reset role;
update auth.users set deleted_at=now() where id=pg_temp.who('leaver');
set local role service_role;
select pg_temp.ok('the end is recorded once the login is gone',public.confirm_account_deletion(pg_temp.who('leaver')));
select pg_temp.ok('a finished deletion is no longer due',not exists(select 1 from public.list_due_account_deletions(0) where user_id=pg_temp.who('leaver')));
select pg_temp.ok('the summary counts each state',(select s->>'waiting'='3' and s->>'blocked'='2' and s->>'due'='0' and s->>'finished'='1' and s->>'overdue'='0' from public.account_deletion_summary(14,30) s));
reset role;

select pg_temp.ok('the profile keeps no personal detail',(select full_name is null and student_id_number is null and course is null and year_level is null
  and avatar_path is null and verification_status='unverified' and account_status='disabled' from public.profiles where id=pg_temp.who('leaver')));
select pg_temp.ok('the review record favorites and notices are gone',not exists(select 1 from public.verifications where user_id=pg_temp.who('leaver'))
  and not exists(select 1 from public.favorites where user_id=pg_temp.who('leaver')) and not exists(select 1 from public.notifications where user_id=pg_temp.who('leaver')));
select pg_temp.ok('listings are removed without their description photos or drafts',(select count(*)=2 and bool_and(status='removed' and description not like '%private detail%') from public.listings where seller_id=pg_temp.who('leaver'))
  and not exists(select 1 from public.listing_images i join public.listings l on l.id=i.listing_id where l.seller_id=pg_temp.who('leaver')));
select pg_temp.ok('the other student keeps the chat and the reservation',(select count(*)=2 from public.messages where conversation_id=pg_temp.item('chat'))
  and exists(select 1 from public.reservations where listing_id=pg_temp.item('sold') and status='completed'));
select pg_temp.ok('other students are untouched',(select count(*)=1 from storage.objects where owner_id=pg_temp.who('friend')::text)
  and (select full_name is not null and account_status='active' from public.profiles where id=pg_temp.who('friend')));
set local role authenticated;
select pg_temp.act_as('friend');
select pg_temp.ok('the other student sees the chat without a name',(select count(*)=1 and bool_and(other_user_name='Former UC Student' and not can_send) from public.get_my_conversation_summaries() where conversation_id=pg_temp.item('chat')));
select pg_temp.ok('the deleted account is not a visible seller',not exists(select 1 from public.marketplace_profiles where id=pg_temp.who('leaver')));
reset role;
insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data) select gen_random_uuid(),'qa-del-again@example.invalid',now(),
  jsonb_build_object('full_name','Deletion QA again','student_id_number','QAD-'||replace(pg_temp.who('leaver')::text,'-',''),'course','BSCS','year_level',1);
select pg_temp.ok('the student ID can register again',exists(select 1 from public.profiles where student_id_number='QAD-'||upper(replace(pg_temp.who('leaver')::text,'-','')) and id<>pg_temp.who('leaver')));
select pg_temp.ok('nobody can read the request table',not exists(select 1 from unnest(array['anon','authenticated','service_role']) r where has_table_privilege(r,'private.account_deletion_requests','SELECT,INSERT,UPDATE,DELETE')));
select count(*) as tests_run,count(*) filter(where passed) as tests_passed,bool_and(passed) as all_passed,
  coalesce(jsonb_agg(jsonb_build_object('scenario',scenario)) filter(where not passed),'[]') as failures from qa_del_results;
rollback;
