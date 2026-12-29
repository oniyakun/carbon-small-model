-- A worker may change, but another turn cannot start until this one ends.
-- A conflicting writer rolls back its question, debit and ledger entry together.
create unique index if not exists questions_one_pending_per_room
  on public.questions(room_id) where status in ('queued','assigned');

create or replace function public.send_prompt(
  p_device uuid, p_room uuid, p_text text, p_preference text, p_level integer,
  p_context uuid[], p_image text, p_audio text
) returns table(question_id uuid, room_id uuid, new_credits integer, expires_at timestamptz)
language plpgsql security invoker set search_path = pg_catalog, public, pg_temp as $$
declare
  sent record;
  actual text := case when p_image is not null then 'photo' when p_audio is not null then 'voice' else 'normal' end;
begin
  if p_image is not null and p_audio is not null then raise exception 'INVALID_MEDIA'; end if;
  if p_room is not null then
    if not exists(select 1 from rooms where id = p_room and device_id = p_device) then
      raise exception 'NOT_ALLOWED';
    end if;
    -- Take the same balance lock as create_question before the pending check.
    -- A second tab sees the first commit even when it spent the last credit.
    perform 1 from devices where id = p_device for update;
    if exists(select 1 from questions q where q.room_id = p_room and q.status in ('queued','assigned')) then
      raise exception 'ROOM_PENDING';
    end if;
  end if;
  select * into sent from create_question(p_device,p_room,p_text,actual,p_level,p_context,
    p_room is null,left(p_text,24),false);
  update questions q set expires_at=null, request_image_url=p_image, request_audio_url=p_audio,
    reply_preference=p_preference where q.id=sent.question_id;
  return query select sent.question_id,sent.room_id,sent.new_credits,null::timestamptz;
end;
$$;

-- Keep older live turns reachable without a second API request. A cancellation
-- from another device, like an answer, must replace any cached waiting row.
create index if not exists questions_turn_activity on public.questions
  (device_id, (coalesce(answered_at,cancelled_at,created_at)) desc, id desc);
drop index if exists public.questions_activity;

create or replace function public.prompt_feed(p_device uuid,p_cursor uuid)
returns setof public.questions language sql stable security invoker set search_path=pg_catalog,public,pg_temp as $$
  with page as (
    select q.* from questions q
    where q.device_id=p_device and (
      p_cursor is null or (coalesce(q.answered_at,q.cancelled_at,q.created_at),q.id)<(
        select coalesce(a.answered_at,a.cancelled_at,a.created_at),a.id from questions a
        where a.device_id=p_device and a.id=p_cursor
      )
    )
    order by coalesce(q.answered_at,q.cancelled_at,q.created_at) desc,q.id desc limit 61
  )
  select t.* from (
    select * from page
    union all
    select q.* from questions q
    where p_cursor is null and q.device_id=p_device and q.status in ('queued','assigned')
      and not exists(select 1 from page where page.id=q.id)
  ) t order by coalesce(t.answered_at,t.cancelled_at,t.created_at) desc,t.id desc;
$$;

revoke execute on function public.send_prompt(uuid,uuid,text,text,integer,uuid[],text,text),
  public.prompt_feed(uuid,uuid) from public,anon,authenticated;
grant execute on function public.send_prompt(uuid,uuid,text,text,integer,uuid[],text,text),
  public.prompt_feed(uuid,uuid) to service_role;
