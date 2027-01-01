-- A shift ends after two consecutive timed-out random assignments. Keep
-- the count with the desk so another tab or a refresh cannot reset it.
alter table public.worker_sessions
  add column if not exists timeout_streak smallint not null default 0
  check (timeout_streak between 0 and 2);

-- The existing claim, answer and release RPCs lock the desk before the question.
-- Only the transaction that actually ends the assignment can record a result.
-- A cancellation is neutral, and a direct commission never enters 'assigned'.
create or replace function public.record_shift_turn()
returns trigger language plpgsql security invoker set search_path=pg_catalog,public,pg_temp as $$
begin
  if new.status='queued' and old.deadline is not null and old.deadline<=now() then
    update worker_sessions
      set timeout_streak=least(timeout_streak+1,2), online=(timeout_streak=0)
      where device_id=old.assigned_device_id and current_question_id=old.id and online;
  elsif new.status='answered' or old.assigned_device_id=any(new.skipped_by) then
    update worker_sessions set timeout_streak=0
      where device_id=old.assigned_device_id and current_question_id=old.id and timeout_streak<>0;
  end if;
  return new;
end;
$$;

revoke execute on function public.record_shift_turn() from public, anon, authenticated;
drop trigger if exists questions_shift_turn on public.questions;
create trigger questions_shift_turn after update of status on public.questions
  for each row when (old.status='assigned' and old.requested_worker_id is null
    and old.assigned_device_id is not null and new.status in ('queued','answered'))
  execute function public.record_shift_turn();

-- Explicitly leaving clears the count. A skip after the deadline is still a timeout.
create or replace function public.release_prompt(p_device uuid,p_question uuid,p_leave boolean)
returns uuid language plpgsql security invoker set search_path=pg_catalog,public,pg_temp as $$
declare
  held uuid;
  owner_id uuid;
begin
  select current_question_id into held from worker_sessions where device_id=p_device for update;
  if not p_leave and held is distinct from p_question then return null; end if;
  if held is not null then
    update questions set status='queued', expires_at=null, assigned_device_id=null, assigned_at=null, deadline=null,
      last_worker_id=p_device, skip_until=now()+interval '90 seconds',
      skipped_by=case when p_leave or deadline<=now() then skipped_by else array_append(skipped_by,p_device) end
      where id=held and assigned_device_id=p_device and status='assigned' returning device_id into owner_id;
  end if;
  update worker_sessions set current_question_id=null, last_seen=now(), online=online and not p_leave,
      timeout_streak=case when p_leave then 0 else timeout_streak end
    where device_id=p_device;
  return owner_id;
end;
$$;

-- Settle overdue work first, so a desk sent offline cannot pick up a third
-- question in the same request. Repeated starts of a live shift are idempotent.
create or replace function public.sync_worker(p_device uuid,p_start boolean,p_claim boolean)
returns jsonb language plpgsql security invoker set search_path=pg_catalog,public,pg_temp as $$
declare
  desk worker_sessions;
  changed uuid[];
  recipient uuid;
begin
  changed := requeue_overdue_prompts();
  if p_start then
    insert into worker_sessions(device_id,online,modes)
      select id,true,case when adult and not restricted then array['normal','photo','draw','voice'] else array['normal'] end
      from devices where id=p_device
      on conflict (device_id) do update set online=true,modes=excluded.modes,last_seen=now(),
        timeout_streak=case when worker_sessions.online then worker_sessions.timeout_streak else 0 end;
  else
    insert into worker_sessions(device_id) values(p_device) on conflict(device_id) do nothing;
  end if;
  select * into desk from worker_sessions where device_id=p_device for update;
  if desk.current_question_id is not null and not exists(
    select 1 from questions where id=desk.current_question_id and assigned_device_id=p_device and status='assigned'
  ) then
    update worker_sessions set current_question_id=null where device_id=p_device returning * into desk;
  end if;
  if desk.online and p_claim and desk.current_question_id is null then
    select id,device_id into desk.current_question_id,recipient from claim_prompt(p_device);
  end if;
  return jsonb_build_object('online',desk.online,'timeout_streak',desk.timeout_streak,
    'modes',desk.modes,'current_question_id',desk.current_question_id,
    'claimed_owner',recipient,'requeued',changed);
end;
$$;

revoke execute on function public.release_prompt(uuid,uuid,boolean), public.sync_worker(uuid,boolean,boolean)
  from public, anon, authenticated;
grant execute on function public.release_prompt(uuid,uuid,boolean), public.sync_worker(uuid,boolean,boolean)
  to service_role;
