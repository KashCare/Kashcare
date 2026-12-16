"use client";

import { useActionState, useId, useState, useTransition } from "react";
import { Avatar, Badge, Button, Card, Dialog, EmptyState, toast } from "../components/ui";
import { ROLE_LABELS, type Role } from "@/app/lib/permissions";
import { inviteMember, revokeInvitation, type InviteState } from "./actions";

export type TeamMember = { id: string; name: string; roles: Role[]; status: string; isYou: boolean };
export type TeamInvitation = { id: string; email: string; roles: Role[]; expiresAt: string };

const ROLE_HINTS: Partial<Record<Role, string>> = {
  owner: "Full control of the practice, team and billing.",
  clinic_admin: "Runs the practice and team. No access to clinical records.",
  clinician: "Sees and documents their own clients' care.",
  front_desk: "Scheduling, client details and billing. No clinical records.",
  campus_coordinator: "Student records and scheduling. No clinical records.",
};

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("") || "?";

const formatDate = (iso: string) =>
  new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" }).format(new Date(iso));

export default function TeamManager({
  tenantId,
  practiceName,
  canManage,
  invitableRoles,
  members,
  invitations,
}: {
  tenantId: string;
  practiceName: string;
  canManage: boolean;
  invitableRoles: Role[];
  members: TeamMember[];
  invitations: TeamInvitation[];
}) {
  return (
    <div className="ka-stack">
      <Card title={`Members of ${practiceName}`} description={`${members.length} ${members.length === 1 ? "person" : "people"}`} padded={false}>
        <ul className="ka-list" aria-label="Team members">
          {members.map((member) => (
            <li key={member.id} className="ka-list-row ka-team-row">
              <Avatar initials={initials(member.name)} size="sm" tone="neutral" />
              <div>
                <strong>
                  {member.name}
                  {member.isYou && <span className="ka-row-sub ka-inline-sub"> (you)</span>}
                </strong>
                <div className="ka-chip-list">
                  {member.roles.map((role) => (
                    <Badge key={role} tone={role === "clinician" ? "primary" : "neutral"}>
                      {ROLE_LABELS[role]}
                    </Badge>
                  ))}
                </div>
              </div>
              {member.status !== "active" && <Badge tone="warning">{member.status === "suspended" ? "Suspended" : "Invited"}</Badge>}
            </li>
          ))}
        </ul>
      </Card>

      {canManage ? (
        <>
          <InviteForm tenantId={tenantId} roles={invitableRoles} />
          <PendingInvitations tenantId={tenantId} invitations={invitations} />
        </>
      ) : (
        <p className="ka-muted">Only owners and clinic admins can invite people or change roles.</p>
      )}
    </div>
  );
}

function InviteForm({ tenantId, roles }: { tenantId: string; roles: Role[] }) {
  const id = useId();
  const [state, formAction, pending] = useActionState<InviteState, FormData>(inviteMember, { status: "idle" });
  const [copied, setCopied] = useState(false);
  const emailError = state.status === "error" ? state.fieldErrors?.email : undefined;
  const rolesError = state.status === "error" ? state.fieldErrors?.roles : undefined;

  async function copy(link: string) {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      toast("Invitation link copied");
    } catch {
      toast("Couldn't copy. Select the link and copy it manually.");
    }
  }

  return (
    <Card title="Invite a colleague" description="They'll get a one-time link that works for 7 days, only for the email you enter.">
      <form action={formAction} className="ka-stack" noValidate onSubmit={() => setCopied(false)}>
        <input type="hidden" name="tenantId" value={tenantId} />
        <label className="ka-field">
          <span>Work email</span>
          <input
            id={`${id}-email`}
            name="email"
            type="email"
            autoComplete="off"
            required
            aria-invalid={Boolean(emailError) || undefined}
            aria-describedby={emailError ? `${id}-email-error` : undefined}
          />
          {emailError && (
            <small className="ka-field__error" id={`${id}-email-error`}>
              {emailError}
            </small>
          )}
        </label>

        <fieldset className="ka-fieldset" aria-describedby={rolesError ? `${id}-roles-error` : undefined}>
          <legend>Role</legend>
          <div className="ka-role-options">
            {roles.map((role) => (
              <label key={role} className="ka-role-option">
                <input type="checkbox" name="roles" value={role} defaultChecked={role === "clinician"} />
                <span>
                  <strong>{ROLE_LABELS[role]}</strong>
                  <small>{ROLE_HINTS[role]}</small>
                </span>
              </label>
            ))}
          </div>
          {rolesError && (
            <small className="ka-field__error" id={`${id}-roles-error`}>
              {rolesError}
            </small>
          )}
        </fieldset>

        <div className="ka-button-row">
          <Button type="submit" variant="primary" icon="plus" loading={pending}>
            {pending ? "Creating invitation…" : "Create invitation"}
          </Button>
        </div>

        <div aria-live="polite">
          {state.status === "error" && state.message && (
            <p className="ka-inline-error" role="alert">
              {state.message}
            </p>
          )}
          {state.status === "sent" && state.link && (
            <div className="ka-invite-link">
              <p>
                <strong>Invitation created.</strong>{" "}
                {state.delivered ? "We've emailed it." : "Email sending isn't set up yet, so share this link with them yourself. It's shown only once."}
              </p>
              <div className="ka-invite-link__row">
                <input readOnly value={state.link} aria-label="Invitation link" onFocus={(event) => event.currentTarget.select()} />
                <Button size="sm" icon={copied ? "check" : undefined} onClick={() => copy(state.link!)}>
                  {copied ? "Copied" : "Copy link"}
                </Button>
              </div>
            </div>
          )}
        </div>
      </form>
    </Card>
  );
}

function PendingInvitations({ tenantId, invitations }: { tenantId: string; invitations: TeamInvitation[] }) {
  const [confirming, setConfirming] = useState<TeamInvitation | null>(null);
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();

  function revoke() {
    if (!confirming) return;
    setError("");
    startTransition(async () => {
      const result = await revokeInvitation(tenantId, confirming.id);
      if (result.ok) {
        toast(`Invitation for ${confirming.email} cancelled`);
        setConfirming(null);
      } else {
        setError(result.message ?? "We couldn't cancel the invitation.");
      }
    });
  }

  return (
    <Card title="Pending invitations" padded={invitations.length === 0}>
      {invitations.length === 0 ? (
        <EmptyState icon="mail" title="No pending invitations" description="Invitations you create appear here until they're accepted or expire." />
      ) : (
        <ul className="ka-list" aria-label="Pending invitations">
          {invitations.map((invitation) => (
            <li key={invitation.id} className="ka-list-row ka-team-row">
              <Avatar initials={invitation.email[0]?.toUpperCase() ?? "?"} size="sm" tone="neutral" />
              <div>
                <strong className="ka-break">{invitation.email}</strong>
                <small className="ka-row-sub">
                  {invitation.roles.map((role) => ROLE_LABELS[role]).join(", ")} · expires {formatDate(invitation.expiresAt)}
                </small>
              </div>
              <Button size="sm" variant="ghost" onClick={() => setConfirming(invitation)} aria-label={`Cancel invitation for ${invitation.email}`}>
                Cancel
              </Button>
            </li>
          ))}
        </ul>
      )}

      <Dialog
        open={confirming !== null}
        onClose={() => !pending && setConfirming(null)}
        title="Cancel this invitation?"
        description={confirming ? `The link sent to ${confirming.email} will stop working. You can invite them again later.` : undefined}
        footer={
          <>
            <Button onClick={() => setConfirming(null)} disabled={pending}>
              Keep invitation
            </Button>
            <Button variant="danger" onClick={revoke} loading={pending}>
              {pending ? "Cancelling…" : "Cancel invitation"}
            </Button>
          </>
        }
      >
        {error ? (
          <p className="ka-inline-error" role="alert">
            {error}
          </p>
        ) : null}
      </Dialog>
    </Card>
  );
}
