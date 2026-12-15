"use client";

import type { ClientDetails, Clinician } from "@/app/lib/practice-types";
import { SelectField, TextField } from "./form-controls";

/** The client details inputs, shared by "Add client" and "Edit details". */
export function ClientFields({
  errors,
  client,
  clinicians,
  showClinician,
  today,
}: {
  errors: Record<string, string>;
  client?: ClientDetails;
  clinicians: Clinician[];
  showClinician: boolean;
  today: string;
}) {
  return (
    <>
      <fieldset className="ka-fieldset">
        <legend>About the client</legend>
        <div className="ka-form-grid">
          <TextField label="First name" name="firstName" defaultValue={client?.firstName} error={errors.firstName} autoComplete="off" required />
          <TextField label="Last name" name="lastName" defaultValue={client?.lastName ?? ""} error={errors.lastName} autoComplete="off" optional />
          <TextField label="Preferred name" name="preferredName" defaultValue={client?.preferredName ?? ""} error={errors.preferredName} optional />
          <TextField label="Date of birth" name="dateOfBirth" type="date" max={today} defaultValue={client?.dateOfBirth ?? ""} error={errors.dateOfBirth} optional hint="Needed to tell if the client is a minor." />
          <TextField label="Gender" name="gender" defaultValue={client?.gender ?? ""} error={errors.gender} optional />
          <TextField label="Preferred language" name="preferredLanguage" defaultValue={client?.preferredLanguage ?? ""} error={errors.preferredLanguage} optional placeholder="e.g. Hindi, Kashmiri" />
          <TextField label="Phone" name="phone" type="tel" inputMode="tel" defaultValue={client?.phone ?? ""} error={errors.phone} optional placeholder="+91 98xxx xxxxx" />
          <TextField label="Email" name="email" type="email" defaultValue={client?.email ?? ""} error={errors.email} optional />
          <TextField className="is-wide" label="How they found you" name="referralSource" defaultValue={client?.referralSource ?? ""} error={errors.referralSource} optional placeholder="e.g. GP referral, school counsellor" />
          {showClinician && (
            <SelectField className="is-wide" label="Primary clinician" name="primaryClinicianId" defaultValue={client?.primaryClinicianId ?? ""} error={errors.primaryClinicianId} optional>
              <option value="">Not assigned yet</option>
              {clinicians.map((clinician) => (
                <option key={clinician.id} value={clinician.id}>
                  {clinician.name}
                </option>
              ))}
            </SelectField>
          )}
        </div>
      </fieldset>
      <fieldset className="ka-fieldset">
        <legend>Emergency contact</legend>
        <div className="ka-form-grid">
          <TextField label="Name" name="emergencyContactName" defaultValue={client?.emergencyContactName ?? ""} error={errors.emergencyContactName} optional />
          <TextField label="Relationship" name="emergencyContactRelation" defaultValue={client?.emergencyContactRelation ?? ""} error={errors.emergencyContactRelation} optional placeholder="e.g. Sister" />
          <TextField label="Phone" name="emergencyContactPhone" type="tel" inputMode="tel" defaultValue={client?.emergencyContactPhone ?? ""} error={errors.emergencyContactPhone} optional />
        </div>
      </fieldset>
    </>
  );
}
