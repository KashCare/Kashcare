-- Billing, part 1: invoices from sessions, payments recorded by hand, and the
-- details a print-ready invoice needs.
--
-- Re-runnable. Changes:
--   * Practice billing details: legal name, address, GSTIN, state, SAC code,
--     whether GST applies (off by default) and how many days invoices are due
--     in. Changed only through update_billing_settings (owners and admins).
--   * Invoices are written only through functions; direct inserts and updates
--     on invoices, invoice_items and payments are revoked. Reading is
--     unchanged: billing roles see every invoice, clinicians their own
--     clients'.
--   * A draft has no number. Issuing gives it the next number in the
--     practice's series for that financial year (INV/26-27/00001), so issued
--     numbers run without gaps. Issuing records the practice's and the
--     client's details as they were, and nothing on an issued invoice can
--     change afterwards.
--   * Totals and GST are calculated in the database: 18% when the practice
--     has turned GST on, split CGST + SGST when the place of supply is the
--     practice's state and IGST otherwise.
--   * Mistakes: a draft is discarded; an issued invoice is voided with a
--     reason (only once no payment stands against it) and kept, and can be
--     reissued as a new draft.
--   * Payments recorded by hand (cash, UPI, card, bank transfer) can't exceed
--     what is owed. One recorded in error is reversed with a reason, never
--     edited or deleted. The invoice's status follows its payments.
--   * A session can be on only one invoice that isn't void.
--
-- GST treatment of counselling and psychotherapy needs the practice's own
-- tax advice; KashCare only calculates what the practice has chosen.

-- ---------------------------------------------------------------------------
-- Practice billing details
-- ---------------------------------------------------------------------------
alter table kashcare.tenants
  add column if not exists billing_address text check (billing_address is null or char_length(billing_address) <= 300),
  add column if not exists sac_code text check (sac_code is null or sac_code ~ '^[0-9]{4,8}$'),
  add column if not exists gst_enabled boolean not null default false,
  add column if not exists invoice_due_days integer not null default 7 check (invoice_due_days between 0 and 90);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'tenants_gst_details') then
    alter table kashcare.tenants add constraint tenants_gst_details check (
      not gst_enabled
      or (gstin is not null and legal_name is not null and state_code is not null
          and billing_address is not null and sac_code is not null));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'tenants_gstin_state') then
    alter table kashcare.tenants add constraint tenants_gstin_state check (
      gstin is null or state_code is null or left(gstin, 2) = state_code);
  end if;
end
$$;

-- Billing details change only through update_billing_settings.
revoke update (gstin, legal_name, state_code, default_fee_paise) on kashcare.tenants from authenticated;

-- ---------------------------------------------------------------------------
-- Invoices: numbers on issue, snapshots, voiding
-- ---------------------------------------------------------------------------
alter table kashcare.invoices alter column number drop not null;

alter table kashcare.invoices
  add column if not exists gst_rate_bp integer not null default 0 check (gst_rate_bp in (0, 1800)),
  add column if not exists seller_name text,
  add column if not exists seller_address text,
  add column if not exists seller_gstin text,
  add column if not exists seller_state_code text,
  add column if not exists bill_to_name text,
  add column if not exists bill_to_code text,
  add column if not exists issued_at timestamptz,
  add column if not exists issued_by uuid references kashcare.profiles (id) on delete set null,
  add column if not exists voided_at timestamptz,
  add column if not exists voided_by uuid references kashcare.profiles (id) on delete set null,
  add column if not exists void_reason text check (void_reason is null or char_length(void_reason) <= 500),
  add column if not exists replaces_invoice_id uuid;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'invoices_replaces_fk') then
    alter table kashcare.invoices add constraint invoices_replaces_fk
      foreign key (tenant_id, replaces_invoice_id) references kashcare.invoices (tenant_id, id) on delete restrict;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'invoices_number_on_issue') then
    alter table kashcare.invoices add constraint invoices_number_on_issue check (
      (status = 'draft' and number is null)
      or (status = 'void' and (number is null) = (issued_at is null))
      or (status not in ('draft', 'void') and number is not null and issued_at is not null and issued_on is not null));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'invoices_void_reason') then
    alter table kashcare.invoices add constraint invoices_void_reason check (
      (status = 'void') = (voided_at is not null) and (voided_at is null or void_reason is not null));
  end if;
end
$$;

alter table kashcare.payments
  add column if not exists reversed_at timestamptz,
  add column if not exists reversed_by uuid references kashcare.profiles (id) on delete set null,
  add column if not exists reverse_reason text check (reverse_reason is null or char_length(reverse_reason) <= 500);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'payments_reversal') then
    alter table kashcare.payments add constraint payments_reversal check (
      (reversed_at is null) = (reverse_reason is null) and (reversed_at is null or status = 'succeeded'));
  end if;
end
$$;

-- Lines keep the order they were written in.
alter table kashcare.invoice_items
  add column if not exists position integer not null default 0 check (position between 0 and 49);

create index if not exists invoices_replaces_idx on kashcare.invoices (tenant_id, replaces_invoice_id);

-- All writes go through the functions below.
revoke insert, update, delete on kashcare.invoices, kashcare.invoice_items, kashcare.payments from authenticated;

-- ---------------------------------------------------------------------------
-- Guards (a backstop: the functions below already keep to these rules)
-- ---------------------------------------------------------------------------
create or replace function kashcare_private.guard_invoices()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.status <> 'draft' or new.number is not null then
      raise exception 'invoice_must_start_as_draft' using errcode = '42501';
    end if;
    return new;
  end if;
  if new.client_id <> old.client_id or new.tenant_id <> old.tenant_id then
    raise exception 'invoice_issued_locked' using errcode = '42501';
  end if;
  if old.status = 'void' then
    raise exception 'invoice_issued_locked' using errcode = '42501';
  end if;
  if old.status <> 'draft' and (
       new.number is distinct from old.number or new.issued_on is distinct from old.issued_on
       or new.due_on is distinct from old.due_on or new.subtotal_paise <> old.subtotal_paise
       or new.cgst_paise <> old.cgst_paise or new.sgst_paise <> old.sgst_paise or new.igst_paise <> old.igst_paise
       or new.total_paise <> old.total_paise or new.gst_rate_bp <> old.gst_rate_bp
       or new.place_of_supply is distinct from old.place_of_supply or new.sac_code is distinct from old.sac_code
       or new.notes is distinct from old.notes or new.seller_name is distinct from old.seller_name
       or new.seller_address is distinct from old.seller_address or new.seller_gstin is distinct from old.seller_gstin
       or new.seller_state_code is distinct from old.seller_state_code or new.bill_to_name is distinct from old.bill_to_name
       or new.bill_to_code is distinct from old.bill_to_code or new.issued_at is distinct from old.issued_at
       or new.status = 'draft') then
    raise exception 'invoice_issued_locked' using errcode = '42501';
  end if;
  return new;
end
$$;

create or replace function kashcare_private.guard_invoice_items()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_status kashcare.invoice_status;
begin
  select i.status into v_status from kashcare.invoices i
   where i.id = coalesce(new.invoice_id, old.invoice_id);
  if v_status is distinct from 'draft' then
    raise exception 'invoice_issued_locked' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and (new.invoice_id <> old.invoice_id or new.session_id is distinct from old.session_id) then
    raise exception 'invoice_issued_locked' using errcode = '42501';
  end if;
  return coalesce(new, old);
end
$$;

create or replace function kashcare_private.guard_payments()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if new.amount_paise <> old.amount_paise or new.invoice_id <> old.invoice_id or new.method <> old.method
     or new.received_at is distinct from old.received_at or new.provider <> old.provider
     or new.provider_ref is distinct from old.provider_ref then
    raise exception 'payment_locked' using errcode = '42501';
  end if;
  if old.reversed_at is not null or old.status = 'refunded' then
    raise exception 'payment_locked' using errcode = '42501';
  end if;
  if old.status = 'succeeded' and new.status <> 'succeeded' then
    raise exception 'payment_locked' using errcode = '42501';
  end if;
  return new;
end
$$;

drop trigger if exists guard_invoices on kashcare.invoices;
create trigger guard_invoices before insert or update on kashcare.invoices
  for each row execute function kashcare_private.guard_invoices();

drop trigger if exists guard_invoice_items on kashcare.invoice_items;
create trigger guard_invoice_items before insert or update or delete on kashcare.invoice_items
  for each row execute function kashcare_private.guard_invoice_items();

drop trigger if exists guard_payments on kashcare.payments;
create trigger guard_payments before update on kashcare.payments
  for each row execute function kashcare_private.guard_payments();

-- ---------------------------------------------------------------------------
-- Private helpers
-- ---------------------------------------------------------------------------

-- The Indian financial year (April to March) of a date, as '26-27'.
create or replace function kashcare_private.financial_year(p_day date)
returns text
language sql immutable set search_path = ''
as $$
  select to_char(y, 'FM00') || '-' || to_char((y + 1) % 100, 'FM00')
  from (select (extract(year from p_day)::integer - case when extract(month from p_day) < 4 then 1 else 0 end) % 100 as y) f
$$;

-- An invoice the caller may change (billing roles only), locked for the
-- rest of the transaction. Anything else is not_found.
create or replace function kashcare_private.billing_invoice(p_invoice uuid)
returns kashcare.invoices
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_invoice kashcare.invoices;
begin
  perform kashcare_private.require_user();
  select * into v_invoice from kashcare.invoices i where i.id = p_invoice for update;
  if not found or not kashcare_private.is_billing(v_invoice.tenant_id) then
    raise exception 'invoice_not_found' using errcode = 'P0002';
  end if;
  return v_invoice;
end
$$;

-- Session lines are described from the session itself, with no clinical detail.
create or replace function kashcare_private.session_line_description(p_session kashcare.sessions)
returns text
language sql stable set search_path = ''
as $$
  select case p_session.kind when 'group' then 'Group session' else 'Individual session' end
         || case p_session.status when 'no_show' then ' (missed)' else '' end
         || ', ' || to_char(p_session.starts_at at time zone 'Asia/Kolkata', 'FMDD Mon YYYY')
$$;

-- Replaces a draft's lines. Each line is {sessionId?, description?, amountPaise?, waived?}.
-- A session line must be this client's completed or missed session, not on
-- another invoice that isn't void; its description and amount default to the
-- session's.
create or replace function kashcare_private.write_invoice_lines(p_invoice kashcare.invoices, p_lines jsonb)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_line jsonb;
  v_session kashcare.sessions;
  v_session_id uuid;
  v_description text;
  v_amount integer;
  v_default_fee integer;
  v_seen uuid[] := array[]::uuid[];
  v_position integer := 0;
begin
  if p_lines is null or jsonb_typeof(p_lines) <> 'array'
     or jsonb_array_length(p_lines) not between 1 and 50 then
    raise exception 'invoice_lines_invalid' using errcode = '22023';
  end if;
  -- One invoice at a time per client, so a session can't land on two drafts at once.
  perform pg_advisory_xact_lock(hashtextextended('kashcare.invoice:' || p_invoice.client_id::text, 0));
  select t.default_fee_paise into v_default_fee from kashcare.tenants t where t.id = p_invoice.tenant_id;

  delete from kashcare.invoice_items where invoice_id = p_invoice.id;

  for v_line in select value from jsonb_array_elements(p_lines) loop
    if jsonb_typeof(v_line) <> 'object'
       or (v_line ? 'amountPaise' and jsonb_typeof(v_line -> 'amountPaise') not in ('number', 'null'))
       or (v_line ? 'waived' and jsonb_typeof(v_line -> 'waived') not in ('boolean', 'null'))
       or (v_line ? 'description' and jsonb_typeof(v_line -> 'description') not in ('string', 'null'))
       or (v_line ? 'sessionId' and jsonb_typeof(v_line -> 'sessionId') not in ('string', 'null')) then
      raise exception 'invoice_lines_invalid' using errcode = '22023';
    end if;
    v_session_id := null;
    v_description := nullif(btrim(v_line ->> 'description'), '');
    v_amount := null;
    if v_line -> 'amountPaise' is not null and jsonb_typeof(v_line -> 'amountPaise') = 'number' then
      if (v_line ->> 'amountPaise')::numeric <> trunc((v_line ->> 'amountPaise')::numeric)
         or (v_line ->> 'amountPaise')::numeric not between 0 and 10000000 then
        raise exception 'invoice_lines_invalid' using errcode = '22023';
      end if;
      v_amount := (v_line ->> 'amountPaise')::integer;
    end if;

    if jsonb_typeof(v_line -> 'sessionId') = 'string' then
      begin
        v_session_id := (v_line ->> 'sessionId')::uuid;
      exception when invalid_text_representation then
        raise exception 'invoice_lines_invalid' using errcode = '22023';
      end;
      if v_session_id = any (v_seen) then
        raise exception 'invoice_lines_invalid' using errcode = '22023';
      end if;
      v_seen := v_seen || v_session_id;
      select s.* into v_session from kashcare.sessions s
       where s.tenant_id = p_invoice.tenant_id and s.id = v_session_id
         and s.status in ('completed', 'no_show')
         and exists (select 1 from kashcare.session_participants sp
                      where sp.tenant_id = s.tenant_id and sp.session_id = s.id and sp.client_id = p_invoice.client_id);
      if not found then
        raise exception 'session_not_billable' using errcode = '23514';
      end if;
      if exists (
        select 1 from kashcare.invoice_items it
        join kashcare.invoices i on i.id = it.invoice_id
        where it.tenant_id = p_invoice.tenant_id and it.session_id = v_session_id
          and i.client_id = p_invoice.client_id and i.status <> 'void' and i.id <> p_invoice.id
      ) then
        raise exception 'session_already_billed' using errcode = '23514';
      end if;
      v_description := coalesce(v_description, kashcare_private.session_line_description(v_session));
      v_amount := coalesce(v_amount, v_session.fee_paise, v_default_fee, 0);
    end if;

    if v_description is null or char_length(v_description) > 200 or v_amount is null or v_amount > 10000000 then
      raise exception 'invoice_lines_invalid' using errcode = '22023';
    end if;

    insert into kashcare.invoice_items (tenant_id, invoice_id, session_id, description, amount_paise, waived, position)
    values (p_invoice.tenant_id, p_invoice.id, v_session_id, v_description, v_amount,
            coalesce((v_line ->> 'waived')::boolean, false), v_position);
    v_position := v_position + 1;
  end loop;
end
$$;

-- Recalculates a draft's totals from its lines and the practice's current
-- GST setting. Tax is rounded to the nearest paisa, half up.
create or replace function kashcare_private.recalc_invoice(p_invoice uuid)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_invoice kashcare.invoices;
  v_tenant kashcare.tenants;
  v_subtotal integer;
  v_rate integer;
  v_half integer := 0;
  v_igst integer := 0;
begin
  select * into v_invoice from kashcare.invoices i where i.id = p_invoice;
  select * into v_tenant from kashcare.tenants t where t.id = v_invoice.tenant_id;
  select coalesce(sum(it.amount_paise) filter (where not it.waived), 0)::integer into v_subtotal
    from kashcare.invoice_items it where it.invoice_id = p_invoice;
  v_rate := case when v_tenant.gst_enabled then 1800 else 0 end;
  if v_rate > 0 then
    if coalesce(v_invoice.place_of_supply, v_tenant.state_code) = v_tenant.state_code then
      v_half := round(v_subtotal::numeric * (v_rate / 2) / 10000)::integer;
    else
      v_igst := round(v_subtotal::numeric * v_rate / 10000)::integer;
    end if;
  end if;
  update kashcare.invoices
     set subtotal_paise = v_subtotal, cgst_paise = v_half, sgst_paise = v_half, igst_paise = v_igst,
         total_paise = v_subtotal + 2 * v_half + v_igst, gst_rate_bp = v_rate,
         sac_code = case when v_rate > 0 then v_tenant.sac_code end,
         place_of_supply = case when v_rate > 0 then coalesce(v_invoice.place_of_supply, v_tenant.state_code) end
   where id = p_invoice;
end
$$;

-- Paid, partly paid or issued, from the payments that stand.
create or replace function kashcare_private.refresh_invoice_status(p_invoice uuid)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_total integer;
  v_paid integer;
begin
  select i.total_paise into v_total from kashcare.invoices i where i.id = p_invoice;
  select coalesce(sum(p.amount_paise), 0)::integer into v_paid from kashcare.payments p
   where p.invoice_id = p_invoice and p.status = 'succeeded' and p.reversed_at is null;
  update kashcare.invoices
     set status = case when v_paid >= v_total then 'paid' when v_paid > 0 then 'partially_paid' else 'issued' end::kashcare.invoice_status
   where id = p_invoice and status in ('issued', 'partially_paid', 'paid');
end
$$;

-- ---------------------------------------------------------------------------
-- Practice billing settings (owners and clinic admins)
-- ---------------------------------------------------------------------------
create or replace function kashcare.update_billing_settings(
  p_tenant uuid,
  p_legal_name text,
  p_billing_address text,
  p_gstin text,
  p_state_code text,
  p_sac_code text,
  p_gst_enabled boolean,
  p_invoice_due_days integer,
  p_default_fee_paise integer
)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_legal text := nullif(btrim(p_legal_name), '');
  v_address text := nullif(btrim(p_billing_address), '');
  v_gstin text := nullif(upper(btrim(p_gstin)), '');
  v_state text := nullif(btrim(p_state_code), '');
  v_sac text := nullif(btrim(p_sac_code), '');
begin
  perform kashcare_private.require_user();
  if not kashcare_private.is_admin(p_tenant) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if (v_legal is not null and char_length(v_legal) not between 2 and 120)
     or (v_address is not null and char_length(v_address) > 300) then
    raise exception 'billing_details_invalid' using errcode = '22023';
  end if;
  if v_gstin is not null and v_gstin !~ '^[0-9]{2}[A-Z0-9]{13}$' then
    raise exception 'gstin_invalid' using errcode = '22023';
  end if;
  if v_state is not null and (v_state !~ '^[0-9]{2}$' or v_state::integer not between 1 and 38) then
    raise exception 'state_code_invalid' using errcode = '22023';
  end if;
  if v_gstin is not null and v_state is not null and left(v_gstin, 2) <> v_state then
    raise exception 'gstin_state_mismatch' using errcode = '22023';
  end if;
  if v_sac is not null and v_sac !~ '^[0-9]{4,8}$' then
    raise exception 'sac_code_invalid' using errcode = '22023';
  end if;
  if p_invoice_due_days is null or p_invoice_due_days not between 0 and 90 then
    raise exception 'due_days_invalid' using errcode = '22023';
  end if;
  if p_default_fee_paise is null or p_default_fee_paise not between 0 and 10000000 then
    raise exception 'fee_invalid' using errcode = '22023';
  end if;
  if coalesce(p_gst_enabled, false)
     and (v_gstin is null or v_legal is null or v_state is null or v_address is null or v_sac is null) then
    raise exception 'gst_details_required' using errcode = '22023';
  end if;

  update kashcare.tenants
     set legal_name = v_legal, billing_address = v_address, gstin = v_gstin, state_code = v_state,
         sac_code = v_sac, gst_enabled = coalesce(p_gst_enabled, false),
         invoice_due_days = p_invoice_due_days, default_fee_paise = p_default_fee_paise
   where id = p_tenant;

  -- Drafts follow the practice's current GST setting.
  perform kashcare_private.recalc_invoice(i.id)
     from kashcare.invoices i where i.tenant_id = p_tenant and i.status = 'draft';
end
$$;

-- ---------------------------------------------------------------------------
-- Invoices
-- ---------------------------------------------------------------------------

-- A client's completed or missed sessions not yet on an invoice that isn't
-- void. Runs as the caller.
create or replace function kashcare.unbilled_sessions(p_tenant uuid, p_client uuid)
returns table (
  session_id uuid,
  starts_at timestamptz,
  kind kashcare.session_kind,
  status kashcare.session_status,
  clinician_name text,
  fee_paise integer,
  description text
)
language sql stable security invoker set search_path = ''
as $$
  select s.id, s.starts_at, s.kind, s.status, nullif(pr.full_name, ''),
         coalesce(s.fee_paise, nullif(t.default_fee_paise, 0)),
         kashcare_private.session_line_description(s)
  from kashcare.sessions s
  join kashcare.session_participants sp on sp.tenant_id = s.tenant_id and sp.session_id = s.id and sp.client_id = p_client
  join kashcare.tenants t on t.id = s.tenant_id
  left join kashcare.profiles pr on pr.id = s.clinician_id
  where s.tenant_id = p_tenant
    and kashcare_private.is_billing(p_tenant)
    and s.status in ('completed', 'no_show')
    and not exists (
      select 1 from kashcare.invoice_items it
      join kashcare.invoices i on i.id = it.invoice_id
      where it.tenant_id = s.tenant_id and it.session_id = s.id and i.client_id = p_client and i.status <> 'void')
  order by s.starts_at desc
  limit 200
$$;

create or replace function kashcare.create_invoice(
  p_tenant uuid, p_client uuid, p_lines jsonb, p_due_on date default null, p_notes text default null
)
returns uuid
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_invoice kashcare.invoices;
begin
  perform kashcare_private.require_user();
  if not kashcare_private.is_billing(p_tenant)
     or not exists (select 1 from kashcare.clients c where c.tenant_id = p_tenant and c.id = p_client and c.deleted_at is null) then
    raise exception 'client_not_found' using errcode = 'P0002';
  end if;
  if p_notes is not null and char_length(p_notes) > 500 then
    raise exception 'invoice_notes_too_long' using errcode = '22023';
  end if;
  insert into kashcare.invoices (tenant_id, client_id, due_on, notes)
  values (p_tenant, p_client, p_due_on, nullif(btrim(p_notes), ''))
  returning * into v_invoice;
  perform kashcare_private.write_invoice_lines(v_invoice, p_lines);
  perform kashcare_private.recalc_invoice(v_invoice.id);
  return v_invoice.id;
end
$$;

create or replace function kashcare.update_invoice_draft(
  p_invoice uuid, p_lines jsonb, p_due_on date, p_notes text, p_place_of_supply text default null
)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_invoice kashcare.invoices := kashcare_private.billing_invoice(p_invoice);
begin
  if v_invoice.status <> 'draft' then
    raise exception 'invoice_not_draft' using errcode = '22023';
  end if;
  if p_notes is not null and char_length(p_notes) > 500 then
    raise exception 'invoice_notes_too_long' using errcode = '22023';
  end if;
  if p_place_of_supply is not null and (p_place_of_supply !~ '^[0-9]{2}$' or p_place_of_supply::integer not between 1 and 38) then
    raise exception 'state_code_invalid' using errcode = '22023';
  end if;
  update kashcare.invoices
     set due_on = p_due_on, notes = nullif(btrim(p_notes), ''), place_of_supply = p_place_of_supply
   where id = v_invoice.id;
  perform kashcare_private.write_invoice_lines(v_invoice, p_lines);
  perform kashcare_private.recalc_invoice(v_invoice.id);
end
$$;

-- Issues a draft: gives it the next number for its financial year and
-- records the practice's and client's details as they are now. The issue
-- date can be up to 30 days back, never ahead.
create or replace function kashcare.issue_invoice(p_invoice uuid, p_issued_on date default null)
returns text
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_invoice kashcare.invoices := kashcare_private.billing_invoice(p_invoice);
  v_tenant kashcare.tenants;
  v_client kashcare.clients;
  v_issued date := coalesce(p_issued_on, kashcare_private.ist_today());
  v_due date;
  v_fy text;
  v_number text;
begin
  if v_invoice.status <> 'draft' then
    raise exception 'invoice_not_draft' using errcode = '22023';
  end if;
  if v_issued > kashcare_private.ist_today() or v_issued < kashcare_private.ist_today() - 30 then
    raise exception 'issue_date_invalid' using errcode = '22023';
  end if;
  -- Totals follow the practice's settings at the moment of issue.
  perform kashcare_private.recalc_invoice(v_invoice.id);
  select * into v_invoice from kashcare.invoices i where i.id = p_invoice;
  if v_invoice.total_paise <= 0 then
    raise exception 'invoice_empty' using errcode = '23514';
  end if;
  v_due := coalesce(v_invoice.due_on, v_issued + (select t.invoice_due_days from kashcare.tenants t where t.id = v_invoice.tenant_id));
  if v_due < v_issued then
    raise exception 'due_before_issue' using errcode = '22023';
  end if;
  select * into v_tenant from kashcare.tenants t where t.id = v_invoice.tenant_id;
  select * into v_client from kashcare.clients c where c.id = v_invoice.client_id;
  if v_invoice.gst_rate_bp > 0 and (v_tenant.gstin is null or v_tenant.billing_address is null) then
    raise exception 'gst_details_required' using errcode = '22023';
  end if;

  v_fy := kashcare_private.financial_year(v_issued);
  v_number := 'INV/' || v_fy || '/' || lpad(kashcare_private.next_counter(v_invoice.tenant_id, 'invoice:' || v_fy)::text, 5, '0');

  update kashcare.invoices
     set status = 'issued', number = v_number, issued_on = v_issued, due_on = v_due,
         issued_at = now(), issued_by = auth.uid(),
         seller_name = coalesce(v_tenant.legal_name, v_tenant.name), seller_address = v_tenant.billing_address,
         seller_gstin = case when v_invoice.gst_rate_bp > 0 then v_tenant.gstin end,
         seller_state_code = v_tenant.state_code,
         bill_to_name = kashcare_private.display_name(v_client.first_name, v_client.last_name, null),
         bill_to_code = v_client.client_code
   where id = v_invoice.id;
  return v_number;
end
$$;

-- A draft that isn't wanted. It keeps no number and frees its sessions.
create or replace function kashcare.discard_invoice_draft(p_invoice uuid)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_invoice kashcare.invoices := kashcare_private.billing_invoice(p_invoice);
begin
  if v_invoice.status <> 'draft' then
    raise exception 'invoice_not_draft' using errcode = '22023';
  end if;
  update kashcare.invoices
     set status = 'void', voided_at = now(), voided_by = auth.uid(), void_reason = 'Draft discarded'
   where id = v_invoice.id;
end
$$;

-- An issued invoice entered in error. It is kept, marked void, and frees its
-- sessions. Payments against it must be reversed first.
create or replace function kashcare.void_invoice(p_invoice uuid, p_reason text)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_invoice kashcare.invoices := kashcare_private.billing_invoice(p_invoice);
  v_reason text := kashcare_private.require_reason(p_reason);
begin
  if v_invoice.status not in ('issued', 'partially_paid', 'paid') then
    raise exception 'invoice_not_issued' using errcode = '22023';
  end if;
  if exists (select 1 from kashcare.payments p
              where p.invoice_id = v_invoice.id and p.status = 'succeeded' and p.reversed_at is null) then
    raise exception 'invoice_has_payments' using errcode = '23514';
  end if;
  perform kashcare_private.set_reason(v_reason);
  update kashcare.invoices
     set status = 'void', voided_at = now(), voided_by = auth.uid(), void_reason = v_reason
   where id = v_invoice.id;
  perform kashcare_private.set_reason(null);
end
$$;

-- A new draft with the same lines as a voided invoice.
create or replace function kashcare.reissue_invoice(p_invoice uuid)
returns uuid
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_old kashcare.invoices := kashcare_private.billing_invoice(p_invoice);
  v_new kashcare.invoices;
  v_lines jsonb;
begin
  if v_old.status <> 'void' or v_old.number is null then
    raise exception 'invoice_not_void' using errcode = '22023';
  end if;
  if exists (select 1 from kashcare.invoices i where i.replaces_invoice_id = v_old.id and i.status <> 'void') then
    raise exception 'invoice_already_reissued' using errcode = '23514';
  end if;
  select jsonb_agg(jsonb_build_object('sessionId', it.session_id, 'description', it.description,
                                      'amountPaise', it.amount_paise, 'waived', it.waived) order by it.position)
    into v_lines
    from kashcare.invoice_items it where it.invoice_id = v_old.id;
  insert into kashcare.invoices (tenant_id, client_id, notes, replaces_invoice_id)
  values (v_old.tenant_id, v_old.client_id, v_old.notes, v_old.id)
  returning * into v_new;
  perform kashcare_private.write_invoice_lines(v_new, v_lines);
  perform kashcare_private.recalc_invoice(v_new.id);
  return v_new.id;
end
$$;

-- ---------------------------------------------------------------------------
-- Payments recorded by hand
-- ---------------------------------------------------------------------------
create or replace function kashcare.record_payment(
  p_invoice uuid, p_amount_paise integer, p_method kashcare.payment_method, p_received_on date, p_reference text default null
)
returns uuid
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_invoice kashcare.invoices := kashcare_private.billing_invoice(p_invoice);
  v_paid integer;
  v_id uuid;
begin
  if v_invoice.status not in ('issued', 'partially_paid') then
    raise exception 'invoice_not_payable' using errcode = '22023';
  end if;
  if p_amount_paise is null or p_amount_paise <= 0 then
    raise exception 'payment_amount_invalid' using errcode = '22023';
  end if;
  if p_method is null then
    raise exception 'payment_method_required' using errcode = '22023';
  end if;
  if p_received_on is null or p_received_on > kashcare_private.ist_today()
     or p_received_on < v_invoice.issued_on - 365 then
    raise exception 'payment_date_invalid' using errcode = '22023';
  end if;
  if p_reference is not null and char_length(btrim(p_reference)) > 80 then
    raise exception 'payment_reference_too_long' using errcode = '22023';
  end if;
  select coalesce(sum(p.amount_paise), 0)::integer into v_paid from kashcare.payments p
   where p.invoice_id = v_invoice.id and p.status = 'succeeded' and p.reversed_at is null;
  if p_amount_paise > v_invoice.total_paise - v_paid then
    raise exception 'payment_exceeds_balance' using errcode = '23514';
  end if;

  insert into kashcare.payments (tenant_id, invoice_id, amount_paise, method, provider, provider_ref, status, received_at)
  values (v_invoice.tenant_id, v_invoice.id, p_amount_paise, p_method, 'manual', nullif(btrim(p_reference), ''),
          'succeeded', (p_received_on + time '12:00') at time zone 'Asia/Kolkata')
  returning id into v_id;
  perform kashcare_private.refresh_invoice_status(v_invoice.id);
  return v_id;
end
$$;

-- A payment recorded in error. It is kept, marked reversed, and no longer
-- counts towards the invoice.
create or replace function kashcare.reverse_payment(p_payment uuid, p_reason text)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_payment kashcare.payments;
  v_reason text := kashcare_private.require_reason(p_reason);
begin
  perform kashcare_private.require_user();
  select * into v_payment from kashcare.payments p where p.id = p_payment;
  if not found or not kashcare_private.is_billing(v_payment.tenant_id) then
    raise exception 'payment_not_found' using errcode = 'P0002';
  end if;
  perform kashcare_private.billing_invoice(v_payment.invoice_id);
  select * into v_payment from kashcare.payments p where p.id = p_payment for update;
  if v_payment.status <> 'succeeded' or v_payment.reversed_at is not null or v_payment.provider <> 'manual' then
    raise exception 'payment_not_reversible' using errcode = '22023';
  end if;
  perform kashcare_private.set_reason(v_reason);
  update kashcare.payments
     set reversed_at = now(), reversed_by = auth.uid(), reverse_reason = v_reason
   where id = v_payment.id;
  perform kashcare_private.refresh_invoice_status(v_payment.invoice_id);
  perform kashcare_private.set_reason(null);
end
$$;

-- ---------------------------------------------------------------------------
-- Reading (as the caller: billing roles see all, clinicians their own clients')
-- ---------------------------------------------------------------------------
create or replace function kashcare.list_invoices(p_tenant uuid, p_status text default null, p_client uuid default null)
returns table (
  id uuid,
  number text,
  status kashcare.invoice_status,
  client_id uuid,
  client_name text,
  client_code text,
  issued_on date,
  due_on date,
  total_paise integer,
  paid_paise integer,
  overdue boolean,
  created_at timestamptz
)
language sql stable security invoker set search_path = ''
as $$
  select i.id, i.number, i.status, c.id,
         coalesce(i.bill_to_name, kashcare_private.display_name(c.first_name, c.last_name, c.preferred_name)),
         c.client_code, i.issued_on, i.due_on, i.total_paise,
         coalesce((select sum(p.amount_paise)::integer from kashcare.payments p
                    where p.invoice_id = i.id and p.status = 'succeeded' and p.reversed_at is null), 0),
         i.status in ('issued', 'partially_paid') and i.due_on < kashcare_private.ist_today(),
         i.created_at
  from kashcare.invoices i
  join kashcare.clients c on c.tenant_id = i.tenant_id and c.id = i.client_id
  where i.tenant_id = p_tenant
    and (p_client is null or i.client_id = p_client)
    and (p_status is null
         or (p_status = 'open' and i.status in ('issued', 'partially_paid'))
         or (p_status = 'overdue' and i.status in ('issued', 'partially_paid') and i.due_on < kashcare_private.ist_today())
         or i.status::text = p_status)
    and not (i.status = 'void' and i.number is null and p_status is distinct from 'void')
  order by i.status = 'draft' desc, i.issued_on desc nulls first, i.number desc nulls last, i.created_at desc
  limit 500
$$;

-- One invoice with its lines and payments, or null if the caller can't see it.
create or replace function kashcare.invoice_detail(p_invoice uuid)
returns jsonb
language sql stable security invoker set search_path = ''
as $$
  select jsonb_build_object(
    'id', i.id, 'tenantId', i.tenant_id, 'number', i.number, 'status', i.status,
    'clientId', i.client_id,
    'billToName', coalesce(i.bill_to_name, kashcare_private.display_name(c.first_name, c.last_name, null)),
    'billToCode', coalesce(i.bill_to_code, c.client_code),
    'issuedOn', i.issued_on, 'dueOn', i.due_on, 'issuedAt', i.issued_at,
    'subtotalPaise', i.subtotal_paise, 'cgstPaise', i.cgst_paise, 'sgstPaise', i.sgst_paise,
    'igstPaise', i.igst_paise, 'totalPaise', i.total_paise, 'gstRateBp', i.gst_rate_bp,
    'placeOfSupply', i.place_of_supply, 'sacCode', i.sac_code, 'notes', i.notes,
    'sellerName', coalesce(i.seller_name, t.legal_name, t.name),
    'sellerAddress', case when i.issued_at is null then t.billing_address else i.seller_address end,
    'sellerGstin', case when i.issued_at is null then (case when t.gst_enabled then t.gstin end) else i.seller_gstin end,
    'sellerStateCode', case when i.issued_at is null then t.state_code else i.seller_state_code end,
    'voidedAt', i.voided_at, 'voidReason', i.void_reason,
    'replacesInvoiceId', i.replaces_invoice_id,
    'replacesNumber', (select r.number from kashcare.invoices r where r.id = i.replaces_invoice_id),
    'replacedById', (select n.id from kashcare.invoices n where n.replaces_invoice_id = i.id and n.status <> 'void' limit 1),
    'createdAt', i.created_at,
    'lines', coalesce((
      select jsonb_agg(jsonb_build_object('id', it.id, 'sessionId', it.session_id, 'description', it.description,
                                          'amountPaise', it.amount_paise, 'waived', it.waived)
                       order by it.position)
      from kashcare.invoice_items it where it.invoice_id = i.id), '[]'::jsonb),
    'payments', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'amountPaise', p.amount_paise, 'method', p.method,
                                          'reference', p.provider_ref, 'receivedAt', p.received_at,
                                          'recordedByName', nullif(pr.full_name, ''),
                                          'reversedAt', p.reversed_at, 'reverseReason', p.reverse_reason)
                       order by p.received_at, p.created_at)
      from kashcare.payments p left join kashcare.profiles pr on pr.id = p.recorded_by
      where p.invoice_id = i.id and p.status = 'succeeded'), '[]'::jsonb)
  )
  from kashcare.invoices i
  join kashcare.clients c on c.tenant_id = i.tenant_id and c.id = i.client_id
  join kashcare.tenants t on t.id = i.tenant_id
  where i.id = p_invoice
$$;

-- Overdue invoices count only payments that stand (same signature as before).
create or replace function kashcare.overdue_invoices(p_tenant uuid)
returns table (
  invoice_id uuid,
  number text,
  client_id uuid,
  client_name text,
  total_paise integer,
  paid_paise integer,
  due_on date,
  days_overdue integer
)
language sql stable security invoker set search_path = ''
as $$
  select
    i.id,
    i.number,
    c.id,
    kashcare_private.display_name(c.first_name, c.last_name, c.preferred_name),
    i.total_paise,
    coalesce((select sum(p.amount_paise)::integer from kashcare.payments p
               where p.invoice_id = i.id and p.status = 'succeeded' and p.reversed_at is null), 0),
    i.due_on,
    (kashcare_private.ist_today() - i.due_on)::integer
  from kashcare.invoices i
  join kashcare.clients c on c.id = i.client_id and c.tenant_id = i.tenant_id
  where i.tenant_id = p_tenant
    and i.status in ('issued', 'partially_paid')
    and i.due_on is not null
    and i.due_on < kashcare_private.ist_today()
  order by i.due_on
$$;

-- ---------------------------------------------------------------------------
-- Execute privileges
-- ---------------------------------------------------------------------------
revoke all on function
  kashcare_private.guard_invoice_items(),
  kashcare_private.billing_invoice(uuid),
  kashcare_private.write_invoice_lines(kashcare.invoices, jsonb),
  kashcare_private.recalc_invoice(uuid),
  kashcare_private.refresh_invoice_status(uuid)
from public, anon, authenticated;

revoke all on function
  kashcare_private.financial_year(date),
  kashcare_private.session_line_description(kashcare.sessions)
from public, anon;
-- Used inside invoker functions, so the caller needs execute.
grant execute on function
  kashcare_private.financial_year(date),
  kashcare_private.session_line_description(kashcare.sessions)
to authenticated;

revoke all on function
  kashcare.update_billing_settings(uuid, text, text, text, text, text, boolean, integer, integer),
  kashcare.unbilled_sessions(uuid, uuid),
  kashcare.create_invoice(uuid, uuid, jsonb, date, text),
  kashcare.update_invoice_draft(uuid, jsonb, date, text, text),
  kashcare.issue_invoice(uuid, date),
  kashcare.discard_invoice_draft(uuid),
  kashcare.void_invoice(uuid, text),
  kashcare.reissue_invoice(uuid),
  kashcare.record_payment(uuid, integer, kashcare.payment_method, date, text),
  kashcare.reverse_payment(uuid, text),
  kashcare.list_invoices(uuid, text, uuid),
  kashcare.invoice_detail(uuid)
from public, anon;

grant execute on function
  kashcare.update_billing_settings(uuid, text, text, text, text, text, boolean, integer, integer),
  kashcare.unbilled_sessions(uuid, uuid),
  kashcare.create_invoice(uuid, uuid, jsonb, date, text),
  kashcare.update_invoice_draft(uuid, jsonb, date, text, text),
  kashcare.issue_invoice(uuid, date),
  kashcare.discard_invoice_draft(uuid),
  kashcare.void_invoice(uuid, text),
  kashcare.reissue_invoice(uuid),
  kashcare.record_payment(uuid, integer, kashcare.payment_method, date, text),
  kashcare.reverse_payment(uuid, text),
  kashcare.list_invoices(uuid, text, uuid),
  kashcare.invoice_detail(uuid)
to authenticated, service_role;
