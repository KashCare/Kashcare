/**
 * Structured logs. Only operational facts go here: codes, statuses, timings,
 * route patterns and request ids. Never request bodies, query strings, error
 * messages or details from the database (they can contain client names,
 * phone numbers or clinical text), and never tokens.
 */
type Fields = Record<string, string | number | boolean | null | undefined>;

let silent = false;
export function silenceLogs(value: boolean) {
  silent = value;
}

function write(level: "info" | "warn" | "error", msg: string, fields: Fields) {
  if (silent) return;
  const line = JSON.stringify({ level, msg, time: new Date().toISOString(), ...fields });
  if (level === "error") console.error(line);
  else console.log(line);
}

export const log = {
  info: (msg: string, fields: Fields = {}) => write("info", msg, fields),
  warn: (msg: string, fields: Fields = {}) => write("warn", msg, fields),
  error: (msg: string, fields: Fields = {}) => write("error", msg, fields),
};
