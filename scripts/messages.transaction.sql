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
begin
  if has_function_privilege('anon','public.claim_prompt(uuid)','execute')
    or has_function_privilege('authenticated','public.send_prompt(uuid,uuid,text,text,integer,uuid[],text,text)','execute')
    then raise exception 'public grants'; end if;
  insert into devices(id,auth_token,adult,credits) values(asker,gen_random_uuid()::text,true,100),
    (worker,gen_random_uuid()::text,true,100),(other_worker,gen_random_uuid()::text,false,100);
  insert into worker_sessions(device_id,online,modes) values(worker,true,array['normal']), (other_worker,true,array['normal']);
  -- Isolate existing questions from the synthetic workers without changing any real question.
  insert into worker_blocks(device_id,blocked_device_id,scope)
    select distinct test_worker, device_id, 'question' from questions cross join unnest(array[worker,other_worker]) test_worker
    where status = 'queued' on conflict do nothing;
  for level in 1..5 loop
    select * into task from send_prompt(asker,null,'timeout','voice',level,'{}',null,null);
    if task.expires_at <> now() + make_interval(secs=>15*(level+1)) then raise exception 'wrong queue budget'; end if;
    update questions set created_at=now()-interval '2 minutes' where id=task.question_id;
    perform expire_prompts();
    if (select status from questions where id=task.question_id) <> 'expired' then raise exception 'stuck queue'; end if;
  end loop;
  select * into task from send_prompt(asker,null,'prefer voice','voice',2,'{}',null,null);
  select * into claimed from claim_prompt(other_worker);
  if claimed.id is distinct from task.question_id then raise exception 'preference affected matching'; end if;
  perform release_prompt(other_worker,claimed.id,false);
  if exists (select 1 from claim_prompt(other_worker)) then raise exception 'skip assigned back'; end if;
  select * into claimed from claim_prompt(worker);
  if claimed.id is distinct from task.question_id then raise exception 'skip blocked other workers'; end if;
  perform release_prompt(worker,claimed.id,true);
  if (select online from worker_sessions where device_id=worker) then raise exception 'did not sign off'; end if;
  update questions set status='expired' where id=claimed.id;
  update worker_sessions set online=true where device_id=worker;
  select * into task from send_prompt(asker,null,'[图片]','normal',1,'{}','https://example.invalid/image',null);
  if exists(select from claim_prompt(other_worker)) then raise exception 'age gate'; end if;
  update questions set created_at=now()-interval '28 seconds',expires_at=now()+interval '2 seconds' where id=task.question_id;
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
