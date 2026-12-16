import type { ConsentType } from "./practice-types";

/**
 * The wording a client (or guardian) agrees to, versioned. Every consent
 * record stores the version id and the language it was shown in, so it's
 * always clear what was agreed to. Never edit a published version: add a new
 * one and point CURRENT at it.
 *
 * This is sample wording for practices to review with their own legal
 * adviser (and, for Hindi, a fluent reviewer). It is not legal advice.
 */
export type ConsentLanguage = "en" | "hi";
export const CONSENT_LANGUAGE_LABELS: Record<ConsentLanguage, string> = { en: "English", hi: "हिन्दी (Hindi)" };

type Wording = { title: string; summary: string; points: string[] };
export type ConsentTemplate = Wording & { version: string; translations?: Partial<Record<ConsentLanguage, Wording>> };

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
  // DPDP Act 2023 / Rules 2025: an itemised notice given with the request for
  // consent, kept separate from any reminder or marketing consent.
  "data_processing-v2": {
    version: "data_processing-v2",
    title: "Privacy notice and consent to use my personal data",
    summary: "I agree that this practice may collect and use my personal data, as described below, to provide my care, arrange appointments and send invoices.",
    points: [
      "What is collected: contact details, date of birth, emergency contact, guardians' details, session notes, assessment results, consent records and payment records.",
      "Why: only to provide and record my care, arrange appointments, send invoices and meet the practice's legal duties. It is not sold, not used for marketing and not used to train AI models.",
      "Who can see it: only the people involved in my care read my clinical records. Reception staff see contact and appointment details only. Every access is recorded.",
      "How long: records are kept for the period stated in the practice's privacy notice after my last session, then erased, unless the law requires them to be kept longer.",
      "My rights: I can ask for a summary of my data, ask for it to be corrected or erased, nominate someone to act for me, and withdraw this consent at any time by telling the practice. Withdrawing doesn't undo care already given, and records the law requires may be kept.",
      "Complaints: I can contact the practice's grievance officer (details are in its privacy notice). If I'm not satisfied with the reply, I can complain to the Data Protection Board of India.",
    ],
    translations: {
      hi: {
        title: "गोपनीयता सूचना और मेरे व्यक्तिगत डेटा के उपयोग के लिए सहमति",
        summary:
          "मैं सहमति देता/देती हूँ कि यह प्रैक्टिस नीचे बताए अनुसार मेरा व्यक्तिगत डेटा एकत्र और उपयोग कर सकती है, ताकि मेरी देखभाल हो सके, अपॉइंटमेंट तय हों और बिल भेजे जा सकें।",
        points: [
          "क्या एकत्र किया जाता है: संपर्क विवरण, जन्म तिथि, आपातकालीन संपर्क, अभिभावकों का विवरण, सत्र नोट्स, मूल्यांकन परिणाम, सहमति रिकॉर्ड और भुगतान रिकॉर्ड।",
          "क्यों: केवल मेरी देखभाल करने और उसका रिकॉर्ड रखने, अपॉइंटमेंट तय करने, बिल भेजने और प्रैक्टिस के कानूनी दायित्व पूरे करने के लिए। इसे बेचा नहीं जाता, मार्केटिंग के लिए उपयोग नहीं किया जाता और AI मॉडल को प्रशिक्षित करने के लिए उपयोग नहीं किया जाता।",
          "कौन देख सकता है: मेरे क्लिनिकल रिकॉर्ड केवल वही लोग पढ़ते हैं जो मेरी देखभाल में शामिल हैं। रिसेप्शन स्टाफ केवल संपर्क और अपॉइंटमेंट विवरण देखता है। हर बार रिकॉर्ड खोले जाने का लेखा रखा जाता है।",
          "कितने समय तक: रिकॉर्ड मेरे अंतिम सत्र के बाद प्रैक्टिस की गोपनीयता सूचना में बताई गई अवधि तक रखे जाते हैं, फिर मिटा दिए जाते हैं, जब तक कि कानून उन्हें अधिक समय तक रखना आवश्यक न करे।",
          "मेरे अधिकार: मैं अपने डेटा का सारांश माँग सकता/सकती हूँ, उसे सुधारने या मिटाने के लिए कह सकता/सकती हूँ, अपनी ओर से कार्य करने के लिए किसी व्यक्ति को नामित कर सकता/सकती हूँ, और प्रैक्टिस को बताकर किसी भी समय यह सहमति वापस ले सकता/सकती हूँ। सहमति वापस लेने से पहले दी गई देखभाल पर असर नहीं पड़ता, और कानून द्वारा आवश्यक रिकॉर्ड रखे जा सकते हैं।",
          "शिकायत: मैं प्रैक्टिस के शिकायत अधिकारी से संपर्क कर सकता/सकती हूँ (विवरण उसकी गोपनीयता सूचना में है)। उत्तर से संतुष्ट न होने पर मैं भारतीय डेटा संरक्षण बोर्ड में शिकायत कर सकता/सकती हूँ।",
        ],
      },
    },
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
  data_processing: "data_processing-v2",
  information_sharing: "information_sharing-v1",
  telehealth: "telehealth-v1",
};

export function consentTemplate(version: string | null | undefined): ConsentTemplate | null {
  return version ? (TEMPLATES[version] ?? null) : null;
}

/** The languages a version can be shown in (English always). */
export function consentLanguages(version: string | null | undefined): ConsentLanguage[] {
  const template = consentTemplate(version);
  if (!template) return [];
  return ["en", ...(Object.keys(template.translations ?? {}) as ConsentLanguage[])];
}

/** A version's wording in one language, or null if it has none in that language. */
export function consentWording(version: string | null | undefined, language: ConsentLanguage): Wording | null {
  const template = consentTemplate(version);
  if (!template) return null;
  if (language === "en") return { title: template.title, summary: template.summary, points: template.points };
  return template.translations?.[language] ?? null;
}

export const ALL_CONSENT_VERSIONS = Object.keys(TEMPLATES);
