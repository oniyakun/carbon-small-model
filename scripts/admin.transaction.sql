-- Run after migrations with service_role in a transaction. A successful run
-- rolls back its own fixtures even if the outer caller forgets to roll back.
do $test$
declare
  owner_id uuid := gen_random_uuid();
  worker_id uuid := gen_random_uuid();
  chat uuid := gen_random_uuid();
  q uuid := gen_random_uuid();
  a uuid := gen_random_uuid();
  project uuid := gen_random_uuid();
  thread uuid := gen_random_uuid();
  msg uuid := gen_random_uuid();
  ticket uuid := gen_random_uuid();
  appeal uuid;
  complaint uuid;
  session_key text := replace(gen_random_uuid()::text || gen_random_uuid()::text,'-','');
  account text := 'qa-' || left(session_key, 12);
  result jsonb;
  params jsonb;
begin
  if has_function_privilege('anon','public.admin_console(text,text,jsonb)','execute')
    or has_function_privilege('authenticated','public.admin_login_attempt(text,text)','execute')
    or has_function_privilege('anon','public.submit_appeal(uuid,uuid,text)','execute')
    or has_schema_privilege('anon','admin_private','usage') then raise exception 'unexpected grants'; end if;
  if not exists (select 1 from admin_private.accounts) then
    perform public.admin_provision(account,session_key);
  else
    insert into admin_private.accounts(username,password_digest) values(account,session_key);
  end if;
  begin
    perform public.admin_provision(account,session_key);
    raise exception 'second account provisioned';
  exception when raise_exception then if sqlerrm <> 'ADMIN_EXISTS' then raise; end if; end;
  if public.admin_login_attempt(account,account)->>'digest' <> session_key then raise exception 'login'; end if;
  if not public.admin_start_session(account,session_key,session_key,account) then raise exception 'session denied'; end if;
  if public.admin_console(session_key,'session','{}')->>'username' <> account then raise exception 'wrong username'; end if;
  insert into public.devices(id, auth_token, display_name, login_code)
    values (owner_id,gen_random_uuid()::text,'测试提问',gen_random_uuid()::text),
           (worker_id,gen_random_uuid()::text,'测试回答',gen_random_uuid()::text);
  insert into public.rooms(id,device_id,title) values(chat,owner_id,'测试会话');
  insert into public.questions(id,device_id,room_id,text,status,assigned_device_id,answered_at)
    values(q,owner_id,chat,'这是一条测试问题','answered',worker_id,now());
  insert into public.answers(id,worker_device_id,question_id,text) values(a,worker_id,q,'测试回答内容');
  insert into public.projects(id,owner_device_id,worker_device_id) values(project,owner_id,worker_id);
  insert into public.project_threads(id,project_id,created_by) values(thread,project,owner_id);
  insert into public.project_messages(id,project_id,thread_id,sender_device_id,role,text,answer_text,status,answered_at)
    values(msg,project,thread,owner_id,'owner','项目问题','项目回答','answered',now());
  result := public.admin_console(session_key,'overview','{}');
  if jsonb_array_length(result->'series') <> 14 then raise exception 'trend'; end if;
  result := public.admin_console(session_key,'conversations',jsonb_build_object('userId',worker_id));
  if (result->>'total')::int <> 2 then raise exception 'participant'; end if;
  result := public.admin_console(session_key,'conversations',jsonb_build_object('search',a));
  if result#>>'{items,0,id}' <> chat::text then raise exception 'search'; end if;
  result := public.admin_console(session_key,'conversation',jsonb_build_object('source','room','id',chat,'focus',q));
  if result#>>'{turns,0,worker_id}' is distinct from worker_id::text then raise exception 'turn'; end if;
  result := public.admin_console(session_key,'conversation',jsonb_build_object('source','project','id',thread));
  if result#>>'{turns,0,answer_text}' is distinct from '项目回答' then raise exception 'project'; end if;
  result := public.admin_console(session_key,'users',jsonb_build_object('search',owner_id));
  if result::text ~ 'login_code|auth_token|password_digest' or (result->>'total')::int <> 1 then raise exception 'users'; end if;
  result := public.admin_console(session_key,'user',jsonb_build_object('id',worker_id));
  if result::text ~ 'login_code|auth_token|password_digest' then raise exception 'user'; end if;
  perform public.admin_console(session_key,'restriction',jsonb_build_object('id',worker_id,'restricted',true,'note','测试限制'));
  if not (select restricted from public.devices where id=worker_id) then raise exception 'restriction'; end if;
  perform public.admin_console(session_key,'restriction',jsonb_build_object('id',worker_id,'restricted',false,'note','解除限制'));
  insert into public.reports(id,reporter_device_id,target_type,target_id,reason)
    values(ticket,owner_id,'answer',a,'测试举报');
  begin
    perform public.submit_appeal(owner_id,ticket,'错误申诉');
    raise exception 'invalid appeal';
  exception when raise_exception then if sqlerrm <> 'NOT_ALLOWED' then raise; end if; end;
  perform public.submit_appeal(worker_id,ticket,'测试申诉');
  begin
    perform public.submit_appeal(worker_id,ticket,'重复申诉');
    raise exception 'duplicate appeal';
  exception when raise_exception then if sqlerrm <> 'APPEAL_EXISTS' then raise; end if; end;
  select id into appeal from public.appeals where report_id=ticket;
  result := public.admin_console(session_key,'case',jsonb_build_object('id',appeal,'kind','appeal'));
  if result#>>'{evidence,id}' is distinct from q::text or result#>>'{target,id}' is distinct from worker_id::text
    then raise exception 'evidence'; end if;
  params := jsonb_build_object('id',appeal,'kind','appeal','accept',true,'note','申诉理由成立','reportStatus','open','appealCount',1);
  perform public.admin_console(session_key,'review',params);
  if (select status from public.reports where id=ticket) <> 'rejected' or
    (select status from public.appeals where id=appeal) <> 'accepted' then raise exception 'inconsistent decision'; end if;
  begin
    perform public.admin_console(session_key,'review',params);
    raise exception 'duplicate review';
  exception when raise_exception then if sqlerrm <> 'ADMIN_CONFLICT' then raise; end if; end;
  complaint := public.submit_complaint(owner_id,'测试提交一条投诉');
  perform public.admin_console(session_key,'review',jsonb_build_object('id',complaint,'kind','complaint','accept',true,'note','处理完毕'));
  result := public.admin_console(session_key,'cases',jsonb_build_object('search',complaint,'filter','complaint'));
  if result#>>'{items,0,review_note}' is distinct from '处理完毕' then raise exception 'complaint'; end if;
  if not exists (select from public.notifications where device_id=owner_id and kind='complaint_reviewed')
    or not exists (select from public.notifications where device_id=worker_id and kind='appeal_result')
    then raise exception 'notification'; end if;
  insert into public.reports(reporter_device_id,target_type,target_id,reason,subject_device_id)
    values(worker_id,'project_message',msg,'测试项目举报',owner_id) returning id into ticket;
  result := public.admin_console(session_key,'case',jsonb_build_object('id',ticket,'kind','report'));
  if result#>>'{evidence,id}' is distinct from msg::text or result#>>'{target,id}' is distinct from owner_id::text
    then raise exception 'project evidence'; end if;
  perform public.admin_console(session_key,'review',jsonb_build_object('id',ticket,'kind','report',
    'accept',true,'note','项目举报成立','reportStatus','open','appealCount',0));
  perform public.submit_appeal(owner_id,ticket,'原举报需复核');
  select id into appeal from public.appeals where report_id=ticket;
  perform public.admin_console(session_key,'review',jsonb_build_object('id',appeal,'kind','appeal',
    'accept',true,'note','复核后撤回','reportStatus','accepted','appealCount',1));
  if (select status from public.reports where id=ticket) <> 'rejected' then raise exception 'failed reversal'; end if;
  result := public.admin_console(session_key,'audit',jsonb_build_object('search',account));
  if (result->>'total')::int < 7 then raise exception 'audit'; end if;
  perform public.admin_console(session_key,'logout','{}');
  begin
    perform public.admin_console(session_key,'overview','{}');
    raise exception 'session reuse';
  exception when raise_exception then if sqlerrm <> 'ADMIN_UNAUTHORIZED' then raise; end if; end;
  perform public.admin_start_session(account,session_key,session_key,account);
  perform public.admin_console(session_key,'change_password',jsonb_build_object('previous',session_key,'digest','new-test-hash'));
  if exists (select from admin_private.sessions where token_hash = session_key)
    or public.admin_start_session(account,session_key,session_key,account) then raise exception 'old credentials valid'; end if;
  for i in 1..11 loop result := public.admin_login_attempt(account,account); end loop;
  if result->>'limited' is distinct from 'true' then raise exception 'rate limit'; end if;
  raise sqlstate 'ZQA01';
exception when sqlstate 'ZQA01' then null;
end;
$test$;
