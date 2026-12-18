-- Billing, part 2: payment links clients pay through a (mock) gateway,
-- refunds, and billing reports.
--
-- Additive and re-runnable. No enum or column changes to what exists, beyond
-- two new columns on payments. Adds:
--   * payment_links: a link front desk copies for one issued invoice. Only a
--     SHA-256 hash of its secret is stored. It lasts 7 days, can be
--     cancelled, and making a new one cancels the old. Reached only through
--     functions.
--   * kashcare_pay: the only functions a person without an account can call
--     here (anon only). Opening a link shows the invoice (no client name);
--     starting a checkout records a pending online payment for what is owed.
--     Every reason a link can't be used gives the same answer
--     (link_unavailable).
--   * kashcare_gateway: what the payment gateway's signed callbacks do
--     (payment captured or failed, refund processed or failed). Callable only
--     by kashcare_payment_gateway, a role the API switches to after it has
--     checked the gateway's signature. anon and signed-in users can't call
--     them, so a payment can't be confirmed from the browser.
--   * refunds: full or partial, with a reason, against one payment. A payment
--     recorded by hand is refunded by hand (recorded at once); an online one
--     through the gateway (pending until the gateway confirms). What an
--     invoice has been paid is now payments less refunds, so a refund
--     reopens the balance, and a fully refunded invoice can be voided.
--   * Reports for billing roles: collections by day and method, outstanding
--     invoices by age, and a GST summary by month.
--
-- Refunds don't change an issued invoice's GST. Whether a credit note is
-- needed is for the practice's tax adviser.

-- ---------------------------------------------------------------------------
-- The gateway role: confirms online payments and refunds, nothing else
-- ---------------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'kashcare_payment_gateway') then
    create role kashcare_payment_gateway with nologin noinherit nosuperuser nocreatedb nocreaterole nobypassrls noreplication;
  end if;
  if exists (select 1 from pg_roles where rolname = 'kashcare_api') then
    grant kashcare_payment_gateway to kashcare_api;
  end if;
end
$$;

comment on role kashcare_payment_gateway is
  'KashCare payment gateway callbacks. The API switches to it only after checking the gateway signature. Can call kashcare_gateway functions only.';

-- ---------------------------------------------------------------------------
-- Payments: online ones start pending and are confirmed by the gateway
-- ---------------------------------------------------------------------------
alter table kashcare.payments
  add column if not exists provider_payment_id text check (provider_payment_id is null or char_length(provider_payment_id) <= 80),
  add column if not exists payment_link_id uuid;

-- An online order id identifies one payment.
create unique index if not exists payments_provider_order_idx on kashcare.payments (provider, provider_ref)
  where provider <> 'manual';

-- Money only moves forward: a pending online payment is captured (once, with
-- the date it was received) or fails. Nothing else changes after it's made.
create or replace function kashcare_private.guard_payments()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if new.amount_paise <> old.amount_paise or new.invoice_id <> old.invoice_id or new.method <> old.method
     or new.provider <> old.provider or new.provider_ref is distinct from old.provider_ref
     or new.payment_link_id is distinct from old.payment_link_id then
    raise exception 'payment_locked' using errcode = '42501';
  end if;
  if old.status = 'pending' then
    if new.status = 'pending' and (new.received_at is distinct from old.received_at
                                   or new.provider_payment_id is distinct from old.provider_payment_id) then
      raise exception 'payment_locked' using errcode = '42501';
    end if;
    if new.status = 'failed' and new.received_at is not null then
      raise exception 'payment_locked' using errcode = '42501';
    end if;
    if new.status = 'refunded' then
      raise exception 'payment_locked' using errcode = '42501';
    end if;
    return new;
  end if;
  if new.received_at is distinct from old.received_at
     or new.provider_payment_id is distinct from old.provider_payment_id then
    raise exception 'payment_locked' using errcode = '42501';
  end if;
  if old.reversed_at is not null or old.status in ('refunded', 'failed') then
    raise exception 'payment_locked' using errcode = '42501';
  end if;
  if old.status = 'succeeded' and new.status <> 'succeeded' then
    raise exception 'payment_locked' using errcode = '42501';
  end if;
  return new;
end
$$;

-- ---------------------------------------------------------------------------
-- Payment links
-- ---------------------------------------------------------------------------
create table if not exists kashcare.payment_links (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references kashcare.tenants (id) on delete restrict,
  invoice_id uuid not null,
  token_hash bytea not null unique check (octet_length(token_hash) = 32),
  created_by uuid not null references kashcare.profiles (id) on delete restrict,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  revoked_by uuid references kashcare.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, invoice_id) references kashcare.invoices (tenant_id, id) on delete restrict,
  check (expires_at > created_at and expires_at <= created_at + interval '30 days'),
  check (revoked_by is null or revoked_at is not null)
);

comment on table kashcare.payment_links is
  'Links a client uses to pay one invoice online. Only a hash of the secret is stored. Written only through functions.';

create index if not exists payment_links_invoice_idx on kashcare.payment_links (tenant_id, invoice_id, created_at desc);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'payments_link_fk') then
    alter table kashcare.payments add constraint payments_link_fk
      foreign key (tenant_id, payment_link_id) references kashcare.payment_links (tenant_id, id) on delete restrict;
  end if;
end
$$;

alter table kashcare.payment_links enable row level security;
alter table kashcare.payment_links force row level security;
revoke all on kashcare.payment_links from public, anon, authenticated;
-- Billing roles see when a link was made and until when it works; never its hash.
grant select (id, tenant_id, invoice_id, created_by, created_at, expires_at, revoked_at, revoked_by, updated_at)
  on kashcare.payment_links to authenticated;
drop policy if exists payment_links_select on kashcare.payment_links;
create policy payment_links_select on kashcare.payment_links for select to authenticated
  using (kashcare_private.is_billing(tenant_id));

-- Once made, a link can only be cancelled, once.
create or replace function kashcare_private.guard_payment_link()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if (to_jsonb(new) - array['revoked_at', 'revoked_by', 'updated_at'])
     <> (to_jsonb(old) - array['revoked_at', 'revoked_by', 'updated_at'])
     or (old.revoked_at is not null and new.revoked_at is distinct from old.revoked_at) then
    raise exception 'payment_link_immutable' using errcode = '42501';
  end if;
  return new;
end
$$;

drop trigger if exists guard_payment_link on kashcare.payment_links;
create trigger guard_payment_link before update on kashcare.payment_links
  for each row execute function kashcare_private.guard_payment_link();

drop trigger if exists touch_updated_at on kashcare.payment_links;
create trigger touch_updated_at before update on kashcare.payment_links
  for each row execute function kashcare_private.touch_updated_at();

drop trigger if exists audit_row_change on kashcare.payment_links;
create trigger audit_row_change after insert or update on kashcare.payment_links
  for each row execute function kashcare_private.audit_row_change();

-- ---------------------------------------------------------------------------
-- Refunds
-- ---------------------------------------------------------------------------
create table if not exists kashcare.refunds (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references kashcare.tenants (id) on delete restrict,
  invoice_id uuid not null,
  payment_id uuid not null,
  amount_paise integer not null check (amount_paise > 0),
  method kashcare.payment_method not null,
  provider text not null check (provider ~ '^[a-z_]{2,30}$'),
  provider_ref text check (provider_ref is null or char_length(provider_ref) <= 80),
  status kashcare.payment_status not null,
  reason text not null check (char_length(reason) between 3 and 500),
  refunded_at timestamptz,
  created_by uuid references kashcare.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, invoice_id) references kashcare.invoices (tenant_id, id) on delete restrict,
  foreign key (tenant_id, payment_id) references kashcare.payments (tenant_id, id) on delete restrict,
  check (status in ('pending', 'succeeded', 'failed')),
  check ((status = 'succeeded') = (refunded_at is not null)),
  check (provider = 'manual' or provider_ref is not null)
);

comment on table kashcare.refunds is
  'Money returned against one payment, in full or in part, with a reason. Written only through functions.';

create index if not exists refunds_payment_idx on kashcare.refunds (tenant_id, payment_id);
create index if not exists refunds_invoice_idx on kashcare.refunds (tenant_id, invoice_id);
create unique index if not exists refunds_provider_ref_idx on kashcare.refunds (provider, provider_ref)
  where provider <> 'manual';

alter table kashcare.refunds enable row level security;
alter table kashcare.refunds force row level security;
revoke all on kashcare.refunds from public, anon, authenticated;
grant select on kashcare.refunds to authenticated;
drop policy if exists refunds_select on kashcare.refunds;
create policy refunds_select on kashcare.refunds for select to authenticated
  using (kashcare_private.is_billing(tenant_id) or kashcare_private.invoice_on_care_team(tenant_id, invoice_id));

-- A refund only moves forward: pending to processed or failed.
create or replace function kashcare_private.guard_refund()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if (to_jsonb(new) - array['status', 'refunded_at', 'updated_at'])
     <> (to_jsonb(old) - array['status', 'refunded_at', 'updated_at'])
     or old.status <> 'pending' then
    raise exception 'refund_locked' using errcode = '42501';
  end if;
  return new;
end
$$;

drop trigger if exists guard_refund on kashcare.refunds;
create trigger guard_refund before update on kashcare.refunds
  for each row execute function kashcare_private.guard_refund();

drop trigger if exists touch_updated_at on kashcare.refunds;
create trigger touch_updated_at before update on kashcare.refunds
  for each row execute function kashcare_private.touch_updated_at();

drop trigger if exists audit_row_change on kashcare.refunds;
create trigger audit_row_change after insert or update on kashcare.refunds
  for each row execute function kashcare_private.audit_row_change();

-- ---------------------------------------------------------------------------
-- What has been paid: payments that stand, less refunds processed
-- ---------------------------------------------------------------------------
create or replace function kashcare_private.invoice_net_paid(p_invoice uuid)
returns integer
language sql stable security definer set search_path = ''
as $$
  select (coalesce((select sum(p.amount_paise) from kashcare.payments p
                     where p.invoice_id = p_invoice and p.status = 'succeeded' and p.reversed_at is null), 0)
        - coalesce((select sum(r.amount_paise) from kashcare.refunds r
                     where r.invoice_id = p_invoice and r.status = 'succeeded'), 0))::integer
$$;

create or replace function kashcare_private.refresh_invoice_status(p_invoice uuid)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_total integer;
  v_paid integer := kashcare_private.invoice_net_paid(p_invoice);
begin
  select i.total_paise into v_total from kashcare.invoices i where i.id = p_invoice;
  update kashcare.invoices
     set status = case when v_paid >= v_total then 'paid' when v_paid > 0 then 'partially_paid' else 'issued' end::kashcare.invoice_status
   where id = p_invoice and status in ('issued', 'partially_paid', 'paid');
end
$$;

-- A random secret: 244 random bits from two version-4 UUIDs.
create or replace function kashcare_private.random_secret()
returns text
language sql volatile set search_path = ''
as $$
  select replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')
$$;

-- ---------------------------------------------------------------------------
-- Payments recorded by hand and voiding now count refunds
-- ---------------------------------------------------------------------------
create or replace function kashcare.record_payment(
  p_invoice uuid, p_amount_paise integer, p_method kashcare.payment_method, p_received_on date, p_reference text default null
)
returns uuid
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_invoice kashcare.invoices := kashcare_private.billing_invoice(p_invoice);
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
  if p_amount_paise > v_invoice.total_paise - kashcare_private.invoice_net_paid(v_invoice.id) then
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

-- A hand-recorded payment entered in error. Once money has been refunded
-- against it, it is no longer an error to undo.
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
  if exists (select 1 from kashcare.refunds r where r.payment_id = v_payment.id and r.status <> 'failed') then
    raise exception 'payment_has_refunds' using errcode = '23514';
  end if;
  perform kashcare_private.set_reason(v_reason);
  update kashcare.payments
     set reversed_at = now(), reversed_by = auth.uid(), reverse_reason = v_reason
   where id = v_payment.id;
  perform kashcare_private.refresh_invoice_status(v_payment.invoice_id);
  perform kashcare_private.set_reason(null);
end
$$;

-- An issued invoice can be voided once nothing paid against it is left
-- (every payment reversed or refunded) and no refund is still with the gateway.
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
  if kashcare_private.invoice_net_paid(v_invoice.id) > 0
     or exists (select 1 from kashcare.refunds r where r.invoice_id = v_invoice.id and r.status = 'pending') then
    raise exception 'invoice_has_payments' using errcode = '23514';
  end if;
  perform kashcare_private.set_reason(v_reason);
  update kashcare.invoices
     set status = 'void', voided_at = now(), voided_by = auth.uid(), void_reason = v_reason
   where id = v_invoice.id;
  update kashcare.payment_links
     set revoked_at = now(), revoked_by = auth.uid()
   where invoice_id = v_invoice.id and revoked_at is null;
  perform kashcare_private.set_reason(null);
end
$$;

-- ---------------------------------------------------------------------------
-- Payment links, for billing roles
-- ---------------------------------------------------------------------------

-- Makes a link for an issued invoice that still has something owing and
-- returns its secret, which is never stored or shown again. Any earlier
-- link for the invoice stops working.
create or replace function kashcare.create_payment_link(p_invoice uuid)
returns table (id uuid, token text, expires_at timestamptz)
language plpgsql volatile security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  v_user uuid := kashcare_private.require_user();
  v_invoice kashcare.invoices := kashcare_private.billing_invoice(p_invoice);
  v_token text := kashcare_private.random_secret();
  v_id uuid;
  v_expires timestamptz := now() + interval '7 days';
begin
  if v_invoice.status not in ('issued', 'partially_paid')
     or kashcare_private.invoice_net_paid(v_invoice.id) >= v_invoice.total_paise then
    raise exception 'invoice_not_payable' using errcode = '22023';
  end if;
  update kashcare.payment_links l
     set revoked_at = now(), revoked_by = v_user
   where l.invoice_id = v_invoice.id and l.revoked_at is null;
  insert into kashcare.payment_links (tenant_id, invoice_id, token_hash, created_by, expires_at)
  values (v_invoice.tenant_id, v_invoice.id, kashcare_private.link_token_hash(v_token), v_user, v_expires)
  returning payment_links.id into v_id;

  id := v_id; token := v_token; expires_at := v_expires;
  return next;
end
$$;

create or replace function kashcare.revoke_payment_link(p_link uuid)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_user uuid := kashcare_private.require_user();
  v_link kashcare.payment_links;
begin
  select * into v_link from kashcare.payment_links l where l.id = p_link for update;
  if not found or not kashcare_private.is_billing(v_link.tenant_id) then
    raise exception 'link_not_found' using errcode = 'P0002';
  end if;
  if v_link.revoked_at is not null or v_link.expires_at <= now() then
    raise exception 'link_not_waiting' using errcode = '22023';
  end if;
  update kashcare.payment_links set revoked_at = now(), revoked_by = v_user where id = v_link.id;
end
$$;

-- ---------------------------------------------------------------------------
-- Refunds, for billing roles
-- ---------------------------------------------------------------------------

-- Refunds part or all of a payment. A hand-recorded payment is refunded by
-- hand and the refund counts at once (p_method says how the money went
-- back). An online payment is refunded through the gateway: the refund is
-- pending until the gateway confirms it, and goes back the way it came.
create or replace function kashcare.refund_payment(
  p_payment uuid, p_amount_paise integer, p_reason text, p_method kashcare.payment_method default null
)
returns table (id uuid, status kashcare.payment_status, provider text, provider_ref text, provider_payment_id text)
language plpgsql volatile security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  v_payment kashcare.payments;
  v_reason text := kashcare_private.require_reason(p_reason);
  v_refundable integer;
  v_refund kashcare.refunds;
begin
  perform kashcare_private.require_user();
  select * into v_payment from kashcare.payments p where p.id = p_payment;
  if not found or not kashcare_private.is_billing(v_payment.tenant_id) then
    raise exception 'payment_not_found' using errcode = 'P0002';
  end if;
  perform kashcare_private.billing_invoice(v_payment.invoice_id);
  select * into v_payment from kashcare.payments p where p.id = p_payment for update;
  if v_payment.status <> 'succeeded' or v_payment.reversed_at is not null then
    raise exception 'payment_not_refundable' using errcode = '22023';
  end if;
  select v_payment.amount_paise - coalesce(sum(r.amount_paise), 0)::integer into v_refundable
    from kashcare.refunds r where r.payment_id = v_payment.id and r.status <> 'failed';
  if p_amount_paise is null or p_amount_paise <= 0 then
    raise exception 'refund_amount_invalid' using errcode = '22023';
  end if;
  if p_amount_paise > v_refundable then
    raise exception 'refund_exceeds_payment' using errcode = '23514';
  end if;

  perform kashcare_private.set_reason(v_reason);
  if v_payment.provider = 'manual' then
    if p_method is null then
      raise exception 'payment_method_required' using errcode = '22023';
    end if;
    insert into kashcare.refunds (tenant_id, invoice_id, payment_id, amount_paise, method, provider, status, reason, refunded_at, created_by)
    values (v_payment.tenant_id, v_payment.invoice_id, v_payment.id, p_amount_paise, p_method, 'manual', 'succeeded', v_reason, now(), auth.uid())
    returning * into v_refund;
    perform kashcare_private.refresh_invoice_status(v_payment.invoice_id);
  else
    insert into kashcare.refunds (tenant_id, invoice_id, payment_id, amount_paise, method, provider, provider_ref, status, reason, created_by)
    values (v_payment.tenant_id, v_payment.invoice_id, v_payment.id, p_amount_paise, v_payment.method, v_payment.provider,
            'rfnd_' || left(kashcare_private.random_secret(), 24), 'pending', v_reason, auth.uid())
    returning * into v_refund;
  end if;
  perform kashcare_private.set_reason(null);

  id := v_refund.id; status := v_refund.status; provider := v_refund.provider;
  provider_ref := v_refund.provider_ref; provider_payment_id := v_payment.provider_payment_id;
  return next;
end
$$;

-- ---------------------------------------------------------------------------
-- Reading (as the caller), now with refunds, online payments and links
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
         (coalesce((select sum(p.amount_paise) from kashcare.payments p
                     where p.invoice_id = i.id and p.status = 'succeeded' and p.reversed_at is null), 0)
          - coalesce((select sum(r.amount_paise) from kashcare.refunds r
                       where r.invoice_id = i.id and r.status = 'succeeded'), 0))::integer,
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
                                          'online', p.provider <> 'manual',
                                          'reference', case when p.provider = 'manual' then p.provider_ref else p.provider_payment_id end,
                                          'receivedAt', p.received_at,
                                          'recordedByName', case when p.provider = 'manual' then nullif(pr.full_name, '') end,
                                          'reversedAt', p.reversed_at, 'reverseReason', p.reverse_reason,
                                          'refunds', coalesce((
                                            select jsonb_agg(jsonb_build_object('id', r.id, 'amountPaise', r.amount_paise,
                                                     'method', r.method, 'status', r.status, 'reason', r.reason,
                                                     'refundedAt', r.refunded_at, 'createdAt', r.created_at,
                                                     'createdByName', nullif(rp.full_name, ''))
                                                   order by r.created_at)
                                            from kashcare.refunds r left join kashcare.profiles rp on rp.id = r.created_by
                                            where r.payment_id = p.id), '[]'::jsonb))
                       order by p.received_at, p.created_at)
      from kashcare.payments p left join kashcare.profiles pr on pr.id = p.recorded_by
      where p.invoice_id = i.id and p.status = 'succeeded'), '[]'::jsonb),
    'paymentLink', (
      select jsonb_build_object('id', l.id, 'createdAt', l.created_at, 'expiresAt', l.expires_at)
      from kashcare.payment_links l
      where l.invoice_id = i.id and l.revoked_at is null and l.expires_at > now()
      order by l.created_at desc limit 1)
  )
  from kashcare.invoices i
  join kashcare.clients c on c.tenant_id = i.tenant_id and c.id = i.client_id
  join kashcare.tenants t on t.id = i.tenant_id
  where i.id = p_invoice
$$;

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
    (coalesce((select sum(p.amount_paise) from kashcare.payments p
                where p.invoice_id = i.id and p.status = 'succeeded' and p.reversed_at is null), 0)
     - coalesce((select sum(r.amount_paise) from kashcare.refunds r
                  where r.invoice_id = i.id and r.status = 'succeeded'), 0))::integer,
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
-- Reports, for billing roles (as the caller; empty for anyone else)
-- ---------------------------------------------------------------------------

-- Money received and refunded each day (India time) between two dates, by method.
create or replace function kashcare.billing_collections(p_tenant uuid, p_from date, p_to date)
returns table (day date, method kashcare.payment_method, received_paise bigint, payments integer, refunded_paise bigint, refunds integer)
language plpgsql stable security invoker set search_path = ''
as $$
begin
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 366 then
    raise exception 'report_range_invalid' using errcode = '22023';
  end if;
  return query
  with moves as (
    select (p.received_at at time zone 'Asia/Kolkata')::date as d, p.method as m, p.amount_paise::bigint as received, 0::bigint as refunded
    from kashcare.payments p
    where p.tenant_id = p_tenant and p.status = 'succeeded' and p.reversed_at is null
      and p.received_at >= (p_from::timestamp at time zone 'Asia/Kolkata')
      and p.received_at < ((p_to + 1)::timestamp at time zone 'Asia/Kolkata')
    union all
    select (r.refunded_at at time zone 'Asia/Kolkata')::date, r.method, 0, r.amount_paise::bigint
    from kashcare.refunds r
    where r.tenant_id = p_tenant and r.status = 'succeeded'
      and r.refunded_at >= (p_from::timestamp at time zone 'Asia/Kolkata')
      and r.refunded_at < ((p_to + 1)::timestamp at time zone 'Asia/Kolkata')
  )
  select mv.d, mv.m, sum(mv.received)::bigint, count(*) filter (where mv.received > 0)::integer,
         sum(mv.refunded)::bigint, count(*) filter (where mv.refunded > 0)::integer
  from moves mv
  where kashcare_private.is_billing(p_tenant)
  group by mv.d, mv.m
  order by mv.d, mv.m;
end
$$;

-- Issued invoices with something still owing, with how many days past due
-- each is (zero or less: not yet due).
create or replace function kashcare.billing_outstanding(p_tenant uuid)
returns table (
  invoice_id uuid,
  number text,
  client_id uuid,
  client_name text,
  issued_on date,
  due_on date,
  total_paise integer,
  balance_paise integer,
  days_past_due integer
)
language sql stable security invoker set search_path = ''
as $$
  select o.id, o.number, o.client_id, o.client_name, o.issued_on, o.due_on, o.total_paise,
         o.total_paise - o.paid, (kashcare_private.ist_today() - o.due_on)::integer
  from (
    select i.id, i.number, i.client_id, i.issued_on, i.due_on, i.total_paise,
           coalesce(i.bill_to_name, kashcare_private.display_name(c.first_name, c.last_name, c.preferred_name)) as client_name,
           (coalesce((select sum(p.amount_paise) from kashcare.payments p
                       where p.invoice_id = i.id and p.status = 'succeeded' and p.reversed_at is null), 0)
            - coalesce((select sum(r.amount_paise) from kashcare.refunds r
                         where r.invoice_id = i.id and r.status = 'succeeded'), 0))::integer as paid
    from kashcare.invoices i
    join kashcare.clients c on c.tenant_id = i.tenant_id and c.id = i.client_id
    where i.tenant_id = p_tenant and i.status in ('issued', 'partially_paid')
      and kashcare_private.is_billing(p_tenant)
  ) o
  where o.total_paise > o.paid
  order by o.due_on, o.number
$$;

-- Issued invoices (not void) by month of issue, with taxable value and GST.
create or replace function kashcare.billing_gst_summary(p_tenant uuid, p_from date, p_to date)
returns table (
  month date,
  invoices integer,
  taxable_paise bigint,
  cgst_paise bigint,
  sgst_paise bigint,
  igst_paise bigint,
  total_paise bigint
)
language plpgsql stable security invoker set search_path = ''
as $$
begin
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 731 then
    raise exception 'report_range_invalid' using errcode = '22023';
  end if;
  return query
  select date_trunc('month', i.issued_on)::date, count(*)::integer,
         sum(i.subtotal_paise)::bigint, sum(i.cgst_paise)::bigint, sum(i.sgst_paise)::bigint,
         sum(i.igst_paise)::bigint, sum(i.total_paise)::bigint
  from kashcare.invoices i
  where i.tenant_id = p_tenant and i.status in ('issued', 'partially_paid', 'paid')
    and i.issued_on between p_from and p_to
    and kashcare_private.is_billing(p_tenant)
  group by 1
  order by 1;
end
$$;

-- ---------------------------------------------------------------------------
-- For clients, without an account: the only functions anon can call here
-- ---------------------------------------------------------------------------

-- The link behind a secret if it still works (not cancelled or expired, and
-- the invoice issued and not void); null otherwise.
create or replace function kashcare_private.usable_payment_link(p_token text, p_lock boolean)
returns kashcare.payment_links
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_link kashcare.payment_links;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    return null;
  end if;
  if p_lock then
    select * into v_link from kashcare.payment_links l
    where l.token_hash = kashcare_private.link_token_hash(p_token) for update;
  else
    select * into v_link from kashcare.payment_links l
    where l.token_hash = kashcare_private.link_token_hash(p_token);
  end if;
  if not found
     or v_link.revoked_at is not null
     or v_link.expires_at <= now()
     or not exists (
       select 1 from kashcare.invoices i
       join kashcare.clients c on c.tenant_id = i.tenant_id and c.id = i.client_id
       where i.id = v_link.invoice_id and i.status in ('issued', 'partially_paid', 'paid')
         and c.deleted_at is null
     ) then
    return null;
  end if;
  return v_link;
end
$$;

create schema if not exists kashcare_pay;
revoke all on schema kashcare_pay from public;
grant usage on schema kashcare_pay to anon, service_role;
alter default privileges in schema kashcare_pay revoke execute on functions from public;

-- The invoice as the client sees it: the practice's details, the lines and
-- what is owed. Not the client's name, so a forwarded link says less.
create or replace function kashcare_pay.open(p_token text)
returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_link kashcare.payment_links := kashcare_private.usable_payment_link(p_token, false);
  v_paid integer;
  v_result jsonb;
begin
  if v_link.id is null then
    raise exception 'link_unavailable' using errcode = 'P0002';
  end if;
  v_paid := kashcare_private.invoice_net_paid(v_link.invoice_id);
  select jsonb_build_object(
    'practiceName', t.name,
    'sellerName', i.seller_name, 'sellerAddress', i.seller_address, 'sellerGstin', i.seller_gstin,
    'number', i.number, 'issuedOn', i.issued_on, 'dueOn', i.due_on,
    'lines', coalesce((
      select jsonb_agg(jsonb_build_object('description', it.description, 'amountPaise', it.amount_paise, 'waived', it.waived)
                       order by it.position)
      from kashcare.invoice_items it where it.invoice_id = i.id), '[]'::jsonb),
    'subtotalPaise', i.subtotal_paise, 'cgstPaise', i.cgst_paise, 'sgstPaise', i.sgst_paise,
    'igstPaise', i.igst_paise, 'totalPaise', i.total_paise,
    'paidPaise', v_paid, 'balancePaise', greatest(i.total_paise - v_paid, 0),
    'expiresAt', v_link.expires_at)
  into v_result
  from kashcare.invoices i join kashcare.tenants t on t.id = i.tenant_id
  where i.id = v_link.invoice_id;
  return v_result;
end
$$;

-- Starts paying what is owed: records a pending online payment and returns
-- the gateway order it belongs to. Nothing counts until the gateway
-- confirms it. At most 20 attempts per link an hour.
create or replace function kashcare_pay.start_checkout(p_token text, p_method kashcare.payment_method)
returns table (order_id text, amount_paise integer)
language plpgsql volatile security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  v_link kashcare.payment_links := kashcare_private.usable_payment_link(p_token, true);
  v_invoice kashcare.invoices;
  v_balance integer;
  v_order text := 'order_' || left(kashcare_private.random_secret(), 24);
begin
  if v_link.id is null then
    raise exception 'link_unavailable' using errcode = 'P0002';
  end if;
  if p_method is null or p_method not in ('upi', 'card') then
    raise exception 'payment_method_invalid' using errcode = '22023';
  end if;
  select * into v_invoice from kashcare.invoices i where i.id = v_link.invoice_id for update;
  v_balance := v_invoice.total_paise - kashcare_private.invoice_net_paid(v_invoice.id);
  if v_invoice.status not in ('issued', 'partially_paid') or v_balance <= 0 then
    raise exception 'invoice_already_paid' using errcode = '22023';
  end if;
  if (select count(*) from kashcare.payments p
       where p.payment_link_id = v_link.id and p.created_at > now() - interval '1 hour') >= 20 then
    raise exception 'checkout_limit' using errcode = '22023';
  end if;
  insert into kashcare.payments (tenant_id, invoice_id, amount_paise, method, provider, provider_ref, status, payment_link_id, recorded_by)
  values (v_invoice.tenant_id, v_invoice.id, v_balance, p_method, 'mock', v_order, 'pending', v_link.id, null);

  order_id := v_order; amount_paise := v_balance;
  return next;
end
$$;

-- ---------------------------------------------------------------------------
-- For the payment gateway's signed callbacks (kashcare_payment_gateway only)
--
-- Each is safe to repeat: a gateway may send the same event more than once.
-- An event for an order or refund that isn't pending changes nothing.
-- ---------------------------------------------------------------------------
create schema if not exists kashcare_gateway;
revoke all on schema kashcare_gateway from public;
grant usage on schema kashcare_gateway to kashcare_payment_gateway;
alter default privileges in schema kashcare_gateway revoke execute on functions from public;

-- The gateway captured the money. It counts even if the invoice was paid
-- another way in the meantime: the money has moved, and the invoice then
-- shows it was overpaid so the difference can be refunded.
create or replace function kashcare_gateway.payment_captured(p_order text, p_payment_id text, p_amount_paise integer)
returns boolean
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_payment kashcare.payments;
begin
  select * into v_payment from kashcare.payments p
   where p.provider = 'mock' and p.provider_ref = p_order for update;
  if not found or v_payment.status <> 'pending' then
    return false;
  end if;
  if p_amount_paise is distinct from v_payment.amount_paise
     or p_payment_id is null or char_length(p_payment_id) not between 4 and 80 then
    raise exception 'gateway_event_mismatch' using errcode = '22023';
  end if;
  update kashcare.payments
     set status = 'succeeded', received_at = now(), provider_payment_id = p_payment_id
   where id = v_payment.id;
  perform kashcare_private.refresh_invoice_status(v_payment.invoice_id);
  return true;
end
$$;

create or replace function kashcare_gateway.payment_failed(p_order text)
returns boolean
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_payment kashcare.payments;
begin
  select * into v_payment from kashcare.payments p
   where p.provider = 'mock' and p.provider_ref = p_order for update;
  if not found or v_payment.status <> 'pending' then
    return false;
  end if;
  update kashcare.payments set status = 'failed' where id = v_payment.id;
  return true;
end
$$;

create or replace function kashcare_gateway.refund_processed(p_refund text)
returns boolean
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_refund kashcare.refunds;
begin
  select * into v_refund from kashcare.refunds r
   where r.provider = 'mock' and r.provider_ref = p_refund for update;
  if not found or v_refund.status <> 'pending' then
    return false;
  end if;
  update kashcare.refunds set status = 'succeeded', refunded_at = now() where id = v_refund.id;
  perform kashcare_private.refresh_invoice_status(v_refund.invoice_id);
  return true;
end
$$;

create or replace function kashcare_gateway.refund_failed(p_refund text)
returns boolean
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_refund kashcare.refunds;
begin
  select * into v_refund from kashcare.refunds r
   where r.provider = 'mock' and r.provider_ref = p_refund for update;
  if not found or v_refund.status <> 'pending' then
    return false;
  end if;
  update kashcare.refunds set status = 'failed' where id = v_refund.id;
  return true;
end
$$;

-- ---------------------------------------------------------------------------
-- Execute privileges
-- ---------------------------------------------------------------------------
revoke all on function
  kashcare_private.guard_payment_link(),
  kashcare_private.guard_refund(),
  kashcare_private.invoice_net_paid(uuid),
  kashcare_private.random_secret(),
  kashcare_private.usable_payment_link(text, boolean)
from public, anon, authenticated;

revoke all on function
  kashcare.create_payment_link(uuid),
  kashcare.revoke_payment_link(uuid),
  kashcare.refund_payment(uuid, integer, text, kashcare.payment_method),
  kashcare.billing_collections(uuid, date, date),
  kashcare.billing_outstanding(uuid),
  kashcare.billing_gst_summary(uuid, date, date)
from public, anon;

grant execute on function
  kashcare.create_payment_link(uuid),
  kashcare.revoke_payment_link(uuid),
  kashcare.refund_payment(uuid, integer, text, kashcare.payment_method),
  kashcare.billing_collections(uuid, date, date),
  kashcare.billing_outstanding(uuid),
  kashcare.billing_gst_summary(uuid, date, date)
to authenticated, service_role;

revoke all on function kashcare_pay.open(text), kashcare_pay.start_checkout(text, kashcare.payment_method) from public, authenticated;
grant execute on function kashcare_pay.open(text), kashcare_pay.start_checkout(text, kashcare.payment_method) to anon, service_role;

revoke all on function
  kashcare_gateway.payment_captured(text, text, integer),
  kashcare_gateway.payment_failed(text),
  kashcare_gateway.refund_processed(text),
  kashcare_gateway.refund_failed(text)
from public, anon, authenticated;
grant execute on function
  kashcare_gateway.payment_captured(text, text, integer),
  kashcare_gateway.payment_failed(text),
  kashcare_gateway.refund_processed(text),
  kashcare_gateway.refund_failed(text)
to kashcare_payment_gateway;
