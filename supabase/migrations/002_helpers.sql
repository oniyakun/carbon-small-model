create or replace function public.spend_credits(
  p_device uuid,
  p_amount integer,
  p_reason text,
  p_ref uuid default null
)
returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_credits integer;
begin
  if p_amount < 0 then raise exception 'INVALID_AMOUNT'; end if;
  select credits into v_credits from devices where id = p_device for update;
  if v_credits is null then raise exception 'DEVICE_NOT_FOUND'; end if;
  if v_credits < p_amount then raise exception 'INSUFFICIENT_CREDITS'; end if;
  update devices set credits = credits - p_amount where id = p_device
  returning credits into v_credits;
  if p_amount > 0 then
    insert into token_ledger(device_id, delta, reason, ref_id)
    values (p_device, -p_amount, p_reason, p_ref);
  end if;
  return v_credits;
end;
$$;

create or replace function public.add_credits(
  p_device uuid,
  p_amount integer,
  p_reason text,
  p_ref uuid default null
)
returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_credits integer;
begin
  if p_amount < 0 then raise exception 'INVALID_AMOUNT'; end if;
  update devices set credits = credits + p_amount where id = p_device
  returning credits into v_credits;
  if v_credits is null then raise exception 'DEVICE_NOT_FOUND'; end if;
  if p_amount > 0 then
    insert into token_ledger(device_id, delta, reason, ref_id)
    values (p_device, p_amount, p_reason, p_ref);
  end if;
  return v_credits;
end;
$$;

create or replace function public.start_call(
  p_question uuid,
  p_caller uuid
)
returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into call_sessions(question_id, caller_device_id, status)
  values (p_question, p_caller, 'ringing')
  on conflict (question_id) do nothing;
end;
$$;

create or replace function public.accept_call(
  p_question uuid,
  p_worker uuid
)
returns void
language plpgsql security definer set search_path = public as $$
begin
  update call_sessions
  set worker_device_id = p_worker, status = 'accepted'
  where question_id = p_question;
  update questions
  set assigned_device_id = p_worker, status = 'assigned',
      assigned_at = coalesce(assigned_at, now()),
      deadline = coalesce(deadline, now() + interval '10 minutes')
  where id = p_question and mode = 'call' and status <> 'answered';
  update worker_sessions
  set current_question_id = p_question, last_seen = now()
  where device_id = p_worker;
end;
$$;

create or replace function public.mark_call_connected(
  p_question uuid,
  p_device uuid
)
returns void
language plpgsql security definer set search_path = public as $$
begin
  update call_sessions
  set status = 'connected', connected_at = coalesce(connected_at, now())
  where question_id = p_question
    and (caller_device_id = p_device or worker_device_id = p_device);
end;
$$;
