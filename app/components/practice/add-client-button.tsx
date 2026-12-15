"use client";

import { createClientAction } from "@/app/clients/actions";
import type { Clinician } from "@/app/lib/practice-types";
import { ActionDialog } from "./action-dialog";
import { ClientFields } from "./client-fields";

/** "Add client": on success the action redirects to the new client's profile. */
export default function AddClientButton({
  clinicians,
  canPickClinician,
  label,
  today,
}: {
  clinicians: Clinician[];
  canPickClinician: boolean;
  label: string;
  today: string;
}) {
  return (
    <ActionDialog
      label={label}
      title={label}
      description="Only the first name is required now. You can add the rest later. Consent is recorded separately."
      action={createClientAction}
      hidden={{}}
      submitLabel="Add and open record"
      icon="plus"
      variant="primary"
      buttonSize="md"
      size="lg"
    >
      {(errors) => <ClientFields errors={errors} clinicians={clinicians} showClinician={canPickClinician} today={today} />}
    </ActionDialog>
  );
}
