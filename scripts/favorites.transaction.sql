-- Everything here, including the example prompts, rolls back at the sentinel.
do $favorites$
declare
  asker uuid:=gen_random_uuid();
  worker uuid:=gen_random_uuid();
  outsider uuid:=gen_random_uuid();
  room uuid:=gen_random_uuid();
  first_id uuid:=gen_random_uuid();
  second_id uuid:=gen_random_uuid();
  first_reply uuid:=gen_random_uuid();
  second_reply uuid:=gen_random_uuid();
  third_reply uuid:=gen_random_uuid();
  msg record;
  result jsonb;
  old_task uuid;
begin
  if has_function_privilege('anon','public.model_inbox(uuid)','execute')
    or has_function_privilege('authenticated','public.add_favorite_model(uuid,uuid)','execute')
    or has_function_privilege('authenticated','public.send_model_prompt(uuid,uuid,uuid,text,text,uuid[],text,text)','execute')
    or has_table_privilege('anon','public.favorite_models','select')
    then raise exception 'public grants'; end if;
  insert into devices(id,auth_token,credits,adult,display_name) values
    (asker,gen_random_uuid()::text,10,true,'提问者'),
    (worker,gen_random_uuid()::text,10,true,'小橘'),
    (outsider,gen_random_uuid()::text,10,true,'小橘');
  insert into rooms(id,device_id) values(room,asker);
  insert into questions(id,room_id,device_id,status,text) values
    (first_id,room,asker,'answered','first'),(second_id,room,asker,'answered','second');
  insert into answers(id,question_id,worker_device_id,text) values
    (first_reply,first_id,worker,'first reply'),(second_reply,second_id,worker,'second reply');
  begin
    perform add_favorite_model(outsider,first_reply);
    raise exception 'unrelated person saved a private answer';
  exception when raise_exception then if sqlerrm <> 'NOT_ALLOWED' then raise; end if; end;
  begin
    perform send_model_prompt(asker,room,worker,'not saved','any','{}',null,null);
    raise exception 'unsaved worker accepted';
  exception when raise_exception then if sqlerrm <> 'MODEL_NOT_SAVED' then raise; end if; end;
  update devices set accept_dm=false where id=worker;
  begin
    perform add_favorite_model(asker,first_reply);
    raise exception 'ignored opt-out';
  exception when raise_exception then if sqlerrm <> 'MODEL_UNAVAILABLE' then raise; end if; end;
  update devices set accept_dm=true where id=worker;
  result:=add_favorite_model(asker,first_reply);
  if result->>'credits'<>'0' or result->'model'->>'id'<>worker::text
    or jsonb_array_length(model_inbox(asker)->'favorites')<>1
    or model_inbox(worker)->>'favoriteCount'<>'1' or model_inbox(outsider)->>'favoriteCount'<>'0'
    or jsonb_array_length(model_inbox(worker)->'projects')<>0
    or exists(select 1 from projects where owner_device_id=asker)
    or (select count(*) from rooms where device_id=asker)<>1
    or (select count(*) from questions where device_id=asker)<>2
    then raise exception 'unexpected side effects of favoriting'; end if;
  begin
    perform add_favorite_model(asker,second_reply);
    raise exception 'same worker saved twice';
  exception when raise_exception then if sqlerrm <> 'ALREADY_FAVORITE' then raise; end if; end;
  if (select count(*) from notifications where device_id=worker)<>1
    or not exists(select 1 from notifications where device_id=worker and kind='model_favorite' and data='{}'::jsonb
      and body='' and title='你被一个人添加为喜欢的小模型了！')
    or (select count(*) from token_ledger where device_id=asker and delta=-10)<>1
    or (select count(*) from favorite_models where owner_id=asker)<>1
    then raise exception 'duplicate debit or non-anonymous notice'; end if;
  update devices set accept_dm=false where id=worker;
  begin
    perform send_model_prompt(asker,room,worker,'closed','any','{}',null,null);
    raise exception 'opt-out ignored after addition';
  exception when raise_exception then if sqlerrm <> 'MODEL_UNAVAILABLE' then raise; end if; end;
  update devices set accept_dm=true where id=worker;
  insert into worker_blocks(device_id,blocked_device_id,scope) values(worker,asker,'dm');
  if can_message_model(asker,worker) then raise exception 'block ignored'; end if;
  delete from worker_blocks where device_id=worker and blocked_device_id=asker;

  insert into worker_sessions(device_id,online) values (worker,true),(outsider,true);
  insert into worker_blocks(device_id,blocked_device_id,scope)
    select distinct test_worker,device_id,'question' from questions cross join unnest(array[worker,outsider]) test_worker
    where status in ('queued','assigned') on conflict do nothing;
  -- The recipient may already be working on an unrelated random assignment.
  select question_id into old_task from send_prompt(outsider,null,'desk task','any',3,'{}',null,null);
  perform claim_prompt(worker);
  select * into msg from send_model_prompt(asker,room,worker,'for you','voice',array[first_id],null,null);
  if msg.room_id<>room or msg.new_credits<>0
    or not exists(select 1 from notifications where device_id=worker and kind='commission'
      and data->>'questionId'=msg.question_id::text)
    or (model_inbox(worker)->'projects'->0->>'pending_count') is distinct from '1'
    or jsonb_array_length(model_inbox(outsider)->'projects')<>0
    or exists(select 1 from claim_prompt(outsider)) then raise exception 'incorrect commission routing'; end if;
  begin
    perform send_model_prompt(asker,room,worker,'duplicate','any','{}','invalid',null);
    raise exception 'duplicate direct message';
  exception when raise_exception then if sqlerrm <> 'ROOM_PENDING' then raise; end if; end;
  begin
    perform send_prompt(asker,room,'random','any',3,'{}',null,null);
    raise exception 'mixed duplicate';
  exception when raise_exception then if sqlerrm <> 'ROOM_PENDING' then raise; end if; end;
  begin
    perform submit_answer(outsider,msg.question_id,'wrong worker');
    raise exception 'unrelated worker replied';
  exception when raise_exception then if sqlerrm <> 'NOT_ASSIGNED' then raise; end if; end;
  perform submit_answer(worker,msg.question_id,'direct reply');
  if (select daily_multimodal_used from devices where id=asker)<>0
    or (select credits from devices where id=worker)<>11
    or (select current_question_id from worker_sessions where device_id=worker) is distinct from old_task
    or not exists(select 1 from questions q join answers a on a.question_id=q.id
      where q.id=msg.question_id and q.room_id=room and a.worker_device_id=worker and q.status='answered')
    then raise exception 'direct reply or independent assignment'; end if;

  select * into msg from send_model_prompt(asker,null,worker,'voice','any','{}',null,'https://example.invalid/voice');
  if msg.room_id=room or (select daily_multimodal_used from devices where id=asker)<>1
    then raise exception 'new conversation or media quota'; end if;
  result:=cancel_prompt(asker,msg.question_id,'queued',null);
  if result->>'refund'<>'0' or result->>'worker' is distinct from worker::text or
    exists(select 1 from notifications where device_id=worker and data->>'questionId'=msg.question_id::text and read_at is null)
    then raise exception 'cancelled commission'; end if;
  begin
    perform submit_answer(worker,msg.question_id,'late');
    raise exception 'answered after cancel';
  exception when raise_exception then if sqlerrm <> 'QUESTION_CANCELLED' then raise; end if; end;

  insert into rooms(device_id) values(outsider) returning id into room;
  insert into questions(room_id,device_id,status,text) values(room,outsider,'answered','third') returning id into first_id;
  insert into answers(id,question_id,worker_device_id,text) values(third_reply,first_id,worker,'third reply');
  update devices set credits=10 where id=outsider;
  perform add_favorite_model(outsider,third_reply);
  if model_inbox(worker)->>'favoriteCount'<>'2' then raise exception 'count distinct owners'; end if;
  raise sqlstate 'ZQA04';
exception when sqlstate 'ZQA04' then null;
end;
$favorites$;
