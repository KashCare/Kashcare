-- The client data export (DPDP access request) catches up with the features
-- built since it was written.
--
-- Additive and re-runnable. Redefines kashcare.export_client_data, now
-- 'kashcare-client-export-v2', with the same access rules:
--   * invoices: due date, subtotal and GST, void details, the lines billed,
--     and for each payment whether it was paid online, its reference,
--     any reversal and its refunds (amount, reason, status, when). Payment
--     links show only when they were made, expired or were cancelled.
--   * for the client's care team only: assessment links sent on each episode
--     (scale and dates), and resources shared with the client (title, link
--     or file name, dates and how often opened).
-- A link's secret is never exported: only its hash is stored anyway.

create or replace function kashcare.export_client_data(p_client uuid, p_reason text)
returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_client kashcare.clients;
  v_reason text := kashcare_private.require_reason(p_reason);
  v_tenant kashcare.tenants;
  v_clinical boolean;
  v_result jsonb;
begin
  perform kashcare_private.require_user();
  select * into v_client from kashcare.clients c where c.id = p_client and c.deleted_at is null;
  if not found or not kashcare_private.can_see_client(v_client.tenant_id, v_client.id, v_client.primary_clinician_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  select * into v_tenant from kashcare.tenants t where t.id = v_client.tenant_id;
  v_clinical := kashcare_private.on_care_team(v_client.tenant_id, v_client.id);

  v_result := jsonb_build_object(
    'format', 'kashcare-client-export-v2',
    'generated_at', now(),
    'practice', jsonb_build_object('name', v_tenant.name, 'legal_name', v_tenant.legal_name, 'city', v_tenant.city),
    'client', jsonb_build_object(
      'client_code', v_client.client_code,
      'first_name', v_client.first_name, 'last_name', v_client.last_name, 'preferred_name', v_client.preferred_name,
      'date_of_birth', v_client.date_of_birth, 'gender', v_client.gender,
      'phone', v_client.phone, 'email', v_client.email, 'preferred_language', v_client.preferred_language,
      'referral_source', v_client.referral_source,
      'emergency_contact', jsonb_build_object('name', v_client.emergency_contact_name,
        'phone', v_client.emergency_contact_phone, 'relationship', v_client.emergency_contact_relation),
      'status', v_client.status, 'added_on', v_client.created_at,
      'archived_at', v_client.archived_at, 'discharged_at', v_client.discharged_at,
      'erasure_requested_at', v_client.erasure_requested_at, 'records_kept_until', v_client.retain_until
    ),
    'guardians', coalesce((
      select jsonb_agg(jsonb_build_object('name', g.full_name, 'relationship', cg.relationship,
               'phone', g.phone, 'email', g.email, 'has_legal_authority', cg.has_legal_authority) order by g.full_name)
      from kashcare.client_guardians cg
      join kashcare.guardians g on g.tenant_id = cg.tenant_id and g.id = cg.guardian_id and g.deleted_at is null
      where cg.tenant_id = v_client.tenant_id and cg.client_id = v_client.id), '[]'::jsonb),
    'consents', coalesce((
      select jsonb_agg(jsonb_build_object('purpose', cs.type, 'status', cs.status, 'method', cs.method,
               'given_by', cs.given_by, 'wording_version', cs.template_version, 'language', cs.language,
               'granted_at', cs.granted_at, 'revoked_at', cs.revoked_at, 'recorded_at', cs.created_at) order by cs.created_at)
      from kashcare.consents cs where cs.tenant_id = v_client.tenant_id and cs.client_id = v_client.id), '[]'::jsonb),
    'sessions', coalesce((
      select jsonb_agg(jsonb_build_object('starts_at', s.starts_at, 'ends_at', s.ends_at, 'kind', s.kind,
               'mode', s.mode, 'status', s.status, 'attendance', sp.attendance, 'clinician', p.full_name) order by s.starts_at)
      from kashcare.session_participants sp
      join kashcare.sessions s on s.tenant_id = sp.tenant_id and s.id = sp.session_id
      left join kashcare.profiles p on p.id = s.clinician_id
      where sp.tenant_id = v_client.tenant_id and sp.client_id = v_client.id), '[]'::jsonb),
    'invoices', coalesce((
      select jsonb_agg(jsonb_build_object('number', i.number, 'issued_on', i.issued_on, 'due_on', i.due_on, 'status', i.status,
               'subtotal_paise', i.subtotal_paise, 'gst_paise', i.cgst_paise + i.sgst_paise + i.igst_paise,
               'total_paise', i.total_paise,
               'voided_at', i.voided_at, 'void_reason', i.void_reason,
               'lines', coalesce((select jsonb_agg(jsonb_build_object('description', it.description,
                   'amount_paise', it.amount_paise, 'waived', it.waived) order by it.created_at, it.id)
                 from kashcare.invoice_items it where it.tenant_id = i.tenant_id and it.invoice_id = i.id), '[]'::jsonb),
               'payments', coalesce((select jsonb_agg(jsonb_build_object('amount_paise', pm.amount_paise,
                   'method', pm.method, 'status', pm.status, 'received_at', pm.received_at,
                   'paid_online', pm.provider <> 'manual',
                   'reference', case when pm.provider = 'manual' then pm.provider_ref else pm.provider_payment_id end,
                   'reversed_at', pm.reversed_at, 'reverse_reason', pm.reverse_reason,
                   'refunds', coalesce((select jsonb_agg(jsonb_build_object('amount_paise', rf.amount_paise,
                       'method', rf.method, 'status', rf.status, 'reason', rf.reason,
                       'requested_at', rf.created_at, 'refunded_at', rf.refunded_at) order by rf.created_at)
                     from kashcare.refunds rf where rf.tenant_id = pm.tenant_id and rf.payment_id = pm.id), '[]'::jsonb)
                 ) order by pm.created_at)
                 from kashcare.payments pm where pm.tenant_id = i.tenant_id and pm.invoice_id = i.id), '[]'::jsonb),
               -- When payment links were made; never their secrets.
               'payment_links', coalesce((select jsonb_agg(jsonb_build_object('created_at', pl.created_at,
                   'expires_at', pl.expires_at, 'cancelled_at', pl.revoked_at) order by pl.created_at)
                 from kashcare.payment_links pl where pl.tenant_id = i.tenant_id and pl.invoice_id = i.id), '[]'::jsonb)
             ) order by i.created_at)
      from kashcare.invoices i where i.tenant_id = v_client.tenant_id and i.client_id = v_client.id), '[]'::jsonb),
    'data_requests', coalesce((
      select jsonb_agg(jsonb_build_object('reference', r.reference, 'kind', r.kind, 'status', r.status,
               'received_on', r.received_on, 'closed_at', r.closed_at, 'outcome', r.outcome) order by r.created_at)
      from kashcare.data_requests r where r.tenant_id = v_client.tenant_id and r.client_id = v_client.id), '[]'::jsonb)
  );

  if v_clinical then
    v_result := v_result || jsonb_build_object(
      'clinical_records_included', true,
      'episodes', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'start_date', e.start_date, 'end_date', e.end_date, 'status', e.status,
                 'presenting_concern', e.presenting_concern, 'discharge_summary', e.discharge_summary,
                 'notes', coalesce((
                   select jsonb_agg(jsonb_build_object('template', n.template, 'signed_at', n.signed_at,
                            'amends_earlier_note', n.amends_note_id is not null, 'content', n.content) order by n.signed_at)
                   from kashcare.notes n
                   where n.tenant_id = e.tenant_id and n.episode_id = e.id and n.deleted_at is null and n.status = 'signed'
                     and kashcare_private.can_read_note(n.tenant_id, n.episode_id, n.author_id)), '[]'::jsonb),
                 'treatment_plans', coalesce((
                   select jsonb_agg(jsonb_build_object('status', tp.status, 'review_date', tp.review_date,
                            'goals', coalesce((select jsonb_agg(jsonb_build_object('description', g.description,
                                'interventions', g.interventions, 'target_date', g.target_date, 'status', g.status,
                                'progress', g.progress) order by g.created_at)
                              from kashcare.treatment_goals g
                              where g.tenant_id = tp.tenant_id and g.plan_id = tp.id and g.deleted_at is null), '[]'::jsonb)
                          ) order by tp.created_at)
                   from kashcare.treatment_plans tp
                   where tp.tenant_id = e.tenant_id and tp.episode_id = e.id and tp.deleted_at is null), '[]'::jsonb),
                 'assessments', coalesce((
                   select jsonb_agg(jsonb_build_object('scale', a.name, 'administered_at', ar.administered_at,
                            'total_score', ar.total_score, 'severity', ar.severity_band) order by ar.administered_at)
                   from kashcare.assessment_results ar
                   join kashcare.assessments a on a.id = ar.assessment_id
                   where ar.tenant_id = e.tenant_id and ar.episode_id = e.id and ar.deleted_at is null), '[]'::jsonb),
                 -- Assessment links sent to the client; never their secrets.
                 'assessment_links', coalesce((
                   select jsonb_agg(jsonb_build_object('scale', a.name, 'sent_at', al.created_at, 'expires_at', al.expires_at,
                            'completed_at', al.completed_at, 'cancelled_at', al.revoked_at) order by al.created_at)
                   from kashcare.assessment_links al
                   join kashcare.assessments a on a.id = al.assessment_id
                   where al.tenant_id = e.tenant_id and al.episode_id = e.id), '[]'::jsonb)
               ) order by e.start_date)
        from kashcare.episodes e
        where e.tenant_id = v_client.tenant_id and e.client_id = v_client.id and e.deleted_at is null
          and kashcare_private.can_see_episode(e.tenant_id, e.id, e.primary_clinician_id)), '[]'::jsonb),
      -- Worksheets, handouts and links shared with the client; never the links' secrets.
      'shared_resources', coalesce((
        select jsonb_agg(jsonb_build_object('title', r.title, 'kind', r.kind,
                 'link', case when r.kind = 'link' then r.url end, 'file_name', r.file_name,
                 'shared_at', s.created_at, 'expires_at', s.expires_at, 'cancelled_at', s.revoked_at,
                 'times_opened', s.open_count, 'last_opened_at', s.last_opened_at) order by s.created_at)
        from kashcare.resource_shares s
        join kashcare.resources r on r.tenant_id = s.tenant_id and r.id = s.resource_id
        where s.tenant_id = v_client.tenant_id and s.client_id = v_client.id), '[]'::jsonb),
      'not_included', 'Draft notes, and episodes you are not assigned to.'
    );
  else
    v_result := v_result || jsonb_build_object(
      'clinical_records_included', false,
      'not_included', 'Clinical records (notes, plans, assessments, assessment links and resources shared). The client''s clinician can include them.'
    );
  end if;

  perform kashcare_private.log_event(v_client.tenant_id, 'export', 'clients', v_client.id, v_reason);
  return v_result;
end
$$;
