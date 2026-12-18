/**
 * Sending WhatsApp and email messages, and the job that sends appointment
 * reminders.
 *
 * Only a mock sender exists: it keeps the last messages in memory (so tests
 * and a developer can see what would have gone out) and sends nothing.
 * Swapping in a real provider means adding a MessageSender; the database
 * side stays as it is.
 *
 * Logs never carry an address, a message's text or a provider's error text:
 * only counts, ids and outcomes.
 */
import { randomBytes } from "node:crypto";

import type { MessageChannel } from "@kashcare/shared";

import { log } from "../common/log.js";
import type { Database } from "../db/database.js";

export type OutgoingMessage = { channel: MessageChannel; to: string; body: string };

export interface MessageSender {
  readonly name: "mock";
  /** Resolves to the provider's reference for the message; rejects when it couldn't be sent. */
  send(message: OutgoingMessage): Promise<string>;
}

/** Records messages in memory and sends nothing. */
export class MockSender implements MessageSender {
  readonly name = "mock" as const;
  private readonly kept: (OutgoingMessage & { ref: string; at: Date })[] = [];
  /** For tests: make the next sends fail. */
  failNext = 0;

  async send(message: OutgoingMessage): Promise<string> {
    if (this.failNext > 0) {
      this.failNext -= 1;
      throw new Error("The mock sender was told to fail.");
    }
    const ref = `msg_${randomBytes(8).toString("hex")}`;
    this.kept.push({ ...message, ref, at: new Date() });
    if (this.kept.length > 100) this.kept.shift();
    return ref;
  }

  /** What would have been sent, oldest first. */
  outbox(): readonly (OutgoingMessage & { ref: string; at: Date })[] {
    return this.kept;
  }
}

type DueReminder = { id: string; channel: MessageChannel; to_address: string; body: string };

/**
 * Queues the reminders now due and sends them. Each run takes a batch the
 * database hands out once (several API processes can run it side by side),
 * sends each, and records the outcome. A failed send is retried on later
 * runs, three tries in all.
 */
export class ReminderJob {
  private timer: NodeJS.Timeout | null = null;
  private running: Promise<void> | null = null;

  constructor(
    private readonly database: Database,
    private readonly sender: MessageSender
  ) {}

  /** One pass. Resolves to how many reminders were sent and how many failed. */
  async runOnce(limit = 50): Promise<{ sent: number; failed: number }> {
    const due = await this.database.asMessenger(async (sql) =>
      (await sql.query<DueReminder>("select * from kashcare_messaging.claim_due_reminders($1)", [limit])).rows
    );
    let sent = 0;
    let failed = 0;
    for (const reminder of due) {
      let ref: string | null = null;
      let error: string | null = null;
      try {
        ref = await this.sender.send({ channel: reminder.channel, to: reminder.to_address, body: reminder.body });
        sent += 1;
      } catch {
        // The provider's own error text can quote the address, so only a fixed text is kept.
        error = "The message couldn't be sent.";
        failed += 1;
      }
      await this.database.asMessenger((sql) =>
        sql.query("select kashcare_messaging.record_result($1, $2, $3)", [reminder.id, ref, error])
      );
    }
    if (due.length > 0) log.info("reminders.run", { sent, failed });
    return { sent, failed };
  }

  /** Runs every `seconds` until stopped. A run never overlaps the one before. */
  start(seconds: number) {
    if (seconds <= 0 || this.timer) return;
    const tick = () => {
      if (this.running) return;
      this.running = this.runOnce()
        .then(() => undefined)
        .catch((error: { code?: string }) => log.warn("reminders.run_failed", { code: error.code ?? "unknown" }))
        .finally(() => (this.running = null));
    };
    this.timer = setInterval(tick, seconds * 1000);
    this.timer.unref();
    tick();
  }

  async stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    await this.running;
  }
}

export type Messaging = { mode: "mock" | "off"; sender: MessageSender | null; reminders: ReminderJob | null };

export function createMessaging(mode: "mock" | "off", database: Database): Messaging {
  if (mode === "off") return { mode, sender: null, reminders: null };
  const sender = new MockSender();
  return { mode, sender, reminders: new ReminderJob(database, sender) };
}
