/** Display helpers. Everything is shown in India time (Asia/Kolkata), as in the web app. */
const TZ = "Asia/Kolkata";

const dateFmt = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: TZ });
const shortDateFmt = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: TZ });
const timeFmt = new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: TZ });

export const formatDate = (value: string | null | undefined) => (value ? dateFmt.format(new Date(value)) : "—");
export const formatShortDate = (value: string | null | undefined) => (value ? shortDateFmt.format(new Date(value)) : "—");
export const formatDateTime = (value: string | null | undefined) =>
  value ? `${shortDateFmt.format(new Date(value))}, ${timeFmt.format(new Date(value))}` : "—";

/** Date with year and time, for documents that are kept (such as printed reports). */
export const formatFullDateTime = (value: string | null | undefined) =>
  value ? `${dateFmt.format(new Date(value))}, ${timeFmt.format(new Date(value))}` : "—";
