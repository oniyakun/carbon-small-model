-- One verified Auth user owns one existing anonymous identity. Business rows
-- keep their original foreign keys, including rooms, answers, projects and credits.
create schema if not exists account_private;
revoke all on schema account_private from public, anon, authenticated;

create table if not exists account_private.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  device_id uuid not null unique references public.devices(id) on delete cascade,
  email_reminders boolean not null default false,
  unsubscribe_key uuid not null unique default gen_random_uuid(),
  created_at timestamptz not null default now()
);

create table if not exists account_private.sessions (
  token_hash text primary key check (token_hash ~ '^[0-9a-f]{64}$'),
  user_id uuid not null references account_private.profiles on delete cascade,
  auth_session_id uuid not null unique,
  expires_at timestamptz not null default now() + interval '30 days'
);
create index if not exists account_session_by_user on account_private.sessions(user_id);
create index if not exists account_session_expiry on account_private.sessions(expires_at);

create table if not exists account_private.flows (
  ticket_hash text primary key,
  action text not null check (action in ('register','reset')),
  email_hash text not null,
  device_id uuid references public.devices on delete cascade,
  expires_at timestamptz not null default now() + interval '10 minutes',
  attempts int not null default 0
);
create index if not exists account_flow_expiry on account_private.flows(expires_at);

create table if not exists account_private.attempts (
  bucket text primary key,
  start_at timestamptz not null default now(),
  hits int not null default 1
);
create index if not exists account_attempt_time on account_private.attempts(start_at);

alter table account_private.profiles enable row level security;
alter table account_private.sessions enable row level security;
alter table account_private.flows enable row level security;
alter table account_private.attempts enable row level security;
revoke all on all tables in schema account_private from public, anon, authenticated;

create or replace function account_private.consume(k text, n int, ttl interval)
returns boolean language plpgsql security definer set search_path=pg_catalog,account_private,pg_temp as $$
declare count_now int;
begin
  insert into attempts(bucket) values(k)
    on conflict(bucket) do update set
      hits = case when attempts.start_at < now()-ttl then 1 else attempts.hits+1 end,
      start_at = case when attempts.start_at < now()-ttl then now() else attempts.start_at end
    returning hits into count_now;
  return count_now <= n;
end;
$$;

-- Rate limits are shared by all serverless instances. No raw email or IP
-- address is persisted in a challenge or rate-limit record.
create or replace function public.account_begin(
  p_action text, p_client text, p_email text, p_email_hash text,
  p_ticket text, p_device uuid, p_budget int
) returns text language plpgsql security definer set search_path=pg_catalog,account_private,pg_temp as $$
declare registered boolean;
begin
  delete from attempts where start_at < now()-interval '1 day';
  if p_action = 'login' then
    if not consume('login-ip/'||p_client,30,interval '10 minutes')
      or not consume('login-mail/'||p_email_hash,12,interval '10 minutes') then return 'limited'; end if;
    return 'ok';
  end if;
  if p_action not in ('register','reset') then raise exception 'ACCOUNT_INVALID'; end if;
  if not consume('send-ip/'||p_client,12,interval '1 hour')
    or not consume('send-cooldown/'||p_email_hash,1,interval '60 seconds')
    or not consume('send-mail/'||p_email_hash,5,interval '1 hour') then return 'limited'; end if;
  select exists(select from profiles p join auth.users u on u.id=p.user_id where lower(u.email)=lower(p_email)) into registered;
  if (p_action='register' and registered) or (p_action='reset' and not registered) then return 'hidden'; end if;
  if p_action='register' and (p_device is null or exists(select 1 from profiles where device_id=p_device))
    then raise exception 'ACCOUNT_CHANGED'; end if;
  if not consume('mail-total/' || (now() at time zone 'UTC')::date, p_budget, interval '1 day')
    then return 'budget'; end if;
  delete from flows where expires_at <= now() or email_hash=p_email_hash;
  insert into flows(ticket_hash,action,email_hash,device_id)
    values(p_ticket,p_action,p_email_hash,case when p_action='register' then p_device end);
  return 'ok';
end;
$$;

create or replace function public.account_attempt(p_ticket text,p_action text,p_email_hash text,p_device uuid)
returns boolean language plpgsql security definer set search_path=pg_catalog,account_private,pg_temp as $$
begin
  update flows set attempts=attempts+1 where ticket_hash=p_ticket and action=p_action
    and email_hash=p_email_hash and expires_at>now() and attempts<5
    and (action='reset' or device_id=p_device);
  return found;
end;
$$;

-- Validate the server-issued Supabase Auth session, and consume the challenge
-- under lock. An existing login never re-parents the second device's guest history.
create or replace function public.account_finish(
  p_action text,p_user uuid,p_auth_session uuid,p_session text,p_ticket text,
  p_email_hash text,p_device uuid,p_guest_token text,p_reminders boolean
) returns uuid language plpgsql security definer set search_path=pg_catalog,account_private,pg_temp as $$
declare
  identity_id uuid;
  flow flows;
begin
  if p_action not in ('register','login','reset') then raise exception 'ACCOUNT_INVALID'; end if;
  perform 1 from auth.users u join auth.sessions s on s.user_id=u.id
    where u.id=p_user and s.id=p_auth_session and u.email_confirmed_at is not null
      and u.deleted_at is null and (u.banned_until is null or u.banned_until <= now())
      and (s.not_after is null or s.not_after>now()) for update of u;
  if not found then raise exception 'ACCOUNT_UNVERIFIED'; end if;
  if p_action <> 'login' then
    delete from flows where ticket_hash=p_ticket and email_hash=p_email_hash and action=p_action
      and attempts between 1 and 5 and expires_at>now() returning * into flow;
    if not found then raise exception 'ACCOUNT_CHALLENGE'; end if;
  end if;
  select device_id into identity_id from profiles where user_id=p_user for update;
  if p_action='register' then
    if identity_id is not null or flow.device_id is distinct from p_device then raise exception 'ACCOUNT_CHANGED'; end if;
    perform 1 from public.devices where id=p_device and auth_token=p_guest_token for update;
    if not found or exists(select 1 from profiles where device_id=p_device) then raise exception 'ACCOUNT_CHANGED'; end if;
    identity_id := p_device;
    -- The original guest cookie and legacy transfer code must both stop working.
    update public.devices set auth_token=gen_random_uuid()::text || gen_random_uuid()::text,
      login_code=null where id=identity_id;
    insert into profiles(user_id,device_id,email_reminders) values(p_user,identity_id,p_reminders);
  elsif identity_id is null then
    raise exception 'ACCOUNT_UNVERIFIED';
  end if;
  if p_action='reset' then delete from sessions where user_id=p_user; end if;
  delete from sessions where expires_at<=now();
  insert into sessions(token_hash,user_id,auth_session_id) values(p_session,p_user,p_auth_session);
  delete from attempts where bucket='login-mail/'||p_email_hash;
  return identity_id;
end;
$$;

-- The app cookie is opaque. It must match a live session in both registries.
-- No contact details go into devices, worker projections, shares or Realtime.
create or replace function public.account_device(p_session text)
returns jsonb language sql stable security definer set search_path=pg_catalog,account_private,pg_temp as $$
  select to_jsonb(visible) from (
    select d.id,d.display_name,d.credits,d.mode,d.revealed,d.adult,d.restricted,d.accept_dm,d.link_global,
      d.model_level,d.model_color,d.stats_answered,d.stats_likes,d.stats_down,d.stats_perf,
      null::text as login_code,d.daily_multimodal_used,d.daily_multimodal_limit,d.daily_date,d.last_daily_bonus,d.created_at,
      jsonb_build_object('emailHint',left(u.email,1)||'***@'||split_part(u.email,'@',2),
        'reminders',p.email_reminders,'registeredAt',p.created_at) as account
    from sessions t join profiles p on p.user_id=t.user_id
    join auth.sessions s on s.id=t.auth_session_id and s.user_id=p.user_id
    join auth.users u on u.id=p.user_id join public.devices d on d.id=p.device_id
    where t.token_hash=p_session and t.expires_at>now() and u.email_confirmed_at is not null
      and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now())
      and (s.not_after is null or s.not_after>now())
  ) visible;
$$;

create or replace function public.account_manage(p_session text,p_action text,p_value boolean)
returns uuid language plpgsql security definer set search_path=pg_catalog,account_private,pg_temp as $$
declare uid uuid; did uuid;
begin
  select p.user_id,p.device_id into uid,did from profiles p join sessions s on s.user_id=p.user_id
    where s.token_hash=p_session and s.expires_at>now() for update of p;
  if uid is null then return null; end if;
  if p_action='logout' then delete from sessions where token_hash=p_session;
  elsif p_action='logout_all' then delete from sessions where user_id=uid;
  elsif p_action='reminders' then
    if public.account_device(p_session) is null then return null; end if;
    update profiles set email_reminders=p_value,unsubscribe_key=case
      when email_reminders is distinct from p_value then gen_random_uuid() else unsubscribe_key end where user_id=uid;
  else raise exception 'ACCOUNT_INVALID'; end if;
  return did;
end;
$$;

revoke execute on all functions in schema account_private from public,anon,authenticated;
revoke execute on function public.account_begin(text,text,text,text,text,uuid,int),
  public.account_attempt(text,text,text,uuid),public.account_finish(text,uuid,uuid,text,text,text,uuid,text,boolean),
  public.account_device(text),public.account_manage(text,text,boolean) from public,anon,authenticated;
grant execute on function public.account_begin(text,text,text,text,text,uuid,int),
  public.account_attempt(text,text,text,uuid),public.account_finish(text,uuid,uuid,text,text,text,uuid,text,boolean),
  public.account_device(text),public.account_manage(text,text,boolean) to service_role;
notify pgrst,'reload schema';
