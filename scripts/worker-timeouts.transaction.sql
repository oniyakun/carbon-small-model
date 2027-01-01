-- Run as service_role. Every fixture is rolled back before the block exits.
do $shift$
declare
  asker uuid:=gen_random_uuid();
  worker uuid:=gen_random_uuid();
  backup uuid:=gen_random_uuid();
  q1 uuid;
  q2 uuid;
  q3 uuid;
  msg uuid;
  snap jsonb;
  before_workers int;
begin
  if has_function_privilege('anon','public.record_shift_turn()','execute')
    or has_function_privilege('authenticated','public.sync_worker(uuid,boolean,boolean)','execute')
    or has_function_privilege('anon','public.release_prompt(uuid,uuid,boolean)','execute')
    then raise exception 'public access to worker state'; end if;

  insert into devices(id,auth_token,adult,credits) values
    (asker,gen_random_uuid()::text,true,100),(worker,gen_random_uuid()::text,true,10),
    (backup,gen_random_uuid()::text,true,10);
  insert into worker_blocks(device_id,blocked_device_id,scope)
    select distinct test_worker, device_id, 'question' from questions cross join unnest(array[worker,backup]) test_worker
    where status in ('queued','assigned') on conflict do nothing;
  before_workers := (queue_summary()->>'workers')::int;

  select question_id into q1 from send_prompt(asker,null,'one','any',1,'{}',null,null);
  select question_id into q2 from send_prompt(asker,null,'two','any',5,'{}',null,null);
  select question_id into q3 from send_prompt(asker,null,'three','any',3,'{}',null,null);
  update questions set created_at=now()-interval '2 days' where id=q1;
  update questions set created_at=now()-interval '1 day' where id=q2;
  snap:=sync_worker(worker,true,true);
  if snap->>'current_question_id' is distinct from q1::text or snap->>'timeout_streak' is distinct from '0'
    then raise exception 'initial start'; end if;
  update questions set deadline=now()-interval '1 second' where id=q1;
  -- Another device can settle our expired work before our own tab refreshes.
  perform sync_worker(asker,false,false);
  snap:=sync_worker(worker,false,true);
  if snap->>'timeout_streak' is distinct from '1' or snap->>'online'<>'true'
    or snap->>'current_question_id' is distinct from q2::text
    then raise exception 'first timeout did not advance to the second question'; end if;
  perform sync_worker(worker,false,true);
  snap:=sync_worker(worker,true,true);
  if snap->>'timeout_streak'<>'1' or snap->>'current_question_id'<>q2::text
    then raise exception 'repeated refresh or duplicate start reset or advanced the streak'; end if;
  update questions set deadline=now()-interval '1 second' where id=q2;
  snap:=sync_worker(worker,false,true);
  if snap->>'online' is distinct from 'false' or snap->>'timeout_streak' is distinct from '2'
    or snap->>'current_question_id' is not null or exists(select 1 from claim_prompt(worker))
    or (queue_summary()->>'workers')::int<>before_workers
    then raise exception 'second timeout must stop the shift before a third claim'; end if;
  if (select count(*) from questions where id in (q1,q2,q3) and status='queued'
    and assigned_device_id is null and deadline is null and expires_at is null)<>3
    or (select credits from devices where id=asker)<>97
    or (select credits from devices where id=worker)<>10
    then raise exception 'timeout lost work or changed balances'; end if;
  snap:=sync_worker(worker,false,true);
  if snap->>'online'<>'false' or snap->>'timeout_streak'<>'2'
    then raise exception 'reopening silently restarted shift'; end if;
  snap:=sync_worker(backup,true,true);
  if snap->>'current_question_id' is distinct from q1::text then raise exception 'backup worker could not claim'; end if;
  perform submit_answer(backup,q1,'received');
  snap:=sync_worker(backup,false,true);
  if snap->>'current_question_id' is distinct from q2::text then raise exception 'second question never returned'; end if;
  perform submit_answer(backup,q2,'also received');
  snap:=sync_worker(worker,true,true);
  if snap->>'timeout_streak'<>'0' or snap->>'online'<>'true'
    or snap->>'current_question_id' is distinct from q3::text then raise exception 'manual restart'; end if;

  -- Late skips count as timeouts, prompt withdrawals and private commissions do not.
  update questions set deadline=now()-interval '1 second' where id=q3;
  perform release_prompt(worker,q3,false);
  perform release_prompt(worker,q3,false);
  if (select timeout_streak from worker_sessions where device_id=worker)<>1 then raise exception 'late or duplicate release'; end if;
  insert into favorite_models(owner_id,worker_id) values (asker,worker);
  select question_id into msg from send_model_prompt(asker,null,worker,'for you','any','{}',null,null);
  perform submit_answer(worker,msg,'direct');
  select question_id into msg from send_prompt(asker,null,'withdraw','any',3,'{}',null,null);
  perform claim_prompt(worker);
  perform cancel_prompt(asker,msg,'assigned',(select assigned_at from questions where id=msg));
  snap:=sync_worker(worker,false,true);
  if snap->>'timeout_streak'<>'1' or snap->>'current_question_id' is not null
    then raise exception 'cancellation or commission changed the streak'; end if;
  select question_id into msg from send_prompt(asker,null,'answer','any',3,'{}',null,null);
  perform claim_prompt(worker);
  perform submit_answer(worker,msg,'on time');
  if (select timeout_streak from worker_sessions where device_id=worker)<>0 then raise exception 'answer failed to reset'; end if;

  select question_id into msg from send_prompt(asker,null,'miss again','any',2,'{}',null,null);
  perform claim_prompt(worker);
  update questions set deadline=now()-interval '1 second' where id=msg;
  perform requeue_overdue_prompts();
  select question_id into msg from send_prompt(asker,null,'skip','any',3,'{}',null,null);
  perform claim_prompt(worker);
  perform release_prompt(worker,msg,false);
  snap:=sync_worker(worker,false,false);
  if snap->>'timeout_streak'<>'0' or snap->>'online'<>'true'
    then raise exception 'timely skip failed to reset'; end if;

  select question_id into msg from send_prompt(asker,null,'manual leave','any',3,'{}',null,null);
  perform claim_prompt(worker);
  update questions set deadline=now()-interval '1 second' where id=msg;
  perform requeue_overdue_prompts();
  perform release_prompt(worker,null,true);
  snap:=sync_worker(worker,false,true);
  if snap->>'timeout_streak'<>'0' or snap->>'online'<>'false' then raise exception 'manual end failed to clear'; end if;
  raise sqlstate 'ZQA17';
exception when sqlstate 'ZQA17' then null;
end;
$shift$;
