import { meResponseSchema, type Membership } from "@kashcare/shared";
import { useQuery } from "@tanstack/react-query";
import { useOutletContext } from "react-router";

import { useApi } from "./services";

/** Who the user is and which practices they work in. Shared by the shell and pages. */
export function useMe() {
  const api = useApi();
  return useQuery({
    queryKey: ["me"],
    queryFn: ({ signal }) => api.get("v1/me", meResponseSchema, { signal }),
  });
}

/** The practice a /p/:practiceId page is working in (provided by PracticeLayout). */
export function usePractice(): Membership {
  return useOutletContext<{ practice: Membership }>().practice;
}

export const PRACTICE_TYPE_LABELS: Record<Membership["practiceType"], string> = {
  solo: "Solo practice",
  clinic: "Clinic",
  campus: "Campus counselling",
};

/** Campus practices call their clients students, as in the web app. */
export const clientWord = (practice: Pick<Membership, "practiceType">, plural = true) =>
  practice.practiceType === "campus" ? (plural ? "Students" : "Student") : plural ? "Clients" : "Client";
