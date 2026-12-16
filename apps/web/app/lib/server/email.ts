import "server-only";
import { logEvent } from "@/app/lib/log";

/**
 * Email adapter. Phase 1 ships only the mock: nothing is sent, and the UI
 * shows the invitation link for the sender to share. A real provider (for
 * example Resend) plugs in here once the adapter layer is stable.
 */
export type EmailMessage = { template: "team_invitation"; to: string; link: string; practiceName: string };
export type EmailResult = { delivered: boolean };

export async function sendEmail(message: EmailMessage): Promise<EmailResult> {
  // Never log the address or the link (it contains a one-time token).
  logEvent("email.mock_skipped", { action: message.template });
  return { delivered: false };
}
