-- Messages and reminders: appointment reminders and links sent to clients by
-- WhatsApp or email. Only mock senders exist so far: they record what would
-- be sent, and nothing leaves KashCare.
--
-- Additive and re-runnable. Adds:
--   * tenants.reminders: off (the default), 24h, or 24h_2h. Owners and clinic
--     admins change it.
--   * client_contact_preferences: whether a client agreed to messages by
--     WhatsApp and by email, how they agreed, who recorded it and when.
--     Nothing is sent on a channel without it. Kept apart from therapy
--     consent, as the DPDP step decided; not a new consent type.
--   * messages: every message, sent or not, with its neutral text. Text never
--     names a scale, a resource or anything clinical, and a link's secret is
--     never stored: the text holds "[link]" where the address went.
--   * send_link_message: staff send an assessment, payment or resource link
--     they just made. The database checks the secret belongs to a live link
--     for that client, that the caller may send it, and the client's
--     permission. At most 20 link messages a client an hour.
--   * kashcare_messenger: a role the API's reminder job switches to. It can
--     call the kashcare_messaging functions and nothing else: queue the
--     reminders now due, and record whether each was sent. Each reminder is
--     queued once (a unique key per session, client, reminder and channel),
--     however many API processes run. Demo practices never get reminders.

-- ---------------------------------------------------------------------------
-- The messenger role: sends due reminders, nothing else
-- ---------------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'kashcare_messenger') then
    create role kashcare_messenger with nologin noinherit nosuperuser nocreatedb nocreaterole nobypassrls noreplication;
  end if;
  if exists (select 1 from pg_roles where rolname = 'kashcare_api') then
    grant kashcare_messenger to kashcare_api;
  end if;
end
$$;

comment on role kashcare_messenger is
  'KashCare reminder job. The API switches to it to queue and record appointment reminders. Can call kashcare_messaging functions only.';

-- ---------------------------------------------------------------------------
-- Practice setting
-- ---------------------------------------------------------------------------
alter table kashcare.tenants
  add column if not exists reminders text not null default 'off';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'tenants_reminders_check') then
    alter table kashcare.tenants add constraint tenants_reminders_check check (reminders in ('off', '24h', '24h_2h'));
  end if;
end
$$;

create or replace function kashcare.reminder_settings(p_tenant uuid)
returns text
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform kashcare_private.require_user();
  if not kashcare_private.is_staff(p_tenant) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  return (select t.reminders from kashcare.tenants t where t.id = p_tenant);
end
$$;

create or replace function kashcare.update_reminder_settings(p_tenant uuid, p_reminders text)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
begin
  perform kashcare_private.require_user();
  if not kashcare_private.is_staff(p_tenant) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if not kashcare_private.is_admin(p_tenant) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_reminders is null or p_reminders not in ('off', '24h', '24h_2h') then
    raise exception 'reminders_invalid' using errcode = '22023';
  end if;
  update kashcare.tenants set reminders = p_reminders where id = p_tenant;
end
$$;

-- ---------------------------------------------------------------------------
-- Contact preferences
-- ---------------------------------------------------------------------------
create table if not exists kashcare.client_contact_preferences (
  id uuid not null default gen_random_uuid() unique,
  tenant_id uuid not null,
  client_id uuid not null,
  whatsapp boolean not null default false,
  email boolean not null default false,
  how_agreed text check (how_agreed in ('in_person', 'phone', 'written', 'online_form')),
  recorded_by uuid references kashcare.profiles (id) on delete set null,
  recorded_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, client_id),
  foreign key (tenant_id, client_id) references kashcare.clients (tenant_id, id) on delete restrict,
  check ((whatsapp or email) = (how_agreed is not null))
);

comment on table kashcare.client_contact_preferences is
  'Whether a client agreed to messages by WhatsApp and by email. Separate from therapy consent. Written only through functions.';

alter table kashcare.client_contact_preferences enable row level security;
alter table kashcare.client_contact_preferences force row level security;
revoke all on kashcare.client_contact_preferences from public, anon, authenticated;

drop trigger if exists touch_updated_at on kashcare.client_contact_preferences;
create trigger touch_updated_at before update on kashcare.client_contact_preferences
  for each row execute function kashcare_private.touch_updated_at();

drop trigger if exists audit_row_change on kashcare.client_contact_preferences;
create trigger audit_row_change after insert or update on kashcare.client_contact_preferences
  for each row execute function kashcare_private.audit_row_change();

-- The last four digits of a phone number, or the first letter and domain of
-- an email: enough to recognise, not enough to read out.
create or replace function kashcare_private.contact_hint(p_channel text, p_address text)
returns text
language sql immutable set search_path = ''
as $$
  select case
    when p_address is null then null
    when p_channel = 'whatsapp' then '••' || right(regexp_replace(p_address, '[^0-9]', '', 'g'), 4)
    else left(p_address, 1) || '•••@' || split_part(p_address, '@', 2)
  end
$$;

create or replace function kashcare.contact_preferences(p_tenant uuid, p_client uuid)
returns table (
  whatsapp boolean,
  email boolean,
  how_agreed text,
  recorded_at timestamptz,
  recorded_by_name text,
  phone_hint text,
  email_hint text
)
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_client kashcare.clients;
begin
  perform kashcare_private.require_user();
  select * into v_client from kashcare.clients c where c.id = p_client and c.tenant_id = p_tenant and c.deleted_at is null;
  if not found or not kashcare_private.can_see_client(v_client.tenant_id, v_client.id, v_client.primary_clinician_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  return query
  select coalesce(cp.whatsapp, false), coalesce(cp.email, false), cp.how_agreed, cp.recorded_at, p.full_name,
         kashcare_private.contact_hint('whatsapp', v_client.phone), kashcare_private.contact_hint('email', v_client.email)
  from (select 1) one
  left join kashcare.client_contact_preferences cp on cp.tenant_id = v_client.tenant_id and cp.client_id = v_client.id
  left join kashcare.profiles p on p.id = cp.recorded_by;
end
$$;

create or replace function kashcare.set_contact_preferences(p_tenant uuid, p_client uuid, p_whatsapp boolean, p_email boolean, p_how_agreed text)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_user uuid := kashcare_private.require_user();
  v_client kashcare.clients;
begin
  select * into v_client from kashcare.clients c where c.id = p_client and c.tenant_id = p_tenant and c.deleted_at is null;
  if not found or not kashcare_private.can_see_client(v_client.tenant_id, v_client.id, v_client.primary_clinician_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if p_whatsapp is null or p_email is null then
    raise exception 'contact_preferences_invalid' using errcode = '22023';
  end if;
  if (p_whatsapp or p_email) and (p_how_agreed is null or p_how_agreed not in ('in_person', 'phone', 'written', 'online_form')) then
    raise exception 'how_agreed_required' using errcode = '22023';
  end if;
  if p_whatsapp and v_client.phone is null then
    raise exception 'phone_missing' using errcode = '23514';
  end if;
  if p_email and v_client.email is null then
    raise exception 'email_missing' using errcode = '23514';
  end if;

  insert into kashcare.client_contact_preferences (tenant_id, client_id, whatsapp, email, how_agreed, recorded_by, recorded_at)
  values (v_client.tenant_id, v_client.id, p_whatsapp, p_email, case when p_whatsapp or p_email then p_how_agreed end, v_user, now())
  on conflict (tenant_id, client_id) do update set
    whatsapp = excluded.whatsapp,
    email = excluded.email,
    how_agreed = excluded.how_agreed,
    recorded_by = excluded.recorded_by,
    recorded_at = excluded.recorded_at;
end
$$;

-- ---------------------------------------------------------------------------
-- Messages
-- ---------------------------------------------------------------------------
create table if not exists kashcare.messages (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references kashcare.tenants (id) on delete restrict,
  client_id uuid not null,
  channel text not null check (channel in ('whatsapp', 'email')),
  kind text not null check (kind in ('appointment_reminder', 'assessment_link', 'payment_link', 'resource_link')),
  session_id uuid,
  reminder text check (reminder in ('24h', '2h')),
  to_address text not null check (char_length(to_address) between 3 and 320),
  body text not null check (char_length(body) between 1 and 1000 and body !~ '[0-9a-f]{64}'),
  status text not null default 'queued' check (status in ('queued', 'sent', 'failed')),
  provider text not null default 'mock' check (provider ~ '^[a-z_]{2,30}$'),
  provider_ref text check (char_length(provider_ref) <= 120),
  error text check (char_length(error) <= 300),
  attempts integer not null default 0 check (attempts between 0 and 10),
  dedupe_key text unique,
  created_by uuid references kashcare.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, client_id) references kashcare.clients (tenant_id, id) on delete restrict,
  foreign key (tenant_id, session_id) references kashcare.sessions (tenant_id, id) on delete restrict,
  check ((kind = 'appointment_reminder') = (session_id is not null and reminder is not null)),
  check ((status = 'sent') = (sent_at is not null))
);

comment on table kashcare.messages is
  'Messages to clients, with neutral text and never a link''s secret. Reached only through functions.';

create index if not exists messages_client_idx on kashcare.messages (tenant_id, client_id, created_at desc);
create index if not exists messages_queued_idx on kashcare.messages (created_at) where status = 'queued';

alter table kashcare.messages enable row level security;
alter table kashcare.messages force row level security;
revoke all on kashcare.messages from public, anon, authenticated;

-- Only the delivery outcome changes, once.
create or replace function kashcare_private.guard_message()
returns trigger
language plpgsql set search_path = ''
as $$
declare
  v_moving text[] := array['status', 'provider_ref', 'error', 'attempts', 'sent_at', 'updated_at'];
begin
  if (to_jsonb(new) - v_moving) <> (to_jsonb(old) - v_moving) or old.status <> 'queued' then
    raise exception 'message_immutable' using errcode = '42501';
  end if;
  return new;
end
$$;

drop trigger if exists guard_message on kashcare.messages;
create trigger guard_message before update on kashcare.messages
  for each row execute function kashcare_private.guard_message();

drop trigger if exists touch_updated_at on kashcare.messages;
create trigger touch_updated_at before update on kashcare.messages
  for each row execute function kashcare_private.touch_updated_at();

drop trigger if exists audit_row_change on kashcare.messages;
create trigger audit_row_change after insert or update on kashcare.messages
  for each row execute function kashcare_private.audit_row_change();

-- A date and time as clients read them, in India time: "Fri 19 Dec, 11:00 am".
create or replace function kashcare_private.message_time(p_at timestamptz)
returns text
language sql stable set search_path = ''
as $$
  select to_char(p_at at time zone 'Asia/Kolkata', 'Dy FMDD Mon') || ', ' || lower(to_char(p_at at time zone 'Asia/Kolkata', 'FMHH12:MI am'))
$$;

create or replace function kashcare_private.message_date(p_at timestamptz)
returns text
language sql stable set search_path = ''
as $$
  select to_char(p_at at time zone 'Asia/Kolkata', 'FMDD Mon YYYY')
$$;

-- Messages to a client, newest first. Assessment and resource links are
-- clinical, so only the client's clinicians see those.
create or replace function kashcare.list_client_messages(p_tenant uuid, p_client uuid)
returns table (
  id uuid,
  channel text,
  kind text,
  to_hint text,
  body text,
  status text,
  error text,
  created_at timestamptz,
  sent_at timestamptz,
  created_by_name text
)
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_client kashcare.clients;
  v_clinical boolean;
begin
  perform kashcare_private.require_user();
  select * into v_client from kashcare.clients c where c.id = p_client and c.tenant_id = p_tenant and c.deleted_at is null;
  if not found or not kashcare_private.can_see_client(v_client.tenant_id, v_client.id, v_client.primary_clinician_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  v_clinical := kashcare_private.shares_for_client(v_client.tenant_id, v_client.id);
  return query
  select m.id, m.channel, m.kind, kashcare_private.contact_hint(m.channel, m.to_address), m.body, m.status, m.error,
         m.created_at, m.sent_at, p.full_name
  from kashcare.messages m
  left join kashcare.profiles p on p.id = m.created_by
  where m.tenant_id = v_client.tenant_id and m.client_id = v_client.id
    and (v_clinical or m.kind not in ('assessment_link', 'resource_link'))
  order by m.created_at desc
  limit 200;
end
$$;

-- Queues a message carrying a link the caller has just made, for the API to
-- send. Returns the address and the text with "[link]" where the link goes;
-- the API puts the address in only when sending.
create or replace function kashcare.send_link_message(p_tenant uuid, p_client uuid, p_kind text, p_token text, p_channel text)
returns table (id uuid, to_address text, body text)
language plpgsql volatile security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  v_user uuid := kashcare_private.require_user();
  v_client kashcare.clients;
  v_pref kashcare.client_contact_preferences;
  v_practice text;
  v_body text;
  v_to text;
  v_id uuid;
  v_assessment kashcare.assessment_links;
  v_payment kashcare.payment_links;
  v_share kashcare.resource_shares;
  v_number text;
begin
  select * into v_client from kashcare.clients c where c.id = p_client and c.tenant_id = p_tenant and c.deleted_at is null;
  if not found or not kashcare_private.can_see_client(v_client.tenant_id, v_client.id, v_client.primary_clinician_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if p_channel is null or p_channel not in ('whatsapp', 'email') then
    raise exception 'channel_invalid' using errcode = '22023';
  end if;
  select t.name into v_practice from kashcare.tenants t where t.id = v_client.tenant_id;

  -- The secret must open a live link for this client that the caller may send.
  if p_kind = 'assessment_link' then
    v_assessment := kashcare_private.usable_link(p_token, false);
    if v_assessment.id is null or v_assessment.tenant_id <> v_client.tenant_id or v_assessment.client_id <> v_client.id
       or not kashcare_private.is_clinician(v_client.tenant_id)
       or not kashcare_private.assigned_to_episode(v_client.tenant_id, v_assessment.episode_id) then
      raise exception 'link_not_found' using errcode = 'P0002';
    end if;
    v_body := format('%s has sent you a short questionnaire to fill in: [link] It works once, until %s.',
                     v_practice, kashcare_private.message_date(v_assessment.expires_at));
  elsif p_kind = 'payment_link' then
    v_payment := kashcare_private.usable_payment_link(p_token, false);
    if v_payment.id is null or v_payment.tenant_id <> v_client.tenant_id
       or not exists (select 1 from kashcare.invoices i where i.tenant_id = v_payment.tenant_id and i.id = v_payment.invoice_id and i.client_id = v_client.id)
       or not kashcare_private.is_billing(v_client.tenant_id) then
      raise exception 'link_not_found' using errcode = 'P0002';
    end if;
    select i.number into v_number from kashcare.invoices i where i.tenant_id = v_payment.tenant_id and i.id = v_payment.invoice_id;
    v_body := format('%s has sent you a link to pay invoice %s: [link] It works until %s.',
                     v_practice, v_number, kashcare_private.message_date(v_payment.expires_at));
  elsif p_kind = 'resource_link' then
    v_share := kashcare_private.usable_resource_share(p_token, false);
    if v_share.id is null or v_share.tenant_id <> v_client.tenant_id or v_share.client_id <> v_client.id
       or not kashcare_private.shares_for_client(v_client.tenant_id, v_client.id) then
      raise exception 'link_not_found' using errcode = 'P0002';
    end if;
    v_body := format('%s has shared something with you: [link] It works until %s.',
                     v_practice, kashcare_private.message_date(v_share.expires_at));
  else
    raise exception 'message_kind_invalid' using errcode = '22023';
  end if;

  select * into v_pref from kashcare.client_contact_preferences cp where cp.tenant_id = v_client.tenant_id and cp.client_id = v_client.id;
  if not found or (p_channel = 'whatsapp' and not v_pref.whatsapp) or (p_channel = 'email' and not v_pref.email) then
    raise exception 'contact_not_allowed' using errcode = '23514';
  end if;
  v_to := case p_channel when 'whatsapp' then v_client.phone else v_client.email end;
  if v_to is null and p_channel = 'whatsapp' then
    raise exception 'phone_missing' using errcode = '23514';
  elsif v_to is null then
    raise exception 'email_missing' using errcode = '23514';
  end if;
  if (select count(*) from kashcare.messages m
       where m.tenant_id = v_client.tenant_id and m.client_id = v_client.id
         and m.kind <> 'appointment_reminder' and m.created_at > now() - interval '1 hour') >= 20 then
    raise exception 'too_many_messages' using errcode = '54000';
  end if;

  insert into kashcare.messages (tenant_id, client_id, channel, kind, to_address, body, created_by)
  values (v_client.tenant_id, v_client.id, p_channel, p_kind, v_to, v_body, v_user)
  returning messages.id into v_id;
  id := v_id; to_address := v_to; body := v_body;
  return next;
end
$$;

-- Records how sending a link message went. Only for the person who queued it.
create or replace function kashcare.finish_link_message(p_message uuid, p_provider_ref text, p_error text)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_user uuid := kashcare_private.require_user();
  v_message kashcare.messages;
begin
  select * into v_message from kashcare.messages m where m.id = p_message for update;
  if not found or v_message.created_by is distinct from v_user or v_message.status <> 'queued' then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  update kashcare.messages set
    status = case when p_error is null then 'sent' else 'failed' end,
    provider_ref = left(p_provider_ref, 120),
    error = left(p_error, 300),
    attempts = attempts + 1,
    sent_at = case when p_error is null then now() end
  where id = v_message.id;
end
$$;

-- ---------------------------------------------------------------------------
-- For the reminder job (kashcare_messenger only)
-- ---------------------------------------------------------------------------
create schema if not exists kashcare_messaging;
revoke all on schema kashcare_messaging from public;
grant usage on schema kashcare_messaging to kashcare_messenger;
alter default privileges in schema kashcare_messaging revoke execute on functions from public;

-- Queues every reminder now due, once each, and hands back up to p_limit
-- queued reminders to send. A reminder goes:
--   * 24 hours before a scheduled session, if it's still more than 3 hours away
--     (a session booked late still gets one);
--   * 2 hours before, if the practice chose both, while still 15 minutes away;
-- to each expected participant who is an active client, on each channel they
-- agreed to and have an address for. Demo practices are skipped.
create or replace function kashcare_messaging.claim_due_reminders(p_limit integer default 50)
returns table (id uuid, channel text, to_address text, body text)
language plpgsql volatile security definer set search_path = ''
as $$
#variable_conflict use_column
begin
  insert into kashcare.messages (tenant_id, client_id, channel, kind, session_id, reminder, to_address, body, dedupe_key)
  select s.tenant_id, c.id, ch.channel, 'appointment_reminder', s.id, w.reminder,
         case ch.channel when 'whatsapp' then c.phone else c.email end,
         format('%s: a reminder of your appointment on %s. To change it, contact the practice.', t.name, kashcare_private.message_time(s.starts_at)),
         format('reminder:%s:%s:%s:%s', s.id, c.id, w.reminder, ch.channel)
  from kashcare.sessions s
  join kashcare.tenants t on t.id = s.tenant_id and t.reminders <> 'off' and not t.is_demo
  join kashcare.session_participants sp on sp.tenant_id = s.tenant_id and sp.session_id = s.id and sp.attendance = 'expected'
  join kashcare.clients c on c.tenant_id = sp.tenant_id and c.id = sp.client_id and c.deleted_at is null and c.status = 'active'
  join kashcare.client_contact_preferences cp on cp.tenant_id = c.tenant_id and cp.client_id = c.id
  cross join (values ('24h', interval '24 hours', interval '3 hours'), ('2h', interval '2 hours', interval '15 minutes')) as w(reminder, lead, floor)
  cross join (values ('whatsapp'), ('email')) as ch(channel)
  where s.status = 'scheduled' and s.cancelled_at is null
    and s.starts_at - w.lead <= now() and s.starts_at > now() + w.floor
    and (w.reminder = '24h' or t.reminders = '24h_2h')
    and ((ch.channel = 'whatsapp' and cp.whatsapp and c.phone is not null)
      or (ch.channel = 'email' and cp.email and c.email is not null))
  on conflict (dedupe_key) do nothing;

  return query
  with due as (
    select m.id from kashcare.messages m
    where m.status = 'queued' and m.kind = 'appointment_reminder' and m.attempts < 3
      and m.created_at > now() - interval '1 day'
    order by m.created_at
    limit greatest(least(coalesce(p_limit, 50), 500), 1)
    for update skip locked
  )
  update kashcare.messages m set attempts = m.attempts + 1
  from due where m.id = due.id
  returning m.id, m.channel, m.to_address, m.body;
end
$$;

-- Records how sending a reminder went. A failed attempt stays queued for a
-- retry until it has been tried three times.
create or replace function kashcare_messaging.record_result(p_message uuid, p_provider_ref text, p_error text)
returns boolean
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_message kashcare.messages;
begin
  select * into v_message from kashcare.messages m
  where m.id = p_message and m.kind = 'appointment_reminder' for update;
  if not found or v_message.status <> 'queued' then
    return false;
  end if;
  if p_error is null then
    update kashcare.messages set status = 'sent', provider_ref = left(p_provider_ref, 120), sent_at = now() where id = v_message.id;
  elsif v_message.attempts >= 3 then
    update kashcare.messages set status = 'failed', error = left(p_error, 300) where id = v_message.id;
  else
    update kashcare.messages set error = left(p_error, 300) where id = v_message.id;
  end if;
  return true;
end
$$;

-- ---------------------------------------------------------------------------
-- Execute privileges
-- ---------------------------------------------------------------------------
revoke all on function
  kashcare_private.contact_hint(text, text),
  kashcare_private.guard_message(),
  kashcare_private.message_time(timestamptz),
  kashcare_private.message_date(timestamptz)
from public, anon, authenticated;

revoke all on function
  kashcare.reminder_settings(uuid),
  kashcare.update_reminder_settings(uuid, text),
  kashcare.contact_preferences(uuid, uuid),
  kashcare.set_contact_preferences(uuid, uuid, boolean, boolean, text),
  kashcare.list_client_messages(uuid, uuid),
  kashcare.send_link_message(uuid, uuid, text, text, text),
  kashcare.finish_link_message(uuid, text, text)
from public, anon;

grant execute on function
  kashcare.reminder_settings(uuid),
  kashcare.update_reminder_settings(uuid, text),
  kashcare.contact_preferences(uuid, uuid),
  kashcare.set_contact_preferences(uuid, uuid, boolean, boolean, text),
  kashcare.list_client_messages(uuid, uuid),
  kashcare.send_link_message(uuid, uuid, text, text, text),
  kashcare.finish_link_message(uuid, text, text)
to authenticated, service_role;

revoke all on function
  kashcare_messaging.claim_due_reminders(integer),
  kashcare_messaging.record_result(uuid, text, text)
from public, anon, authenticated;

grant execute on function
  kashcare_messaging.claim_due_reminders(integer),
  kashcare_messaging.record_result(uuid, text, text)
to kashcare_messenger;
