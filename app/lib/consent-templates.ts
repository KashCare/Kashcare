import type { ConsentType } from "./practice-types";

/**
 * The wording a client (or guardian) agrees to, versioned. Every consent
 * record stores the version id, so it's always clear what was agreed to.
 * Never edit a published version: add a new one and point CURRENT at it.
 *
 * This is sample wording for practices to review with their own legal
 * adviser. It is not legal advice.
 */
export type ConsentTemplate = { version: string; title: string; summary: string; points: string[] };

const TEMPLATES: Record<string, ConsentTemplate> = {
  "therapy-v1": {
    version: "therapy-v1",
    title: "Consent to assessment and therapy",
    summary: "I agree to take part in assessment and psychological therapy with this practice.",
    points: [
      "The clinician has explained what therapy involves, how long sessions last and the fees.",
      "What I share is confidential. It may be shared without my agreement only where the law requires it, or to prevent serious harm to me or someone else.",
      "I can ask questions, refuse any part of treatment and stop therapy at any time.",
      "I can withdraw this consent at any time by telling the practice.",
    ],
  },
  "data_processing-v1": {
    version: "data_processing-v1",
    title: "Consent to keep and use my personal data",
    summary: "I agree that this practice may collect, store and use my personal data to provide my care, run appointments and send invoices.",
    points: [
      "My data includes contact details, session notes, assessment results and payment records.",
      "It is used only for my care and for running the practice, and is not sold or used for marketing.",
      "Only the people involved in my care can read my clinical records. Every access is recorded.",
      "I can ask to see or correct my data, and I can withdraw this consent at any time. Records the law requires the practice to keep may be retained.",
    ],
  },
  "information_sharing-v1": {
    version: "information_sharing-v1",
    title: "Consent to share information with others",
    summary: "I agree that the practice may share relevant information about my care with the people or services we have agreed on (for example my doctor or a referrer).",
    points: [
      "Only information needed for that purpose will be shared.",
      "The clinician will tell me what is being shared and with whom.",
      "I can withdraw this consent at any time; it does not undo sharing that has already happened.",
    ],
  },
  "telehealth-v1": {
    version: "telehealth-v1",
    title: "Consent to sessions by video or phone",
    summary: "I agree to have some or all sessions by video or phone.",
    points: [
      "I will join from a private place where I can't be overheard.",
      "Sessions are not recorded unless we both agree in writing.",
      "If the connection fails, the clinician will call me on the number I have given.",
      "I can ask for in-person sessions instead, and withdraw this consent at any time.",
    ],
  },
};

export const CURRENT_CONSENT_VERSION: Record<ConsentType, string> = {
  therapy: "therapy-v1",
  data_processing: "data_processing-v1",
  information_sharing: "information_sharing-v1",
  telehealth: "telehealth-v1",
};

export function consentTemplate(version: string | null | undefined): ConsentTemplate | null {
  return version ? (TEMPLATES[version] ?? null) : null;
}
