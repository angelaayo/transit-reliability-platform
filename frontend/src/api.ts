/**
 * API client + response types. The types mirror the backend's src/api/types.ts
 * (RouteReliability etc.). They are kept in sync by hand for now; a shared types
 * package would remove the duplication — a deliberate later refinement, noted so
 * it is not mistaken for an oversight.
 */

export interface RouteReliability {
  agency: string;
  routeId: string;
  sampleSize: number;
  onTimeN: number;
  earlyN: number;
  lateN: number;
  otpPct: number;
  p50DelaySecs: number;
  p90DelaySecs: number;
  lowCoverage: boolean;
}

export type TodBand = "night" | "am_peak" | "midday" | "pm_peak" | "evening";

export interface RouteTodReliability {
  routeId: string;
  todBand: TodBand;
  sampleSize: number;
  onTimeN: number;
  otpPct: number;
  p50DelaySecs: number;
  p90DelaySecs: number;
  lowCoverage: boolean;
}

export interface RouteDowReliability {
  routeId: string;
  dow: number;
  sampleSize: number;
  onTimeN: number;
  otpPct: number;
  p50DelaySecs: number;
  p90DelaySecs: number;
  lowCoverage: boolean;
}

export interface StopReliability {
  routeId: string;
  stopId: string;
  sampleSize: number;
  onTimeN: number;
  otpPct: number;
  p50DelaySecs: number;
  p90DelaySecs: number;
  lowCoverage: boolean;
}

export interface Agency {
  agency: string;
  name: string;
  timezone: string;
}

export interface ApiList<T> {
  data: T[];
  meta: { count: number; limit?: number; offset?: number; lowCoverageCount?: number };
}

const BASE = (import.meta.env.VITE_API_BASE as string | undefined) ?? "/api";

async function getList<T>(path: string): Promise<ApiList<T>> {
  const res = await fetch(`${BASE}${path}`);
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const body = (await res.json()) as { error?: { message?: string } };
      if (body.error?.message) message = body.error.message;
    } catch {
      /* non-JSON error body */
    }
    throw new Error(message);
  }
  return (await res.json()) as ApiList<T>;
}

export const api = {
  agencies: () => getList<Agency>("/agencies"),
  routeReliability: (agency: string, includeLowCoverage: boolean) =>
    getList<RouteReliability>(
      `/agencies/${encodeURIComponent(agency)}/reliability/routes?includeLowCoverage=${includeLowCoverage}`,
    ),
  timeOfDay: (agency: string, routeId: string) =>
    getList<RouteTodReliability>(
      `/agencies/${encodeURIComponent(agency)}/routes/${encodeURIComponent(routeId)}/reliability/time-of-day`,
    ),
  dayOfWeek: (agency: string, routeId: string) =>
    getList<RouteDowReliability>(
      `/agencies/${encodeURIComponent(agency)}/routes/${encodeURIComponent(routeId)}/reliability/day-of-week`,
    ),
  stops: (agency: string, routeId: string) =>
    getList<StopReliability>(
      `/agencies/${encodeURIComponent(agency)}/reliability/stops?route=${encodeURIComponent(routeId)}&limit=500`,
    ),
};
