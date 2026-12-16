import type { ConsentLanguage } from "./consent-templates";

/**
 * A practice's privacy notice for clients (DPDP Act 2023 and Rules 2025):
 * who is responsible, what is collected and why, how long it is kept, the
 * client's rights and how to complain. Filled with the practice's own
 * details. Sample wording for practices to review with their legal adviser.
 */

export type PrivacyContact = {
  name: string;
  legalName: string | null;
  city: string | null;
  officer: string | null;
  email: string | null;
  phone: string | null;
  retentionYears: number;
};

export type NoticeSection = { heading: string; body: string[] };
export type PrivacyNotice = { title: string; intro: string; sections: NoticeSection[]; contactHeading: string; noContact: string; labels: { officer: string; email: string; phone: string } };

export const NOTICE_VERSION = "privacy-notice-v1";

const en = (p: PrivacyContact): PrivacyNotice => ({
  title: `How ${p.name} uses your personal data`,
  intro: `${p.legalName && p.legalName !== p.name ? `${p.name} (${p.legalName})` : p.name}${p.city ? `, ${p.city},` : ""} decides why and how your personal data is used: under the Digital Personal Data Protection Act 2023 it is the "Data Fiduciary". It uses KashCare, software by Kashsam Data Solutions, which handles your data only on the practice's instructions.`,
  sections: [
    {
      heading: "What we collect",
      body: [
        "Your name, contact details, date of birth, emergency contact and, for children, parents' or guardians' details.",
        "Records of your care: appointments, session notes, treatment plans, assessment results and the consents you have given.",
        "Invoices and payments.",
      ],
    },
    {
      heading: "Why we use it",
      body: [
        "Only to provide and record your care, arrange appointments, send invoices and meet our legal duties.",
        "We don't sell your data, use it for marketing or use it to train AI models. Appointment reminders never include clinical details.",
      ],
    },
    {
      heading: "Who can see it",
      body: [
        "Only the clinicians involved in your care can read your clinical records. Reception staff see contact and appointment details only.",
        "Every time a record is opened or changed, it is recorded. We share information with others only with your consent, or where the law requires it.",
      ],
    },
    {
      heading: "How long we keep it",
      body: [
        `${p.retentionYears} ${p.retentionYears === 1 ? "year" : "years"} after your last session or contact, then it is erased, unless the law requires us to keep it longer.`,
        "If you ask us to erase your data, we remove your contact details straight away and erase the rest when that period ends.",
      ],
    },
    {
      heading: "Your rights",
      body: [
        "You can ask for a summary of the personal data we hold about you, ask us to correct or complete it, or ask us to erase it.",
        "You can withdraw your consent at any time. This doesn't undo care already given.",
        "You can nominate someone to exercise these rights for you if you die or become unable to.",
        "Children's data is handled with the consent of a parent or guardian.",
      ],
    },
    {
      heading: "Questions and complaints",
      body: [
        "Contact our grievance officer below. We aim to reply within 30 days.",
        "If you're not satisfied with our reply, you can complain to the Data Protection Board of India.",
      ],
    },
  ],
  contactHeading: "Grievance officer",
  noContact: `Contact ${p.name} directly, in person or by phone.`,
  labels: { officer: "Name", email: "Email", phone: "Phone" },
});

const hi = (p: PrivacyContact): PrivacyNotice => ({
  title: `${p.name} आपके व्यक्तिगत डेटा का उपयोग कैसे करता है`,
  intro: `${p.legalName && p.legalName !== p.name ? `${p.name} (${p.legalName})` : p.name}${p.city ? `, ${p.city},` : ""} तय करता है कि आपके व्यक्तिगत डेटा का उपयोग क्यों और कैसे होगा: डिजिटल व्यक्तिगत डेटा संरक्षण अधिनियम 2023 के तहत यह "डेटा फ़िड्यूशियरी" है। यह KashCare (Kashsam Data Solutions का सॉफ़्टवेयर) का उपयोग करता है, जो आपके डेटा को केवल प्रैक्टिस के निर्देशों पर संभालता है।`,
  sections: [
    {
      heading: "हम क्या एकत्र करते हैं",
      body: [
        "आपका नाम, संपर्क विवरण, जन्म तिथि, आपातकालीन संपर्क और बच्चों के लिए माता-पिता या अभिभावक का विवरण।",
        "आपकी देखभाल के रिकॉर्ड: अपॉइंटमेंट, सत्र नोट्स, उपचार योजनाएँ, मूल्यांकन परिणाम और आपके द्वारा दी गई सहमतियाँ।",
        "बिल और भुगतान।",
      ],
    },
    {
      heading: "हम इसका उपयोग क्यों करते हैं",
      body: [
        "केवल आपकी देखभाल करने और उसका रिकॉर्ड रखने, अपॉइंटमेंट तय करने, बिल भेजने और अपने कानूनी दायित्व पूरे करने के लिए।",
        "हम आपका डेटा बेचते नहीं हैं, मार्केटिंग के लिए उपयोग नहीं करते और AI मॉडल को प्रशिक्षित करने के लिए उपयोग नहीं करते। अपॉइंटमेंट रिमाइंडर में कभी कोई क्लिनिकल जानकारी नहीं होती।",
      ],
    },
    {
      heading: "इसे कौन देख सकता है",
      body: [
        "आपके क्लिनिकल रिकॉर्ड केवल वही क्लिनिशियन पढ़ सकते हैं जो आपकी देखभाल में शामिल हैं। रिसेप्शन स्टाफ केवल संपर्क और अपॉइंटमेंट विवरण देखता है।",
        "हर बार कोई रिकॉर्ड खोला या बदला जाता है, उसका लेखा रखा जाता है। हम आपकी सहमति से, या जहाँ कानून आवश्यक करे, केवल तभी जानकारी साझा करते हैं।",
      ],
    },
    {
      heading: "हम इसे कितने समय तक रखते हैं",
      body: [
        `आपके अंतिम सत्र या संपर्क के बाद ${p.retentionYears} वर्ष तक, फिर इसे मिटा दिया जाता है, जब तक कि कानून इसे अधिक समय तक रखना आवश्यक न करे।`,
        "यदि आप अपना डेटा मिटाने के लिए कहते हैं, तो हम आपके संपर्क विवरण तुरंत हटा देते हैं और बाकी डेटा वह अवधि पूरी होने पर मिटा देते हैं।",
      ],
    },
    {
      heading: "आपके अधिकार",
      body: [
        "आप हमारे पास मौजूद अपने व्यक्तिगत डेटा का सारांश माँग सकते हैं, उसे सुधारने या पूरा करने के लिए कह सकते हैं, या उसे मिटाने के लिए कह सकते हैं।",
        "आप किसी भी समय अपनी सहमति वापस ले सकते हैं। इससे पहले दी गई देखभाल पर असर नहीं पड़ता।",
        "आप किसी व्यक्ति को नामित कर सकते हैं जो आपकी मृत्यु या असमर्थता की स्थिति में आपकी ओर से इन अधिकारों का उपयोग करे।",
        "बच्चों का डेटा माता-पिता या अभिभावक की सहमति से संभाला जाता है।",
      ],
    },
    {
      heading: "प्रश्न और शिकायतें",
      body: [
        "नीचे दिए गए हमारे शिकायत अधिकारी से संपर्क करें। हम 30 दिनों के भीतर उत्तर देने का प्रयास करते हैं।",
        "यदि आप हमारे उत्तर से संतुष्ट नहीं हैं, तो आप भारतीय डेटा संरक्षण बोर्ड में शिकायत कर सकते हैं।",
      ],
    },
  ],
  contactHeading: "शिकायत अधिकारी",
  noContact: `${p.name} से सीधे, व्यक्तिगत रूप से या फ़ोन पर संपर्क करें।`,
  labels: { officer: "नाम", email: "ईमेल", phone: "फ़ोन" },
});

export function privacyNotice(contact: PrivacyContact, language: ConsentLanguage): PrivacyNotice {
  return language === "hi" ? hi(contact) : en(contact);
}
