/** A timestamp as ISO 8601 (UTC). */
export const iso = (value: Date | string) => new Date(value).toISOString();

/**
 * A Postgres `date` as YYYY-MM-DD. pg returns dates as local-midnight Date
 * objects and jsonb returns them as strings; both stay calendar dates.
 */
export const isoDate = (value: Date | string | null): string | null => {
  if (value === null) return null;
  if (typeof value === "string") return value.slice(0, 10);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
};
