// Assessment definitions, scoring and severity bands.
// Item wording follows the published public-domain / free-to-use versions of each scale.

export type Lang = "en" | "hi";
export type ScaleId = "phq9" | "gad7" | "rses";
export type Plan = "free" | "pro";

export type Band = {
  min: number;
  max: number;
  label: string;
  tone: "minimal" | "mild" | "moderate" | "high" | "severe";
};

export type ScaleOption = { value: number; label: Record<Lang, string> };

export type Scale = {
  id: ScaleId;
  shortName: string;
  name: string;
  measures: string;
  minutes: number;
  maxScore: number;
  stem: string;
  items: string[];
  // Validated Hindi item text goes here when licensed/official translations are added.
  itemsHi?: string[];
  options: ScaleOption[];
  // 1-based item numbers that are reverse-scored.
  reverseItems?: number[];
  bands: Band[];
  interpretationNote?: string;
  licence: string;
};

const frequencyOptions: ScaleOption[] = [
  { value: 0, label: { en: "Not at all", hi: "बिल्कुल नहीं" } },
  { value: 1, label: { en: "Several days", hi: "कई दिन" } },
  { value: 2, label: { en: "More than half the days", hi: "आधे से ज़्यादा दिन" } },
  { value: 3, label: { en: "Nearly every day", hi: "लगभग हर दिन" } },
];

export const scales: Record<ScaleId, Scale> = {
  phq9: {
    id: "phq9",
    shortName: "PHQ-9",
    name: "Patient Health Questionnaire-9",
    measures: "Depression",
    minutes: 3,
    maxScore: 27,
    stem: "Over the last 2 weeks, how often have you been bothered by any of the following problems?",
    items: [
      "Little interest or pleasure in doing things",
      "Feeling down, depressed, or hopeless",
      "Trouble falling or staying asleep, or sleeping too much",
      "Feeling tired or having little energy",
      "Poor appetite or overeating",
      "Feeling bad about yourself — or that you are a failure or have let yourself or your family down",
      "Trouble concentrating on things, such as reading the newspaper or watching television",
      "Moving or speaking so slowly that other people could have noticed? Or the opposite — being so fidgety or restless that you have been moving around a lot more than usual",
      "Thoughts that you would be better off dead or of hurting yourself in some way",
    ],
    options: frequencyOptions,
    bands: [
      { min: 0, max: 4, label: "Minimal", tone: "minimal" },
      { min: 5, max: 9, label: "Mild", tone: "mild" },
      { min: 10, max: 14, label: "Moderate", tone: "moderate" },
      { min: 15, max: 19, label: "Moderately severe", tone: "high" },
      { min: 20, max: 27, label: "Severe", tone: "severe" },
    ],
    licence: "Free to use. No permission required (developed by Drs. Spitzer, Williams, Kroenke and colleagues).",
  },
  gad7: {
    id: "gad7",
    shortName: "GAD-7",
    name: "Generalized Anxiety Disorder-7",
    measures: "Anxiety",
    minutes: 2,
    maxScore: 21,
    stem: "Over the last 2 weeks, how often have you been bothered by the following problems?",
    items: [
      "Feeling nervous, anxious, or on edge",
      "Not being able to stop or control worrying",
      "Worrying too much about different things",
      "Trouble relaxing",
      "Being so restless that it is hard to sit still",
      "Becoming easily annoyed or irritable",
      "Feeling afraid, as if something awful might happen",
    ],
    options: frequencyOptions,
    bands: [
      { min: 0, max: 4, label: "Minimal", tone: "minimal" },
      { min: 5, max: 9, label: "Mild", tone: "mild" },
      { min: 10, max: 14, label: "Moderate", tone: "moderate" },
      { min: 15, max: 21, label: "Severe", tone: "severe" },
    ],
    licence: "Free to use. No permission required (developed by Drs. Spitzer, Kroenke, Williams and Löwe).",
  },
  rses: {
    id: "rses",
    shortName: "Rosenberg",
    name: "Rosenberg Self-Esteem Scale",
    measures: "Self-esteem",
    minutes: 3,
    maxScore: 30,
    // Items, order and reversed items as the University of Maryland publishes them.
    stem: "Below is a list of statements dealing with your general feelings about yourself. If you strongly agree, choose Strongly agree. If you agree with the statement, choose Agree. If you disagree, choose Disagree. If you strongly disagree, choose Strongly disagree.",
    items: [
      "I feel that I'm a person of worth, at least on an equal plane with others.",
      "I feel that I have a number of good qualities.",
      "All in all, I am inclined to feel that I am a failure.",
      "I am able to do things as well as most other people.",
      "I feel I do not have much to be proud of.",
      "I take a positive attitude toward myself.",
      "On the whole, I am satisfied with myself.",
      "I wish I could have more respect for myself.",
      "I certainly feel useless at times.",
      "At times I think I am no good at all.",
    ],
    options: [
      { value: 3, label: { en: "Strongly agree", hi: "पूरी तरह सहमत" } },
      { value: 2, label: { en: "Agree", hi: "सहमत" } },
      { value: 1, label: { en: "Disagree", hi: "असहमत" } },
      { value: 0, label: { en: "Strongly disagree", hi: "पूरी तरह असहमत" } },
    ],
    reverseItems: [3, 5, 8, 9, 10],
    // The publisher states there are no cut-off points, so there is one band covering every total.
    bands: [{ min: 0, max: 30, label: "Total only (no published cut-offs)", tone: "minimal" }],
    interpretationNote: "Higher totals mean higher self-esteem. The publisher states there are no cut-off points, so no band is given.",
    licence: "The University of Maryland publishes the scale but states no licence terms. Needs legal review.",
  },
};

export const freeScaleIds: ScaleId[] = ["phq9", "gad7", "rses"];

export type ProScale = {
  shortName: string;
  name: string;
  measures: string;
  items: number;
  audience?: string;
  licence: "free" | "permission";
  licenceNote: string;
};

// Pro library. Every entry needs its licence checked again before launch.
export const proScales: ProScale[] = [
  { shortName: "DASS-21", name: "Depression Anxiety Stress Scales", measures: "Depression, anxiety & stress", items: 21, licence: "free", licenceNote: "Public domain." },
  { shortName: "PSS-10", name: "Perceived Stress Scale", measures: "Stress", items: 10, licence: "permission", licenceNote: "Free for non-commercial use; commercial use needs a licence." },
  { shortName: "PCL-5", name: "PTSD Checklist for DSM-5", measures: "Trauma", items: 20, licence: "free", licenceNote: "Public domain (U.S. National Center for PTSD)." },
  { shortName: "K10", name: "Kessler Psychological Distress Scale", measures: "Psychological distress", items: 10, licence: "free", licenceNote: "Free to use with citation." },
  { shortName: "ISI", name: "Insomnia Severity Index", measures: "Insomnia", items: 7, licence: "permission", licenceNote: "Copyrighted; a licence is required for use in software." },
  { shortName: "AUDIT", name: "Alcohol Use Disorders Identification Test", measures: "Alcohol use", items: 10, licence: "free", licenceNote: "Free to use (World Health Organization)." },
  { shortName: "EPDS", name: "Edinburgh Postnatal Depression Scale", measures: "Perinatal depression", items: 10, licence: "free", licenceNote: "Free to reproduce with full citation." },
  { shortName: "SDQ", name: "Strengths and Difficulties Questionnaire", measures: "Child & adolescent wellbeing", items: 25, audience: "Ages 4–17", licence: "permission", licenceNote: "Copyrighted; digital administration requires a licence." },
  { shortName: "SCARED", name: "Screen for Child Anxiety Related Disorders", measures: "Child & adolescent anxiety", items: 41, audience: "Ages 8–18", licence: "free", licenceNote: "Free to use." },
];

export function scoreResponses(scale: Scale, answers: number[]): number {
  return answers.reduce((total, value, index) => {
    const reversed = scale.reverseItems?.includes(index + 1);
    return total + (reversed ? 3 - value : value);
  }, 0);
}

export function bandFor(scale: Scale, score: number): Band {
  return scale.bands.find((band) => score >= band.min && score <= band.max) ?? scale.bands[scale.bands.length - 1];
}

// PHQ-9 item 9 (thoughts of self-harm) above 0 is a risk flag for the practitioner only.
export function hasRiskFlag(scaleId: ScaleId, answers: number[]): boolean {
  return scaleId === "phq9" && (answers[8] ?? 0) > 0;
}

// For PHQ-9 / GAD-7 a lower score is better; for Rosenberg a higher score is better.
export function higherIsBetter(scaleId: ScaleId): boolean {
  return scaleId === "rses";
}

export const DISCLAIMER = "Screening scores support clinical judgement; they are not a diagnosis.";
