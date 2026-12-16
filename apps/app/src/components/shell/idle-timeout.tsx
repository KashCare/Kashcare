import { useCallback, useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";

/** Sign out after this long without activity, in any open tab. */
export const IDLE_LIMIT_MS = 15 * 60_000;
/** Warn this long before signing out. */
export const IDLE_WARNING_MS = 2 * 60_000;

const ACTIVITY_EVENTS = ["pointerdown", "keydown", "wheel", "touchstart"] as const;
const CHANNEL = "kashcare-activity";

const formatRemaining = (ms: number) => {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
};

/**
 * Signs the user out after a period without activity, so an unattended
 * screen doesn't stay open on client records. Activity in any open KashCare
 * tab counts. Timing uses timestamps, so a sleeping laptop or a background
 * tab can't extend the session.
 */
export function IdleTimeout({ onTimeout, limitMs = IDLE_LIMIT_MS, warningMs = IDLE_WARNING_MS }: { onTimeout: () => void; limitMs?: number; warningMs?: number }) {
  const lastActivity = useRef(0);
  const warningRef = useRef(false);
  const [remaining, setRemaining] = useState<number | null>(null);
  const channel = useRef<BroadcastChannel | null>(null);

  const markActive = useCallback((at = Date.now(), share = true) => {
    lastActivity.current = Math.max(lastActivity.current, at);
    warningRef.current = false;
    setRemaining(null);
    if (share) channel.current?.postMessage({ at });
  }, []);

  useEffect(() => {
    lastActivity.current = Date.now();
    channel.current = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(CHANNEL);
    if (channel.current) {
      channel.current.onmessage = (event: MessageEvent<{ at?: unknown }>) => {
        if (typeof event.data?.at === "number") markActive(event.data.at, false);
      };
    }
    let lastShared = 0;
    const onActivity = () => {
      // While the warning is open, only "Stay signed in" counts, so a stray touch can't hide it.
      if (warningRef.current) return;
      const now = Date.now();
      lastActivity.current = now;
      if (now - lastShared > 5_000) {
        lastShared = now;
        channel.current?.postMessage({ at: now });
      }
    };
    for (const name of ACTIVITY_EVENTS) window.addEventListener(name, onActivity, { passive: true });

    const tick = () => {
      const idle = Date.now() - lastActivity.current;
      if (idle >= limitMs) {
        onTimeout();
      } else if (idle >= limitMs - warningMs) {
        warningRef.current = true;
        setRemaining(limitMs - idle);
      }
    };
    const timer = window.setInterval(tick, 1_000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      for (const name of ACTIVITY_EVENTS) window.removeEventListener(name, onActivity);
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
      channel.current?.close();
      channel.current = null;
    };
  }, [limitMs, warningMs, onTimeout, markActive]);

  return (
    <Dialog open={remaining !== null} onOpenChange={(open) => (open ? undefined : markActive())}>
      <DialogContent
        title="Are you still there?"
        description={
          <>
            For your clients&apos; privacy, you&apos;ll be signed out in{" "}
            <strong className="tabular-nums" aria-live="off">
              {formatRemaining(remaining ?? 0)}
            </strong>{" "}
            unless you continue.
          </>
        }
      >
        <div className="mt-6 flex flex-wrap justify-end gap-3">
          <Button variant="secondary" onClick={onTimeout}>
            Sign out now
          </Button>
          <Button onClick={() => markActive()} autoFocus>
            Stay signed in
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
