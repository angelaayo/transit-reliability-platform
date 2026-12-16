/**
 * Shared API response types. The frontend imports these so the client and the
 * server agree on shapes. Responses are wrapped in a small envelope that always
 * carries `coverage` guidance, keeping the honesty rules (METHODOLOGY.md) on the
 * wire rather than buried in the database.
 */
export type { Agency, Route } from "../catalog.js";
export type {
  RouteReliability,
  RouteTodReliability,
  RouteDowReliability,
  StopReliability,
  TodBand,
} from "../metrics/reliability.js";

/** Standard success envelope. */
export interface ApiList<T> {
  data: T[];
  meta: {
    count: number;
    /** Present on paginated endpoints. */
    limit?: number;
    offset?: number;
    /**
     * Honesty note surfaced to the client: how many returned rows are
     * low-coverage (sample_size < 20) and should be shown as indicative.
     */
    lowCoverageCount?: number;
  };
}

/** Standard error shape. Internal details are never leaked to the client. */
export interface ApiError {
  error: {
    message: string;
    statusCode: number;
  };
}
