/**
 * Client-facing text for the public booking pages. Every string a person
 * booking sees comes from here, so Hindi, Urdu, Kashmiri and others can be
 * added as new dictionaries without touching the components.
 */

const en = {
  langCode: "en",
  bookWith: "Book a session with {name}",
  bookAt: "Book a session at {practice}",
  chooseClinician: "Choose who you'd like to see",
  minutes: "{minutes} min",
  seeTimes: "See times",
  chooseTime: "Choose a time",
  earlier: "Earlier",
  later: "Later",
  noTimesThisWeek: "No open times this week. Try the next week.",
  noTimes: "There are no open times right now. Please contact the practice.",
  notFoundTitle: "This booking page isn't available",
  notFoundBody: "The link may be wrong, or the practice has turned online booking off.",
  modes: { in_person: "In person", video: "Video call", phone: "Phone call" },
  howToMeet: "How would you like to meet?",
  yourDetails: "Your details",
  selected: "Selected time",
  change: "Change",
  name: "Full name",
  phone: "Mobile number",
  phoneHint: "The practice will contact you on this number to confirm.",
  email: "Email",
  optional: "optional",
  forWhom: "Who is the session for?",
  forWhomOptions: { self: "Me", child: "My child (under 18)", other: "Someone else" },
  childNote: "For anyone under 18, a parent or guardian will be asked to give consent at the first session.",
  agree: "I agree that {practice} may store these contact details to arrange this appointment and contact me about it.",
  privacyNote: "Please don't share health details here. Your clinician will ask about them in person.",
  submit: "Request this time",
  submitting: "Sending…",
  requestedTitle: "Request sent",
  requestedBody: "{practice} will confirm your appointment by phone or email. The time is held for you until then.",
  reference: "Your reference",
  referenceHint: "Keep this to change or cancel your request.",
  bookAnother: "Book another time",
  cancelTitle: "Cancel a booking request",
  cancelIntro: "Enter the reference you were given and the mobile number you used.",
  referenceLabel: "Reference",
  cancelSubmit: "Cancel request",
  cancelled: "Your request has been cancelled.",
  cancelNotFound: "We couldn't find a pending request with that reference and number.",
  cancelLink: "Cancel a request",
  privacyLink: "Privacy and grievances",
  privacyAgreeLink: "How {practice} uses your data",
  errors: {
    name: "Please enter your name.",
    phone: "Please enter a valid mobile number.",
    email: "Please enter a valid email, or leave it blank.",
    agree: "Please tick the box to continue.",
    slot: "Please choose a time.",
    slot_unavailable: "Sorry, that time was just taken. Please choose another.",
    too_many_requests: "You already have pending requests with this practice. Please wait for them to be confirmed.",
    generic: "Something went wrong. Please try again.",
    form: "Please check the highlighted fields.",
  },
  poweredBy: "Booking by KashCare · Kashsam Data Solutions",
  timesIn: "Times are in India time (IST).",
};

export type BookingText = typeof en;
const dictionaries: Record<string, BookingText> = { en };

export function bookingText(lang?: string | null): BookingText {
  return (lang && dictionaries[lang]) || en;
}

/** "Hello {name}" + { name: "Asha" } → "Hello Asha". */
export function fill(template: string, values: Record<string, string | number>) {
  return template.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? ""));
}
