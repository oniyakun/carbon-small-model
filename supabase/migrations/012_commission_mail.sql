-- Only an invitation or a new request for a specific project worker may send
-- email. Pending work and delivery receipts contain no message text or address.
create table if not exists account_private.mail_queue (
  event_id uuid primary key references public.notifications(id) on delete cascade,
  user_id uuid not null references account_private.profiles(user_id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  message_id uuid references public.project_messages(id) on delete cascade,
  state text not null default 'pending' check(state in ('pending','sending','sent','failed','cancelled')),
  attempts int not null default 0,
  due_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
alter table account_private.mail_queue enable row level security;
revoke all on account_private.mail_queue from public,anon,authenticated;
create index if not exists mail_queue_due on account_private.mail_queue(due_at)
  where state in ('pending','sending');
create index if not exists mail_queue_user_time on account_private.mail_queue(user_id,created_at desc);
create unique index if not exists mail_invite_once on account_private.mail_queue(project_id) where message_id is null;
create unique index if not exists mail_message_once on account_private.mail_queue(message_id) where message_id is not null;

create or replace function account_private.enqueue_commission()
returns trigger language plpgsql security definer set search_path=pg_catalog,account_private,pg_temp as $$
declare owner uuid;
begin
  select user_id into owner from profiles where device_id=new.device_id and email_reminders for update;
  if not found then return new; end if;
  if exists(select 1 from mail_queue where user_id=owner and created_at>now()-interval '15 minutes'
      and state in ('pending','sending','sent')) then return new; end if;
  insert into mail_queue(event_id,user_id,project_id,message_id)
    select new.id,owner,p.id,(new.data->>'messageId')::uuid from public.projects p
    join public.devices d on d.id=p.worker_device_id
    where p.worker_device_id=new.device_id and p.status='active' and d.accept_dm
      and p.id=(new.data->>'projectId')::uuid
      and (new.kind='project' or exists(select from public.project_messages m
        where m.id=(new.data->>'messageId')::uuid and m.project_id=p.id and m.status='pending'
          and m.role='owner' and m.sender_device_id=p.owner_device_id))
    on conflict do nothing;
  return new;
end;
$$;
drop trigger if exists account_project_mail on public.notifications;
create trigger account_project_mail after insert on public.notifications
  for each row when (new.kind in ('project','project_request'))
  execute function account_private.enqueue_commission();

create or replace function public.account_mail_take(p_budget int)
returns jsonb language plpgsql security definer set search_path=pg_catalog,account_private,pg_temp as $$
declare
  job mail_queue;
  recipient text;
  stop_key uuid;
  day_key text := ((now() at time zone 'UTC')::date)::text;
begin
  update mail_queue set state='cancelled' where state in ('pending','sending') and due_at<=now()
    and (created_at<now()-interval '24 hours' or attempts>=3);
  select * into job from mail_queue where state in ('pending','sending') and due_at<=now()
    order by due_at,event_id limit 1 for update skip locked;
  if not found then return null; end if;
  select u.email,p.unsubscribe_key into recipient,stop_key from profiles p
    join auth.users u on u.id=p.user_id join public.devices d on d.id=p.device_id
    join public.projects pr on pr.worker_device_id=d.id and pr.id=job.project_id
    join public.notifications n on n.id=job.event_id and n.device_id=d.id
    where u.id=job.user_id and u.email_confirmed_at is not null and u.deleted_at is null
      and (u.banned_until is null or u.banned_until<=now())
      and p.email_reminders and d.accept_dm and pr.status='active' and n.read_at is null
      and (job.message_id is null or exists(select 1 from public.project_messages m
        where m.id=job.message_id and m.status='pending' and m.project_id=pr.id));
  if recipient is null or not consume('notify-user/'||day_key||'/'||job.user_id,5,interval '1 day')
    or not consume('notify-all/'||day_key,40,interval '1 day')
    or not consume('mail-total/'||day_key,p_budget,interval '1 day') then
    update mail_queue set state='cancelled' where event_id=job.event_id;
    return '{"skip":true}';
  end if;
  update mail_queue set state='sending', attempts=attempts+1, due_at=now()+interval '5 minutes'
    where event_id=job.event_id;
  return jsonb_build_object('id',job.event_id,'recipient',recipient,'unsubscribe',stop_key);
end;
$$;

create or replace function public.account_mail_done(p_event uuid, p_sent boolean)
returns void language sql security definer set search_path=pg_catalog,account_private,pg_temp as $$
  update mail_queue set state=case when p_sent then 'sent' when attempts>=3 then 'failed' else 'pending' end,
    due_at=now()+interval '2 minutes' where event_id=p_event and state='sending';
$$;

create or replace function public.account_mail_stop(p_token uuid)
returns void language plpgsql security definer set search_path=pg_catalog,account_private,pg_temp as $$
declare owner uuid;
begin
  update profiles set email_reminders=false,unsubscribe_key=gen_random_uuid()
    where unsubscribe_key=p_token returning user_id into owner;
  update mail_queue set state='cancelled' where user_id=owner and state='pending';
end;
$$;

-- A legacy tab cannot regenerate the transfer code once registration wins.
create or replace function account_private.guard_legacy_code()
returns trigger language plpgsql security definer set search_path=pg_catalog,account_private,pg_temp as $$
begin
  if new.login_code is not null and exists(select from profiles where device_id=new.id) then
    raise exception 'ACCOUNT_CHANGED';
  end if;
  return new;
end;
$$;
drop trigger if exists account_legacy_code on public.devices;
create trigger account_legacy_code before update of login_code on public.devices
  for each row execute function account_private.guard_legacy_code();

revoke execute on all functions in schema account_private from public,anon,authenticated;
revoke execute on function public.account_mail_take(int),public.account_mail_done(uuid,boolean),
  public.account_mail_stop(uuid) from public,anon,authenticated;
grant execute on function public.account_mail_take(int),public.account_mail_done(uuid,boolean),
  public.account_mail_stop(uuid) to service_role;
notify pgrst,'reload schema';
