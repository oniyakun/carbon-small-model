-- All test data, including the non-resolving attachment URLs, is transaction-local.
do $test$
declare
  asker uuid := gen_random_uuid();
  worker uuid := gen_random_uuid();
  other_worker uuid := gen_random_uuid();
  task record;
  claimed questions;
  answered record;
  project record;
  message project_messages;
  level int;
  snapshot jsonb;
  result jsonb;
  late uuid;
begin
  if has_function_privilege('anon','public.claim_prompt(uuid)','execute')
    or has_function_privilege('authenticated','public.cancel_prompt(uuid,uuid,text,timestamptz)','execute')
    or has_function_privilege('anon','public.sync_worker(uuid,boolean,boolean)','execute')
    or has_function_privilege('authenticated','public.send_prompt(uuid,uuid,text,text,integer,uuid[],text,text)','execute')
    then raise exception 'public grants'; end if;
  insert into devices(id,auth_token,adult,credits) values(asker,gen_random_uuid()::text,true,100),
    (worker,gen_random_uuid()::text,true,100),(other_worker,gen_random_uuid()::text,false,100);
  insert into worker_sessions(device_id,online,modes) values(worker,true,array['normal']), (other_worker,true,array['normal']);
  -- Isolate existing questions from the synthetic workers without changing any real question.
  insert into worker_blocks(device_id,blocked_device_id,scope)
    select distinct test_worker, device_id, 'question' from questions cross join unnest(array[worker,other_worker]) test_worker
    where status in ('queued','assigned') on conflict do nothing;
  for level in 1..5 loop
    select * into task from send_prompt(asker,null,'timeout','voice',level,'{}',null,null);
    if task.expires_at is not null then raise exception 'queue must not have a deadline'; end if;
    update questions set created_at=now()-interval '365 days' where id=task.question_id;
    perform expire_prompts();
    if (select status from questions where id=task.question_id) <> 'queued' then raise exception 'premature expiry'; end if;
    begin
      perform cancel_prompt(worker,task.question_id,'queued',null);
      raise exception 'cross-account cancellation';
    exception when raise_exception then if sqlerrm <> 'NOT_ALLOWED' then raise; end if; end;
    result := cancel_prompt(asker,task.question_id,'queued',null);
    if result->>'refund' <> '1' or (select credits from devices where id=asker) <> 100 then raise exception 'missing refund'; end if;
    result := cancel_prompt(asker,task.question_id,'queued',null);
    if result->>'already' <> 'true' or (select credits from devices where id=asker) <> 100
      or (select count(*) from token_ledger where ref_id=task.question_id and reason='question_cancel_refund')<>1
      then raise exception 'duplicate refund'; end if;
  end loop;
  select * into task from send_prompt(asker,null,'[图片]','voice',1,'{}','https://example.invalid/q',null);
  result := cancel_prompt(asker,task.question_id,'queued',null);
  if result->>'refund' <> '2' or (select credits from devices where id=asker) <> 100 then raise exception 'media refund'; end if;
  select * into task from send_prompt(asker,null,'cancel during work','any',3,'{}',null,null);
  snapshot:=sync_worker(worker,true,true);
  if snapshot->>'current_question_id' is distinct from task.question_id::text then raise exception 'failed to claim at shift start'; end if;
  select * into claimed from questions where id=task.question_id;
  begin
    perform cancel_prompt(asker,task.question_id,'queued',null);
    raise exception 'stale cancellation incorrectly confirmed';
  exception when raise_exception then if sqlerrm <> 'PROMPT_CHANGED' then raise; end if; end;
  result := cancel_prompt(asker,task.question_id,'assigned',claimed.assigned_at);
  if result->>'refund' <> '0' or (select credits from devices where id=asker) <> 99
    or (select current_question_id from worker_sessions where device_id=worker) is not null
    then raise exception 'assigned cancellation'; end if;
  begin
    perform submit_answer(worker,task.question_id,'too late');
    raise exception 'answered after cancellation';
  exception when raise_exception then if sqlerrm not in ('NOT_ASSIGNED','QUESTION_CANCELLED') then raise; end if; end;
  select * into task from send_prompt(asker,null,'come back next week','any',3,'{}',null,null);
  late := task.question_id;
  update questions set created_at=now()-interval '7 days' where id=late;
  select * into task from send_prompt(asker,null,'newer question','any',1,'{}',null,null);
  snapshot:=sync_worker(worker,true,true);
  if snapshot->>'current_question_id' is distinct from late::text then raise exception 'not FIFO'; end if;
  update questions set deadline=now()-interval '1 hour' where id=late;
  snapshot:=sync_worker(worker,false,true);
  if snapshot->>'current_question_id' is distinct from task.question_id::text then raise exception 'timed-out worker stuck'; end if;
  if (select status from questions where id=late)<>'queued' then raise exception 'lost after timeout'; end if;
  snapshot:=sync_worker(other_worker,true,true);
  if snapshot->>'current_question_id' is distinct from late::text then raise exception 'timeout not handed off'; end if;
  select * into answered from submit_answer(other_worker,late,'offline answer');
  if not exists(select 1 from notifications where device_id=asker and kind='answer' and read_at is null
    and data->>'questionId'=late::text and data->>'roomId'=(select room_id::text from questions where id=late))
    then raise exception 'missing offline notification'; end if;
  begin
    perform cancel_prompt(asker,late,'queued',null);
    raise exception 'answered question cancelled';
  exception when raise_exception then if sqlerrm <> 'ALREADY_ANSWERED' then raise; end if; end;
  perform cancel_prompt(asker,task.question_id,'assigned',(select assigned_at from questions where id=task.question_id));
  insert into questions(room_id,device_id,text,status,created_at)
    select task.room_id,asker,'history','expired',now()-interval '1 day' from generate_series(1,65);
  if not exists(select from prompt_feed(asker,null) where id=late) then raise exception 'reply hidden by archive'; end if;
  if exists(select from prompt_feed(worker,null) where device_id=asker) then raise exception 'history exposed'; end if;
  select * into task from send_prompt(asker,null,'prefer voice','voice',2,'{}',null,null);
  select * into claimed from claim_prompt(other_worker);
  if claimed.id is distinct from task.question_id then raise exception 'preference affected matching'; end if;
  perform release_prompt(other_worker,claimed.id,false);
  if exists (select 1 from claim_prompt(other_worker)) then raise exception 'skip assigned back'; end if;
  select * into claimed from claim_prompt(worker);
  if claimed.id is distinct from task.question_id then raise exception 'skip blocked other workers'; end if;
  perform release_prompt(worker,claimed.id,true);
  if (select online from worker_sessions where device_id=worker) then raise exception 'did not sign off'; end if;
  if (select status from questions where id=claimed.id)<>'queued' then raise exception 'lost on logout'; end if;
  perform cancel_prompt(asker,claimed.id,'queued',null);
  update worker_sessions set online=true where device_id=worker;
  select * into task from send_prompt(asker,null,'[图片]','normal',1,'{}','https://example.invalid/image',null);
  if exists(select from claim_prompt(other_worker)) then raise exception 'age gate'; end if;
  update questions set created_at=now()-interval '2 days' where id=task.question_id;
  select * into claimed from claim_prompt(worker);
  if claimed.deadline is distinct from now()+interval '30 seconds' or claimed.expires_at <> claimed.deadline then raise exception 'answer budget'; end if;
  select * into answered from submit_answer(worker,claimed.id,'',null,'https://example.invalid/voice');
  select * into project from create_project(asker,worker,claimed.id,answered.answer_id,'seed');
  if (select request_image_url from project_messages where project_id=project.project_id and is_seed)
    is distinct from 'https://example.invalid/image' then raise exception 'seed lost media'; end if;
  select * into message from send_project_prompt(asker,project.project_id,project.thread_id,'[语音]','any',null,'https://example.invalid/audio');
  if message.request_audio_url is null or message.mode <> 'voice' or message.reply_preference <> 'any' then raise exception 'project prompt'; end if;
  if (select request_audio_url from admin_private.turns where id=message.id)
    is distinct from message.request_audio_url then raise exception 'console lost media'; end if;
  raise sqlstate 'ZQA02';
exception when sqlstate 'ZQA02' then null;
end;
$test$;
