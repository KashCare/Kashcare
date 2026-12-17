import { Phone } from "lucide-react";

/**
 * Help to show every client who completes a link, whatever they answered.
 * Checked on the official sites on 17 December 2026:
 *   Tele MANAS (telemanas.mohfw.gov.in): 14416 and 1-800 891 4416, "toll-free,
 *   24x7", "available in 20 Indian languages".
 *   112 (112.gov.in): "Emergency Response Support system in India".
 * Recheck before launch and at least yearly.
 */
export function Helplines({ className = "" }: { className?: string }) {
  return (
    <section aria-labelledby="help-now" className={`rounded-md border border-primary-border bg-primary-softer p-4 ${className}`}>
      <h2 id="help-now" className="flex items-center gap-2 text-[15px] font-semibold text-foreground">
        <Phone aria-hidden="true" className="size-4 text-primary" /> If you need to talk to someone now
      </h2>
      <ul className="mt-2 grid gap-1.5 text-[15px] text-foreground-2">
        <li>
          <span className="font-semibold text-foreground">Tele MANAS</span> (Government of India):{" "}
          <a href="tel:14416" className="font-semibold text-primary underline underline-offset-4">
            14416
          </a>{" "}
          or{" "}
          <a href="tel:18008914416" className="font-semibold text-primary underline underline-offset-4">
            1-800 891 4416
          </a>
          . Free, 24 hours a day, in 20 Indian languages.
        </li>
        <li>
          In an emergency, call{" "}
          <a href="tel:112" className="font-semibold text-primary underline underline-offset-4">
            112
          </a>{" "}
          or go to the nearest hospital.
        </li>
      </ul>
    </section>
  );
}
