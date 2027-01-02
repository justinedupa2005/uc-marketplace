-- Transactional school ID retention regressions; synthetic rows, rolled back.
-- Storage HTTP is not emulated: a DELETE on storage.objects stands in for it.
begin;
create temporary table qa_ret_people(label text primary key,id uuid not null unique);
insert into qa_ret_people select label,gen_random_uuid() from unnest(array['admin','old','recent','pending','held','erase','closed','upload']) label;
create temporary table qa_ret_docs(label text primary key,id uuid not null unique,path text not null unique);
insert into qa_ret_docs select doc.label,doc.id,person.id::text||'/'||doc.id::text||'/student-id.png'
from (select label,gen_random_uuid() id,owner from (values ('old','old'),('recent','recent'),('pending','pending'),('held','held'),('erase','erase'),('closed','closed'),('abandoned','upload'),('fresh','upload')) v(label,owner)) doc
join qa_ret_people person on person.label=doc.owner;
create temporary table qa_ret_results(scenario text primary key,passed boolean not null);
grant select on qa_ret_people,qa_ret_docs to authenticated,service_role;
grant select,insert on qa_ret_results to authenticated,service_role;
create function pg_temp.ok(p_scenario text,p_passed boolean) returns void language sql set search_path='' as $$
  insert into pg_temp.qa_ret_results values(p_scenario,coalesce(p_passed,false)); $$;
create function pg_temp.rejected(p_scenario text,p_sql text,p_state text) returns void language plpgsql set search_path='' as $$
begin
  begin execute p_sql; perform pg_temp.ok(p_scenario,false);
  exception when others then perform pg_temp.ok(p_scenario,sqlstate=p_state); end;
end; $$;
create function pg_temp.doc(p_label text) returns text language sql stable set search_path='' as $$ select path from pg_temp.qa_ret_docs where label=p_label $$;
create function pg_temp.vid(p_label text) returns uuid language sql stable set search_path='' as $$ select id from pg_temp.qa_ret_docs where label=p_label $$;
grant execute on function pg_temp.ok(text,boolean),pg_temp.rejected(text,text,text),pg_temp.doc(text),pg_temp.vid(text) to authenticated,service_role;

insert into auth.users(id,aud,role,email,email_confirmed_at,raw_user_meta_data)
select id,'authenticated','authenticated','qa-ret-'||id::text||'@example.invalid',now(),jsonb_build_object('policy_version','2027-01-02','full_name','Retention QA '||label,'student_id_number','QAR-'||replace(id::text,'-',''),'course','BSCS','year_level',1) from qa_ret_people;
update public.profiles set role='admin',verification_status='verified' where id=(select id from qa_ret_people where label='admin');
insert into storage.objects(bucket_id,name,owner_id,created_at)
select 'student-verifications',path,split_part(path,'/',1),case when label in ('abandoned','closed') then now()-interval '3 days' else now() end from qa_ret_docs;
insert into public.verifications(id,user_id,full_name_snapshot,student_id_number_snapshot,course_snapshot,year_level_snapshot,document_path,submitted_at)
select id,split_part(path,'/',1)::uuid,'Retention QA','QAR-1','BSCS',1,path,now()-interval '60 days' from qa_ret_docs where label not in ('abandoned','fresh');
update public.verifications v set status=case when d.label='old' then 'rejected' else 'approved' end,
  rejection_reason=case when d.label='old' then 'Synthetic rejection' end,
  reviewed_by=(select id from qa_ret_people where label='admin'),
  reviewed_at=now()-case when d.label in ('old','held') then interval '31 days' when d.label='erase' then interval '8 days' else interval '6 days' end
from qa_ret_docs d where d.id=v.id and d.label<>'pending';
create temporary table qa_ret_before as select (select count(*) from public.notifications) as notices,
  (select verification_status from public.profiles where id=(select id from qa_ret_people where label='old')) as status;

set local role service_role;
select pg_temp.ok('due list holds only expired reviews and abandoned uploads',
  (select array_agg(document_path||reason order by document_path)=(select array_agg(x order by x) from unnest(array[pg_temp.doc('old')||'retention',pg_temp.doc('held')||'retention',pg_temp.doc('abandoned')||'abandoned']) x) from public.list_due_school_ids(30,24) where document_path in (select path from qa_ret_docs)));
select pg_temp.ok('seven-day schedule distinguishes six and eight day reviews',
  exists(select 1 from public.list_due_school_ids(7,24) where document_path=pg_temp.doc('erase'))
  and not exists(select 1 from public.list_due_school_ids(7,24) where document_path=pg_temp.doc('recent')));
select public.set_school_id_control(pg_temp.vid('held'),'hold','CASE-1');
select public.set_school_id_control(pg_temp.vid('erase'),'erase','REQ-1');
select public.set_school_id_control(pg_temp.vid('pending'),'erase','REQ-2');
select pg_temp.ok('hold removes an image from the due list',not exists(select 1 from public.list_due_school_ids(30,24) where document_path=pg_temp.doc('held')));
select pg_temp.ok('held image cannot be claimed',not public.claim_school_id_deletion(pg_temp.doc('held'),30,24));
select pg_temp.ok('early request makes a reviewed image due',(select reason='request' from public.list_due_school_ids(30,24) where document_path=pg_temp.doc('erase')));
select pg_temp.ok('pending image is never claimable, even with a request and zero days',not public.claim_school_id_deletion(pg_temp.doc('pending'),0,0));
select pg_temp.ok('recent review and fresh upload are not claimable',not public.claim_school_id_deletion(pg_temp.doc('recent'),30,24) and not public.claim_school_id_deletion(pg_temp.doc('fresh'),30,24));
select pg_temp.ok('single-image filter returns only that image',(select count(*)=1 and min(document_path)=pg_temp.doc('recent') from public.list_due_school_ids(0,24,200,pg_temp.vid('recent'))));
select pg_temp.rejected('null retention period is refused','select public.list_due_school_ids(null,24)','22023');
select pg_temp.rejected('request cannot override a hold',format('select public.set_school_id_control(%L,%L,%L)',pg_temp.vid('held'),'erase','REQ-3'),'P0001');
select pg_temp.ok('expired image can be claimed',public.claim_school_id_deletion(pg_temp.doc('old'),30,24));
select pg_temp.ok('confirmation is refused while the file still exists',not public.confirm_school_id_deletion(pg_temp.doc('old')));
select pg_temp.rejected('hold is refused after a claim',format('select public.set_school_id_control(%L,%L,%L)',pg_temp.vid('old'),'hold','CASE-2'),'P0001');
select pg_temp.ok('unconfirmed claim stays on the due list',exists(select 1 from public.list_due_school_ids(365,24) where document_path=pg_temp.doc('old')));
delete from storage.objects where bucket_id='student-verifications' and name=pg_temp.doc('old');
select pg_temp.ok('interrupted run can still be confirmed',exists(select 1 from public.list_due_school_ids(30,24) where document_path=pg_temp.doc('old')) and public.confirm_school_id_deletion(pg_temp.doc('old')));
select pg_temp.ok('confirmation is not repeated',not public.confirm_school_id_deletion(pg_temp.doc('old')));
reset role;
select pg_temp.ok('review record survives with its deletion time',(select status='rejected' and rejection_reason is not null and document_deleted_at is not null from public.verifications where id=pg_temp.vid('old')));
select pg_temp.ok('deletion keeps the account status and sends no notice',
  (select notices=(select count(*) from public.notifications) and status=(select verification_status from public.profiles where id=(select id from qa_ret_people where label='old')) from qa_ret_before));
insert into storage.objects(bucket_id,name,owner_id) values('student-verifications',pg_temp.doc('old'),split_part(pg_temp.doc('old'),'/',1));
select pg_temp.ok('image brought back by a restore is due again',exists(select 1 from public.list_due_school_ids(30,24) where document_path=pg_temp.doc('old')) and public.claim_school_id_deletion(pg_temp.doc('old'),30,24));
update public.profiles set verification_status='verified' where id=(select id from qa_ret_people where label='erase');
select pg_temp.ok('approved image can be claimed',public.claim_school_id_deletion(pg_temp.doc('erase'),7,24));
delete from storage.objects where bucket_id='student-verifications' and name=pg_temp.doc('erase');
select pg_temp.ok('approved image removal confirmed',public.confirm_school_id_deletion(pg_temp.doc('erase')));
select pg_temp.ok('verified badge survives image removal',(select verification_status='verified' from public.profiles where id=(select id from qa_ret_people where label='erase')));
delete from auth.users where id=(select id from qa_ret_people where label='closed');
select pg_temp.ok('closed account image becomes due',(select reason='abandoned' from public.list_due_school_ids(30,24) where document_path=pg_temp.doc('closed')));
delete from auth.users where id=(select id from qa_ret_people where label='held');
select pg_temp.ok('hold outlives a closed account and can be released',not public.claim_school_id_deletion(pg_temp.doc('held'),30,0));
select public.set_school_id_control(pg_temp.vid('held'),null);
select pg_temp.ok('released image is due',public.claim_school_id_deletion(pg_temp.doc('held'),30,0));
select pg_temp.ok('abandoned upload can be claimed',public.claim_school_id_deletion(pg_temp.doc('abandoned'),30,24));
select set_config('request.jwt.claim.sub',(select id::text from qa_ret_people where label='upload'),true);
set local role authenticated;
select pg_temp.rejected('claimed upload can no longer be submitted',format('select public.submit_verification(%L,%L,''2027-01-02'')',pg_temp.vid('abandoned'),pg_temp.doc('abandoned')),'23514');
select pg_temp.rejected('old policy rejected',format('select public.submit_verification(%L,%L,''old'')',pg_temp.vid('fresh'),pg_temp.doc('fresh')),'22023');
select pg_temp.rejected('legacy submission cannot bypass consent',format('select private.submit_verification(%L,%L)',pg_temp.vid('fresh'),pg_temp.doc('fresh')),'42501');
select pg_temp.ok('ordinary submission still works',public.submit_verification(pg_temp.vid('fresh'),pg_temp.doc('fresh'),'2027-01-02')=pg_temp.vid('fresh'));
select pg_temp.rejected('students and admins cannot list due images','select public.list_due_school_ids(30,24)','42501');
select pg_temp.rejected('students and admins cannot claim','select public.claim_school_id_deletion(''x'',0,0)','42501');
select pg_temp.rejected('students and admins cannot confirm','select public.confirm_school_id_deletion(''x'')','42501');
select pg_temp.rejected('students and admins cannot set controls','select public.set_school_id_control(gen_random_uuid(),null)','42501');
select pg_temp.rejected('students and admins cannot read retention counts','select public.school_id_retention_summary(30,24,7,14)','42501');
select pg_temp.rejected('clients cannot write the deletion time','update public.verifications set document_deleted_at=now()','42501');
reset role;
select pg_temp.ok('submission has a private receipt',exists(select 1 from private.verification_receipts where verification_id=pg_temp.vid('fresh') and policy_version='2027-01-02' and accepted_at is not null));
update auth.users set raw_user_meta_data='{}' where id=(select id from qa_ret_people where label='upload');
select pg_temp.ok('editing metadata cannot rewrite registration',exists(select 1 from private.registration_receipts where user_id=(select id from qa_ret_people where label='upload') and policy_version='2027-01-02'));
update auth.users set deleted_at=now() where id=(select id from qa_ret_people where label='upload');
select pg_temp.ok('soft deletion erases registration receipt',not exists(select 1 from private.registration_receipts where user_id=(select id from qa_ret_people where label='upload')));
select pg_temp.ok('no client or anonymous access to the private tables',not exists(select 1 from unnest(array['anon','authenticated','service_role']) r cross join unnest(array['private.registration_receipts','private.verification_receipts','private.school_id_controls','private.school_id_deletions']) t where has_table_privilege(r,t,'SELECT,INSERT,UPDATE,DELETE')));
select count(*) as tests_run,count(*) filter(where passed) as tests_passed,bool_and(passed) as all_passed,
  coalesce(jsonb_agg(jsonb_build_object('scenario',scenario)) filter(where not passed),'[]') as failures from qa_ret_results;
rollback;
