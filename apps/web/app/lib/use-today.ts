'use client';

import { useSyncExternalStore } from "react";

const noSubscribe = () => () => {};

// Today's date (YYYY-MM-DD), read only in the browser. Empty string during server render/prerender.
export function useTodayIso(): string {
  return useSyncExternalStore(noSubscribe, () => new Date().toISOString().slice(0, 10), () => "");
}
