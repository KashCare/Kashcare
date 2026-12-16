import type { PrivacySettings } from "./practice-types";
import type { PrivacyContact } from "./privacy-notice";

/** The fields of a practice's privacy settings that its public notice shows. */
export function contactFromSettings(s: PrivacySettings): PrivacyContact {
  return { name: s.practiceName, legalName: s.legalName, city: s.city, officer: s.officer, email: s.email, phone: s.phone, retentionYears: s.retentionYears };
}
