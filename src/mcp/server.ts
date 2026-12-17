/**
 * MCP server exposing transit-reliability data as tools, so an AI agent can
 * answer questions like "is route 10 reliable?" or "which stops run latest?".
 *
 * It wraps the same catalog and metric readers the REST API uses (src/catalog.ts,
 * src/metrics/reliability.ts), so the numbers and their honesty caveats
 * (sample size, low-coverage flag, origin-stop exclusion) match everywhere.
 *
 * Transport-agnostic: buildMcpServer() returns the server; start.ts connects it
 * over stdio. Each tool returns a short human-readable summary plus the full
 * structured rows as JSON, so both people and agents get what they need.
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { Pool } from "pg";
import { getAgencies, getRoutes } from "../catalog.js";
import {
  getRouteReliability,
  getReliabilityByTimeOfDay,
  getReliabilityByDayOfWeek,
  getStopReliability,
  type ReliabilityStats,
} from "../metrics/reliability.js";

const TOD_LABEL: Record<string, string> = {
  early_am: "early AM (before 6a)",
  am_peak: "AM peak (6–9a)",
  midday: "midday (9a–3p)",
  pm_peak: "PM peak (3–7p)",
  evening: "evening (7–10p)",
  late: "late (after 10p)",
};
const DOW_LABEL = ["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** Human-friendly delay, e.g. "+101s (1m41s late)", "19s early", "on time". */
function fmtDelay(secs: number): string {
  if (secs === 0) return "on time";
  const late = secs > 0;
  const a = Math.abs(secs);
  const m = Math.floor(a / 60);
  const s = a % 60;
  const dur = m ? `${m}m${s ? ` ${s}s` : ""}` : `${s}s`;
  return `${late ? "+" : "−"}${a}s (${dur} ${late ? "late" : "early"})`;
}

/** Pluralize a count: arrivals(1) -> "1 arrival". */
function arrivals(n: number): string {
  return `${n} arrival${n === 1 ? "" : "s"}`;
}

/** One-line reliability summary with the honesty caveat built in. */
function statLine(s: ReliabilityStats, label: string): string {
  if (s.sampleSize === 0) return `${label}: no observed arrivals yet.`;
  const conf = s.lowCoverage ? ` — LOW CONFIDENCE, only ${arrivals(s.sampleSize)} so far` : "";
  return (
    `${label}: ${s.otpPct.toFixed(0)}% on-time across ${arrivals(s.sampleSize)} observed; ` +
    `median ${fmtDelay(s.p50DelaySecs)}, worst-10% ${fmtDelay(s.p90DelaySecs)}${conf}.`
  );
}

/** Pack a summary and the structured rows into an MCP tool result. */
function result(summary: string, data: unknown) {
  return {
    content: [
      { type: "text" as const, text: summary },
      { type: "text" as const, text: "```json\n" + JSON.stringify(data, null, 2) + "\n```" },
    ],
  };
}

export function buildMcpServer(pool: Pool): McpServer {
  const server = new McpServer({ name: "transit-reliability", version: "0.1.0" });

  server.registerTool(
    "list_agencies",
    {
      title: "List agencies",
      description:
        "List the transit agencies with loaded data. Returns each agency's key (use it in other tools), name, and timezone.",
    },
    async () => {
      const agencies = await getAgencies(pool);
      const summary = agencies.length
        ? `Agencies: ${agencies.map((a) => `${a.name} (${a.agency})`).join(", ")}.`
        : "No agencies loaded yet.";
      return result(summary, agencies);
    },
  );

  server.registerTool(
    "list_routes",
    {
      title: "List routes",
      description: "List the routes in an agency's current schedule (id and names).",
      inputSchema: { agency: z.string().describe("Agency key, e.g. 'capmetro'.") },
    },
    async ({ agency }) => {
      const routes = await getRoutes(pool, agency);
      const summary = routes.length
        ? `${routes.length} routes in ${agency}.`
        : `No routes for agency '${agency}'.`;
      return result(summary, routes);
    },
  );

  server.registerTool(
    "route_reliability",
    {
      title: "Route reliability",
      description:
        "On-time performance and delay distribution for routes. Give a routeId to answer " +
        "'is my bus late?' for one route; omit it to rank an agency's routes worst-first. " +
        "On-time = −60s to +300s of schedule; the origin stop is excluded. Numbers from " +
        "fewer than 20 observed arrivals are flagged low-confidence.",
      inputSchema: {
        agency: z.string().describe("Agency key, e.g. 'capmetro'."),
        routeId: z.string().optional().describe("Restrict to one route, e.g. '10'."),
        includeLowCoverage: z
          .boolean()
          .optional()
          .describe("Include routes with fewer than 20 arrivals (default true here)."),
      },
    },
    async ({ agency, routeId, includeLowCoverage }) => {
      const rows = await getRouteReliability(pool, {
        agency,
        includeLowCoverage: includeLowCoverage ?? true,
      });
      const scoped = routeId ? rows.filter((r) => r.routeId === routeId) : rows;
      if (scoped.length === 0) {
        return result(
          routeId
            ? `No reliability data for route ${routeId} in ${agency} yet.`
            : `No route reliability data for ${agency} yet.`,
          [],
        );
      }
      if (routeId) {
        const r = scoped[0]!;
        return result(statLine(r, `Route ${r.routeId}`), r);
      }
      const worst = scoped.slice(0, 10);
      const summary =
        `${scoped.length} routes in ${agency}, worst on-time first:\n` +
        worst.map((r) => `  • ${statLine(r, `Route ${r.routeId}`)}`).join("\n");
      return result(summary, scoped);
    },
  );

  server.registerTool(
    "route_by_time_of_day",
    {
      title: "Reliability by time of day",
      description:
        "How a route's on-time performance varies across time-of-day bands (AM peak, midday, PM peak, …).",
      inputSchema: {
        agency: z.string().describe("Agency key, e.g. 'capmetro'."),
        routeId: z.string().describe("Route id, e.g. '10'."),
      },
    },
    async ({ agency, routeId }) => {
      const rows = await getReliabilityByTimeOfDay(pool, { agency, routeId });
      if (rows.length === 0)
        return result(`No time-of-day data for route ${routeId} in ${agency} yet.`, []);
      const summary =
        `Route ${routeId} by time of day:\n` +
        rows.map((r) => `  • ${statLine(r, TOD_LABEL[r.todBand] ?? r.todBand)}`).join("\n");
      return result(summary, rows);
    },
  );

  server.registerTool(
    "route_by_day_of_week",
    {
      title: "Reliability by day of week",
      description: "How a route's on-time performance varies by day of the week.",
      inputSchema: {
        agency: z.string().describe("Agency key, e.g. 'capmetro'."),
        routeId: z.string().describe("Route id, e.g. '10'."),
      },
    },
    async ({ agency, routeId }) => {
      const rows = await getReliabilityByDayOfWeek(pool, { agency, routeId });
      if (rows.length === 0)
        return result(`No day-of-week data for route ${routeId} in ${agency} yet.`, []);
      const summary =
        `Route ${routeId} by day of week:\n` +
        rows.map((r) => `  • ${statLine(r, DOW_LABEL[r.dow] ?? `day ${r.dow}`)}`).join("\n");
      return result(summary, rows);
    },
  );

  server.registerTool(
    "worst_stops",
    {
      title: "Worst stops",
      description:
        "Stops with the lowest on-time performance (worst first), optionally scoped to one route.",
      inputSchema: {
        agency: z.string().describe("Agency key, e.g. 'capmetro'."),
        routeId: z.string().optional().describe("Restrict to one route."),
        limit: z.number().int().min(1).max(100).optional().describe("Max rows (default 10)."),
      },
    },
    async ({ agency, routeId, limit }) => {
      const rows = await getStopReliability(pool, { agency, routeId });
      const page = rows.slice(0, limit ?? 10);
      if (page.length === 0) return result(`No stop reliability data for ${agency} yet.`, []);
      const summary =
        `${page.length} worst stops in ${agency}${routeId ? ` on route ${routeId}` : ""}:\n` +
        page.map((r) => `  • ${statLine(r, `Stop ${r.stopId} (route ${r.routeId})`)}`).join("\n");
      return result(summary, page);
    },
  );

  return server;
}
