import type { FieldErrors, UseFormRegister } from "react-hook-form";
import { z } from "zod";

export type AnswerItem = { id: string; text: string };
export type AnswerOption = { value: number; label: string };

/** Answers start empty; every item must be answered before saving. */
export function answersFieldSchema(count: number) {
  return z
    .array(z.string().nullable())
    .length(count)
    .superRefine((answers, ctx) => {
      answers.forEach((answer, index) => {
        if (answer === null || answer === "") ctx.addIssue({ code: "custom", path: [index], message: "Choose an answer." });
      });
    });
}

/** 1-based numbers of the items still unanswered after a failed submit. */
export function missingItems(errors: FieldErrors<{ answers: (string | null)[] }>): number[] {
  const list = Array.isArray(errors.answers) ? errors.answers : [];
  return list.map((error, index) => (error ? index + 1 : null)).filter((n): n is number => n !== null);
}

export function MissingAlertText({ missing }: { missing: number[] }) {
  return (
    <>
      Answer every item first. {missing.length === 1 ? `Item ${missing[0]} is` : `Items ${missing.join(", ")} are`} not answered yet.
    </>
  );
}

/**
 * One card per item, each a radio group named by its item number and text.
 * Works with the keyboard (arrow keys within an item, Tab to the next) and
 * stacks on narrow screens.
 */
export function AnswerItems<T extends { answers: (string | null)[] }>({
  items,
  options,
  register,
  errors,
}: {
  items: AnswerItem[];
  options: AnswerOption[];
  register: UseFormRegister<T>;
  errors: FieldErrors<T>;
}) {
  const answerErrors = (errors as FieldErrors<{ answers: (string | null)[] }>).answers;
  const reg = register as unknown as UseFormRegister<{ answers: (string | null)[] }>;
  return (
    <ol className="grid gap-3">
      {items.map((item, index) => {
        const error = Array.isArray(answerErrors) ? answerErrors[index] : undefined;
        return (
          <li key={item.id}>
            <fieldset
              className={`rounded-lg border bg-surface p-4 ${error ? "border-danger-border" : "border-border"}`}
              aria-describedby={error ? `item-${index}-error` : undefined}
            >
              <legend className="sr-only">
                Item {index + 1}: {item.text}
              </legend>
              <p className="flex gap-2 text-[15px] text-foreground" aria-hidden="true">
                <span className="tabular-nums text-muted">{index + 1}.</span>
                <span>{item.text}</span>
              </p>
              <div className="mt-3 grid gap-2 sm:grid-cols-[repeat(auto-fit,minmax(9rem,1fr))]">
                {options.map((option) => (
                  <label
                    key={option.value}
                    className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-sm border border-border px-3 py-2 text-sm text-foreground-2 has-checked:border-primary has-checked:bg-primary-soft has-checked:font-semibold has-checked:text-foreground has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-primary"
                  >
                    <input type="radio" value={String(option.value)} className="size-4 accent-primary" {...reg(`answers.${index}`)} />
                    {option.label}
                  </label>
                ))}
              </div>
              {error && (
                <p id={`item-${index}-error`} className="mt-2 text-sm text-danger">
                  {error.message}
                </p>
              )}
            </fieldset>
          </li>
        );
      })}
    </ol>
  );
}
