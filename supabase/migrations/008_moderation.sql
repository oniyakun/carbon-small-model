-- General complaints live alongside object-specific reports and their appeals.
create table if not exists public.complaints (
  id uuid primary key default gen_random_uuid(),
  device_id uuid not null references public.devices on delete cascade,
  text text not null check (char_length(btrim(text)) between 5 and 500),
  status text not null default 'pending' check(status in ('pending','accepted','rejected')),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);
alter table public.complaints enable row level security;
revoke all on public.complaints from public, anon, authenticated;
grant select,insert,update on public.complaints to service_role;
create index if not exists complaints_device_time on public.complaints(device_id, created_at desc);
create index if not exists appeals_report_device on public.appeals(report_id, device_id);
alter table public.reports add column if not exists subject_device_id uuid references public.devices on delete set null;

create or replace function public.submit_complaint(p_device uuid, p_text text)
returns uuid language plpgsql security invoker set search_path = pg_catalog, public, pg_temp as $$
declare
  new_id uuid;
begin
  perform 1 from devices where id = p_device for update;
  if (select count(*) from complaints where device_id = p_device
      and created_at >= now() - interval '24 hours') >= 5 then
    raise exception 'COMPLAINT_LIMIT';
  end if;
  insert into complaints(device_id, text) values(p_device, btrim(p_text)) returning id into new_id;
  insert into notifications(device_id, kind, title, body, data)
  values(p_device, 'complaint_submitted', '已收到你的投诉与反馈', '处理结果会在这里通知你。', jsonb_build_object('complaintId', new_id));
  return new_id;
end;
$$;

-- Resolve the other party from the original object, never from a client-supplied user id.
-- Older project reports may point to the project instead of an individual message.
create or replace view admin_private.report_refs with (security_invoker = true) as
select r.id, r.reporter_device_id, r.target_type, r.target_id, r.reason, r.block_target,
  r.status, r.created_at, r.reviewed_at,
  coalesce(r.subject_device_id, case r.target_type
    when 'answer' then a.worker_device_id
    when 'question' then q.device_id
    when 'user' then u.id
    when 'project_message' then case
      when p.owner_device_id = r.reporter_device_id then p.worker_device_id
      when p.worker_device_id = r.reporter_device_id then p.owner_device_id end
  end) as target_user,
  coalesce(q.room_id, m.thread_id, (
    select t.id from public.project_threads t
    where m.id is null and t.project_id = p.id order by t.created_at limit 1
  )) as conversation_id,
  case when q.id is not null then 'room' when p.id is not null then 'project' end as source,
  coalesce(q.id, m.id) as turn_id
from public.reports r
left join public.answers a on r.target_type = 'answer' and r.target_id = a.id
left join public.questions q on q.id = case
  when r.target_type = 'question' then r.target_id else a.question_id end
left join public.devices u on r.target_type = 'user' and r.target_id = u.id
left join public.project_messages m on r.target_type = 'project_message' and m.id = r.target_id
left join public.projects p on r.target_type = 'project_message' and p.id = coalesce(m.project_id, r.target_id);

create or replace function public.submit_appeal(p_device uuid, p_report uuid, p_text text)
returns uuid language plpgsql security invoker set search_path = pg_catalog, public, pg_temp as $$
declare
  decision text;
begin
  select status into decision from reports where id = p_report for update;
  if decision is null or not exists(select 1 from admin_private.report_refs
    where id = p_report and target_user = p_device) then raise exception 'NOT_ALLOWED'; end if;
  if decision = 'rejected' then raise exception 'REPORT_DISMISSED'; end if;
  if exists(select 1 from appeals where report_id = p_report and device_id = p_device)
    then raise exception 'APPEAL_EXISTS'; end if;
  insert into appeals(report_id, device_id, text) values(p_report, p_device, btrim(p_text));
  insert into notifications(device_id, kind, title, body, data)
    values(p_device, 'appeal_submitted', '申诉已提交', '我们会结合原对话复核，处理结果将在这里通知你。',
      jsonb_build_object('reportId', p_report));
  return p_report;
end;
$$;

create or replace view admin_private.cases with (security_invoker = true) as
select c.*, d.display_name as submitter, e.note as review_note, a.username as reviewed_by
from (
  select r.id, 'report' as kind, r.reporter_device_id as user_id, r.reason as description,
    r.target_type, r.id as report_id, case when r.status = 'open' then 'pending' else r.status end as status,
    r.created_at, r.reviewed_at
  from public.reports r
  union all
  select b.id, 'appeal', b.device_id, b.text, r.target_type, b.report_id, b.status, b.created_at, b.reviewed_at
  from public.appeals b join public.reports r on r.id = b.report_id
  union all
  select c.id, 'complaint', c.device_id, c.text, null, null, c.status, c.created_at, c.reviewed_at
  from public.complaints c
) c
join public.devices d on d.id = c.user_id
left join lateral (
  select note, admin_id from admin_private.events
  where subject = c.kind and subject_id = c.id and action in ('accept','reject')
  order by created_at desc limit 1
) e on true
left join admin_private.accounts a on a.id = e.admin_id;

-- A report and its appeal are locked in the same order. If an appeal already
-- exists, decide it with the report so the parties cannot get conflicting outcomes.
create or replace function admin_private.review(actor uuid, category text, item uuid, accepted boolean, reason text)
returns uuid[] language plpgsql security invoker set search_path = pg_catalog, admin_private, public, pg_temp as $$
declare
  recipient uuid;
  original uuid;
  target uuid;
  reporter uuid;
  report_ok boolean;
  related_appeal uuid;
  report_status text;
  event_name text := case when accepted then 'accept' else 'reject' end;
  decision text := case when accepted then 'accepted' else 'rejected' end;
begin
  if category = 'complaint' then
    update complaints set status = decision, reviewed_at = now()
      where id = item and status = 'pending' returning device_id into recipient;
    if recipient is null then raise exception 'ADMIN_CONFLICT'; end if;
    insert into events(admin_id, action, subject, subject_id, note)
      values(actor, event_name, category, item, reason);
    insert into notifications(device_id, kind, title, body, data)
      values(recipient, 'complaint_reviewed', case when accepted then '投诉与反馈已受理' else '投诉与反馈未采纳' end,
        reason, jsonb_build_object('complaintId', item));
    return array[recipient];
  end if;

  if category = 'report' then original := item;
  elsif category = 'appeal' then
    select report_id into original from appeals where id = item and status = 'pending';
  else raise exception 'NOT_ALLOWED'; end if;

  select status, reporter_device_id into report_status, reporter from reports where id = original for update;
  if not found or (category = 'report' and report_status <> 'open') then raise exception 'ADMIN_CONFLICT'; end if;
  select target_user into target from report_refs where id = original;
  if category = 'appeal' and not exists (select 1 from appeals
    where id = item and status = 'pending' and device_id = target) then raise exception 'ADMIN_CONFLICT'; end if;

  report_ok := case when category = 'report' then accepted else not accepted end;
  if report_status = 'rejected' and report_ok then raise exception 'ADMIN_CONFLICT'; end if;
  if report_status = 'open' or (report_status = 'accepted' and not report_ok) then
    update reports set status = case when report_ok then 'accepted' else 'rejected' end,
      reviewed_at = now() where id = original;
    insert into events(admin_id, action, subject, subject_id, note)
      values(actor, case when report_ok then 'accept' else 'reject' end, 'report', original, reason);
    insert into notifications(device_id, kind, title, body, data)
      values(reporter, 'report_result', case when report_ok then '你的举报已核实' else '你的举报未成立' end,
        reason, jsonb_build_object('reportId', original));
  end if;

  for related_appeal in
    update appeals set status = case when report_ok then 'rejected' else 'accepted' end, reviewed_at = now()
    where report_id = original and status = 'pending' and device_id = target returning id
  loop
    insert into events(admin_id, action, subject, subject_id, note)
      values(actor, case when report_ok then 'reject' else 'accept' end, 'appeal', related_appeal, reason);
    recipient := target;
  end loop;
  if target is not null then
    insert into notifications(device_id, kind, title, body, data) values(
      target,
      case when recipient is not null then 'appeal_result' when report_ok then 'report_upheld' else 'report_dismissed' end,
      case when recipient is not null then case when report_ok then '申诉未通过' else '申诉已通过' end
           when report_ok then '你收到的举报已核实' else '你收到的举报未成立' end,
      reason, jsonb_build_object('reportId', original));
  end if;
  return array_remove(array[reporter, target], null);
end;
$$;

create or replace function admin_private.set_restriction(actor uuid, item uuid, limited boolean, reason text)
returns uuid[] language plpgsql security invoker set search_path = pg_catalog, admin_private, public, pg_temp as $$
begin
  update devices set restricted = limited where id = item and restricted <> limited;
  if not found then raise exception 'ADMIN_CONFLICT'; end if;
  if limited then
    update worker_sessions set modes = array['normal']::text[] where device_id = item;
  end if;
  insert into events(admin_id, action, subject, subject_id, note)
    values(actor, case when limited then 'restrict' else 'restore' end, 'user', item, reason);
  insert into notifications(device_id, kind, title, body)
    values(item, 'account_review', case when limited then '当前仅可使用文字模式' else '已解除文字模式限制' end, reason);
  return array[item];
end;
$$;

grant select on admin_private.report_refs, admin_private.cases to service_role;
revoke execute on function public.submit_complaint(uuid,text), public.submit_appeal(uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.submit_complaint(uuid,text), public.submit_appeal(uuid,uuid,text) to service_role;
revoke execute on all functions in schema admin_private from public, anon, authenticated;
grant execute on all functions in schema admin_private to service_role;
