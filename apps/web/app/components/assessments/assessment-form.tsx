'use client';

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { scales, type Lang, type ScaleId } from "../../lib/assessments";
import { sampleClients } from "../../lib/demo-data";
import { demoActions } from "../../lib/demo-store";

const copy = {
  en: {
    minutes: (n: number) => `About ${n} minutes`,
    questions: (n: number) => `${n} questions`,
    intro: "Answer each question honestly; there are no right or wrong answers. Your answers go only to your practitioner.",
    consent: "I agree to share my answers with my practitioner for my care.",
    start: "Start",
    question: (i: number, n: number) => `Question ${i} of ${n}`,
    back: "Back",
    next: "Next",
    reviewTitle: "All questions answered",
    reviewText: "You can go back to change an answer, or submit now.",
    submit: "Submit answers",
    thanksTitle: "Thank you",
    thanksText: "Your answers have been sent to your practitioner. They will go through them with you at your next session.",
    support: "If you are feeling very low or unsafe, please reach out now. In India you can call Tele-MANAS on 14416 (free, 24×7), or go to your nearest emergency department.",
    language: "Language",
    translationPending: "Hindi wording for this question is being finalised; showing English.",
  },
  hi: {
    minutes: (n: number) => `लगभग ${n} मिनट`,
    questions: (n: number) => `${n} प्रश्न`,
    intro: "हर प्रश्न का ईमानदारी से उत्तर दें; कोई उत्तर सही या गलत नहीं है। आपके उत्तर केवल आपके प्रैक्टिशनर को भेजे जाएँगे।",
    consent: "मैं अपनी देखभाल के लिए अपने उत्तर अपने प्रैक्टिशनर के साथ साझा करने के लिए सहमत हूँ।",
    start: "शुरू करें",
    question: (i: number, n: number) => `प्रश्न ${i} / ${n}`,
    back: "पीछे",
    next: "आगे",
    reviewTitle: "सभी प्रश्नों के उत्तर दे दिए गए हैं",
    reviewText: "आप पीछे जाकर कोई उत्तर बदल सकते हैं, या अभी जमा कर सकते हैं।",
    submit: "उत्तर जमा करें",
    thanksTitle: "धन्यवाद",
    thanksText: "आपके उत्तर आपके प्रैक्टिशनर को भेज दिए गए हैं। अगले सेशन में वे आपके साथ इन पर बात करेंगे।",
    support: "अगर आप बहुत उदास या असुरक्षित महसूस कर रहे हैं, तो अभी मदद लें। भारत में Tele-MANAS को 14416 पर कॉल करें (निःशुल्क, 24×7), या नज़दीकी आपातकालीन विभाग में जाएँ।",
    language: "भाषा",
    translationPending: "इस प्रश्न का हिंदी पाठ तैयार किया जा रहा है; अभी अंग्रेज़ी में दिखाया गया है।",
  },
} as const;

type Step = { kind: "intro" } | { kind: "question"; index: number } | { kind: "review" } | { kind: "done" };

export default function AssessmentForm({ scaleId, mode }: { scaleId: ScaleId; mode: "client" | "live" }) {
  const scale = scales[scaleId];
  const router = useRouter();
  const [lang, setLang] = useState<Lang>("en");
  const [consent, setConsent] = useState(false);
  const [clientId, setClientId] = useState(sampleClients[0].id);
  const [step, setStep] = useState<Step>({ kind: "intro" });
  const [answers, setAnswers] = useState<(number | null)[]>(() => scale.items.map(() => null));
  const headingRef = useRef<HTMLHeadingElement>(null);
  const t = copy[lang];
  const total = scale.items.length;

  // Move focus to the new screen's heading so screen-reader users hear the next question.
  useEffect(() => {
    headingRef.current?.focus();
  }, [step]);

  const choose = (index: number, value: number) => {
    setAnswers((current) => current.map((answer, i) => (i === index ? value : answer)));
    setStep(index + 1 < total ? { kind: "question", index: index + 1 } : { kind: "review" });
  };

  const submit = () => {
    const finalAnswers = answers.map((answer) => answer ?? 0);
    const linkedClient = mode === "client"
      ? new URLSearchParams(window.location.search).get("client") ?? "c3"
      : clientId;
    demoActions.addSubmission({
      clientId: linkedClient,
      scaleId,
      answers: finalAnswers,
      completedOn: new Date().toISOString(),
      source: mode === "live" ? "live" : "link",
    });
    if (mode === "live") {
      router.push("/assessments/results");
      return;
    }
    setStep({ kind: "done" });
  };

  const progress = step.kind === "question" ? step.index / total : step.kind === "intro" ? 0 : 1;

  return (
    <div className={`kc-app ka-form${mode === "live" ? " ka-form--live" : ""}`} lang={lang === "hi" ? "hi" : "en"}>
      <header className="ka-form__top">
        <span className="ease-home__brand"><span>Kash</span><strong>Care</strong></span>
        <div className="ka-form__lang" role="group" aria-label={t.language}>
          <button type="button" aria-pressed={lang === "en"} onClick={() => setLang("en")}>English</button>
          <button type="button" aria-pressed={lang === "hi"} onClick={() => setLang("hi")}>हिंदी</button>
        </div>
      </header>
      <div className="ka-form__progress" aria-hidden="true"><span style={{ width: `${progress * 100}%` }} /></div>

      <section className="ka-form__card" aria-live="polite">
        {step.kind === "intro" && (
          <>
            {mode === "live" && <p className="ka-form__live-tag">Completing live in session</p>}
            <h1 ref={headingRef} tabIndex={-1}>{scale.name} <small>({scale.shortName})</small></h1>
            <p className="ka-form__meta">{t.minutes(scale.minutes)} · {t.questions(total)}</p>
            <p>{t.intro}</p>
            {mode === "live" && (
              <label className="ka-field">
                <span>Client</span>
                <select value={clientId} onChange={(event) => setClientId(event.target.value)}>
                  {sampleClients.map((client) => <option key={client.id} value={client.id}>{client.name}</option>)}
                </select>
              </label>
            )}
            <label className="ka-check">
              <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} />
              <span>{t.consent}</span>
            </label>
            <button type="button" className="ka-button ka-button--primary ka-button--wide" disabled={!consent} onClick={() => setStep({ kind: "question", index: 0 })}>
              {t.start}
            </button>
          </>
        )}

        {step.kind === "question" && (
          <>
            <p className="ka-form__count">{t.question(step.index + 1, total)}</p>
            <p className="ka-form__stem">{scale.stem}</p>
            <h1 ref={headingRef} tabIndex={-1} className="ka-form__item">
              {lang === "hi" && scale.itemsHi ? scale.itemsHi[step.index] : scale.items[step.index]}
            </h1>
            {lang === "hi" && !scale.itemsHi && <p className="ka-form__pending">{t.translationPending}</p>}
            <div className="ka-form__options" role="radiogroup" aria-label={t.question(step.index + 1, total)}>
              {scale.options.map((option) => {
                const selected = answers[step.index] === option.value;
                return (
                  <button
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    className={selected ? "is-selected" : undefined}
                    key={option.value}
                    onClick={() => choose(step.index, option.value)}
                  >
                    {option.label[lang]}
                  </button>
                );
              })}
            </div>
            <div className="ka-form__nav">
              <button
                type="button"
                className="ka-button"
                onClick={() => setStep(step.index === 0 ? { kind: "intro" } : { kind: "question", index: step.index - 1 })}
              >
                ← {t.back}
              </button>
              {answers[step.index] !== null && (
                <button
                  type="button"
                  className="ka-button"
                  onClick={() => setStep(step.index + 1 < total ? { kind: "question", index: step.index + 1 } : { kind: "review" })}
                >
                  {t.next} →
                </button>
              )}
            </div>
          </>
        )}

        {step.kind === "review" && (
          <>
            <h1 ref={headingRef} tabIndex={-1}>{t.reviewTitle}</h1>
            <p>{t.reviewText}</p>
            <div className="ka-form__nav">
              <button type="button" className="ka-button" onClick={() => setStep({ kind: "question", index: total - 1 })}>← {t.back}</button>
              <button type="button" className="ka-button ka-button--primary" onClick={submit}>{t.submit}</button>
            </div>
          </>
        )}

        {step.kind === "done" && (
          <>
            <h1 ref={headingRef} tabIndex={-1}>{t.thanksTitle}</h1>
            <p>{t.thanksText}</p>
            <p className="ka-form__support">{t.support}</p>
          </>
        )}
      </section>

      {mode === "live" && step.kind !== "done" && (
        <p className="ka-form__exit"><Link href="/assessments">Cancel and return to Assessments</Link></p>
      )}
    </div>
  );
}
