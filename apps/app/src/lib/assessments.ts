import {
  assessmentDetailSchema,
  assessmentLibraryResponseSchema,
  clientAssessmentsResponseSchema,
  clientDetailResponseSchema,
  type AssessmentDetail,
  type AssessmentResult,
  type AssessmentSummary,
} from "@kashcare/shared";
import { useQueries, useQuery } from "@tanstack/react-query";

import { useApi } from "./services";

/** Shown wherever a score is. KashCare records scores; it doesn't interpret them. */
export const SCORE_DISCLAIMER = "Scores support clinical judgement. They are not a diagnosis.";

export const queryKeys = {
  library: (practiceId: string) => ["assessments", practiceId] as const,
  assessment: (practiceId: string, id: string) => ["assessment", practiceId, id] as const,
  client: (practiceId: string, clientId: string) => ["client", practiceId, clientId] as const,
  results: (practiceId: string, clientId: string) => ["assessment-results", practiceId, clientId] as const,
};

export function useLibrary(practiceId: string) {
  const api = useApi();
  return useQuery({
    queryKey: queryKeys.library(practiceId),
    queryFn: ({ signal }) => api.get(`v1/practices/${practiceId}/assessments`, assessmentLibraryResponseSchema, { signal }),
  });
}

export function useAssessment(practiceId: string, id: string | null) {
  const api = useApi();
  return useQuery({
    queryKey: queryKeys.assessment(practiceId, id ?? "none"),
    queryFn: ({ signal }) => api.get(`v1/practices/${practiceId}/assessments/${id}`, assessmentDetailSchema, { signal }),
    enabled: id !== null,
    staleTime: 5 * 60_000,
  });
}

/** Scale definitions for a set of ids, keyed by id (for showing answers and flagged items). */
export function useAssessmentsById(practiceId: string, ids: string[]) {
  const api = useApi();
  const queries = useQueries({
    queries: ids.map((id) => ({
      queryKey: queryKeys.assessment(practiceId, id),
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        api.get(`v1/practices/${practiceId}/assessments/${id}`, assessmentDetailSchema, { signal }),
      staleTime: 5 * 60_000,
    })),
  });
  const byId = new Map<string, AssessmentDetail>();
  queries.forEach((query, index) => {
    if (query.data) byId.set(ids[index], query.data);
  });
  return byId;
}

export function useClient(practiceId: string, clientId: string) {
  const api = useApi();
  return useQuery({
    queryKey: queryKeys.client(practiceId, clientId),
    queryFn: ({ signal }) => api.get(`v1/practices/${practiceId}/clients/${clientId}`, clientDetailResponseSchema, { signal }),
  });
}

export function useClientResults(practiceId: string, clientId: string, enabled: boolean) {
  const api = useApi();
  return useQuery({
    queryKey: queryKeys.results(practiceId, clientId),
    queryFn: ({ signal }) =>
      api.get(`v1/practices/${practiceId}/clients/${clientId}/assessment-results`, clientAssessmentsResponseSchema, { signal }),
    enabled,
  });
}

/** "0 to 30, total only" or "0 to 27, published severity bands". */
export function scoringSummary(scale: Pick<AssessmentSummary, "minScore" | "maxScore" | "hasBands">) {
  return `${scale.minScore} to ${scale.maxScore}, ${scale.hasBands ? "with published severity bands" : "total only"}`;
}

export function optionLabel(scale: Pick<AssessmentDetail, "options">, value: number) {
  return scale.options.find((option) => option.value === value)?.label ?? String(value);
}

/** The neutral notice for an item the scale flags: what was answered, nothing more. */
export function flagNotice(scale: AssessmentDetail | undefined, result: Pick<AssessmentResult, "answers" | "flaggedItems">) {
  return result.flaggedItems.map((item) => {
    const answer = result.answers[item - 1];
    const label = scale ? optionLabel(scale, answer) : String(answer);
    const text = scale?.items[item - 1]?.text;
    return { item, text, label };
  });
}

/** Results grouped by scale, each group oldest first (for charts). */
export function groupByScale(results: AssessmentResult[]) {
  const groups = new Map<string, { code: string; shortName: string; name: string; maxScore: number; minScore: number; results: AssessmentResult[] }>();
  for (const result of results) {
    const key = result.code;
    const group = groups.get(key) ?? { code: result.code, shortName: result.shortName, name: result.name, maxScore: result.maxScore, minScore: result.minScore, results: [] };
    group.results.push(result);
    groups.set(key, group);
  }
  for (const group of groups.values()) {
    group.results.sort((a, b) => a.administeredAt.localeCompare(b.administeredAt));
  }
  return [...groups.values()].sort((a, b) => a.shortName.localeCompare(b.shortName));
}
