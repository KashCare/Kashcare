import { describe, expect, it } from "vitest";
import { addDays, at, clockLabel, istDateOf, istIso, istMinutes, istTimeOf, isoWeekday, readDate, weekStart } from "@/app/lib/schedule";
import { availabilitySchema, bookingRequestSchema, cancelSchema, scheduleSchema, timeOffSchema } from "@/app/lib/validation/scheduling";
import { bookingText, fill } from "@/app/lib/i18n/booking";

const A = "00000000-0000-4000-8000-000000000001";
const B = "00000000-0000-4000-8000-000000000002";

describe("India-time calendar maths", () => {
  it("moves across months and finds the Monday of a week", () => {
    expect(addDays("2026-12-30", 3)).toBe("2027-01-02");
    expect(isoWeekday("2026-12-14")).toBe(1);
    expect(isoWeekday("2026-12-20")).toBe(7);
    expect(weekStart("2026-12-20")).toBe("2026-12-14");
  });

  it("reads instants in India time, whatever the server's zone", () => {
    expect(istIso("2026-12-14", "09:30")).toBe("2026-12-14T09:30:00+05:30");
    expect(istDateOf("2026-12-13T20:00:00Z")).toBe("2026-12-14"); // 1:30 am IST
    expect(istTimeOf("2026-12-14T04:00:00Z")).toBe("09:30");
    expect(istMinutes("2026-12-14T04:00:00Z")).toBe(570);
    expect(clockLabel(570)).toBe("9:30 am");
    expect(clockLabel(720)).toBe("12 pm");
  });

  it("compares instants by time, not by their text (the database and the app use different offsets)", () => {
    const fromDb = "2026-12-14T04:00:00+00:00"; // 9:30 am IST
    const fromApp = "2026-12-14T09:00:00+05:30"; // 9:00 am IST
    expect(fromDb < fromApp).toBe(true); // the trap
    expect(at(fromDb) > at(fromApp)).toBe(true);
  });

  it("falls back when a date in the URL is malformed", () => {
    expect(readDate("2026-02-30x", "2026-12-14")).toBe("2026-12-14");
    expect(readDate("2026-12-01", "2026-12-14")).toBe("2026-12-01");
  });
});

describe("booking a session (staff)", () => {
  const base = { clinicianId: A, clientIds: [B], kind: "individual", date: "2026-12-14", time: "10:00", minutes: "50", mode: "video", repeat: "none", count: "1" };

  it("accepts one client once, and forces the count to 1 when it doesn't repeat", () => {
    const result = scheduleSchema.safeParse({ ...base, count: "9" });
    expect(result.success && result.data.count).toBe(1);
  });

  it("needs two or more clients for a group and exactly one otherwise", () => {
    expect(scheduleSchema.safeParse({ ...base, kind: "group" }).success).toBe(false);
    expect(scheduleSchema.safeParse({ ...base, clientIds: [A, B] }).success).toBe(false);
    expect(scheduleSchema.safeParse({ ...base, kind: "group", clientIds: [A, B] }).success).toBe(true);
  });

  it("limits a series to 2–26 sessions and a session to 15–240 minutes", () => {
    expect(scheduleSchema.safeParse({ ...base, repeat: "weekly", count: "1" }).success).toBe(false);
    expect(scheduleSchema.safeParse({ ...base, repeat: "weekly", count: "27" }).success).toBe(false);
    expect(scheduleSchema.safeParse({ ...base, repeat: "fortnightly", count: "6" }).success).toBe(true);
    expect(scheduleSchema.safeParse({ ...base, minutes: "10" }).success).toBe(false);
    expect(scheduleSchema.safeParse({ ...base, time: "25:00" }).success).toBe(false);
  });

  it("needs a reason to cancel", () => {
    expect(cancelSchema.safeParse({ reason: " ", following: false }).success).toBe(false);
    expect(cancelSchema.safeParse({ reason: "Clinician unwell", following: true }).success).toBe(true);
  });
});

describe("working hours and time off", () => {
  it("rejects blocks that end before they start or overlap on the same day", () => {
    expect(availabilitySchema.safeParse([{ weekday: 1, start: "13:00", end: "09:00", modes: ["video"] }]).success).toBe(false);
    const overlap = availabilitySchema.safeParse([
      { weekday: 1, start: "09:00", end: "12:00", modes: ["video"] },
      { weekday: 1, start: "11:00", end: "14:00", modes: ["video"] },
    ]);
    expect(overlap.success).toBe(false);
    expect(overlap.error?.issues[0].message).toMatch(/Overlaps/);
    expect(
      availabilitySchema.safeParse([
        { weekday: 1, start: "09:00", end: "12:00", modes: ["video"] },
        { weekday: 2, start: "11:00", end: "14:00", modes: ["in_person"] },
      ]).success
    ).toBe(true);
    expect(availabilitySchema.safeParse([{ weekday: 1, start: "09:00", end: "12:00", modes: [] }]).success).toBe(false);
  });

  it("needs time off to end on or after its first day", () => {
    expect(timeOffSchema.safeParse({ from: "2026-12-20", to: "2026-12-19" }).success).toBe(false);
    expect(timeOffSchema.safeParse({ from: "2026-12-19", to: "2026-12-19" }).success).toBe(true);
  });
});

describe("public booking form", () => {
  const form = { slot: "2026-12-15T10:00:00+05:30", mode: "video", name: "Fictional Person", phone: "+91 90000 12345", email: "", forWhom: "self", agree: true };

  it("normalises the phone and treats a blank email as none", () => {
    const result = bookingRequestSchema.safeParse(form);
    expect(result.success).toBe(true);
    expect(result.data).toMatchObject({ phone: "+919000012345", email: null });
  });

  it("returns translation keys, not English, for each problem", () => {
    const result = bookingRequestSchema.safeParse({ ...form, name: "A", phone: "123", email: "nope", agree: false });
    const keys = Object.fromEntries(result.error!.issues.map((i) => [String(i.path[0]), i.message]));
    expect(keys).toEqual({ name: "name", phone: "phone", email: "email", agree: "agree" });
    const t = bookingText("en");
    for (const key of Object.values(keys)) expect(t.errors[key as keyof typeof t.errors]).toBeTruthy();
  });

  it("falls back to English and fills placeholders", () => {
    expect(bookingText("xx").langCode).toBe("en");
    expect(fill(bookingText().bookWith, { name: "Dr. Example" })).toBe("Book a session with Dr. Example");
  });
});
