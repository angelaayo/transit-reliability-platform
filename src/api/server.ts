/**
 * The reliability HTTP API. buildServer() returns a configured Fastify instance
 * (so tests can drive it via .inject() without opening a socket); start.ts wires
 * it to a real pool and listens.
 *
 * Endpoints serve PRE-AGGREGATED metric views (Iteration 4), not raw rows -- the
 * database does the heavy lifting; the API validates input, shapes output, and
 * keeps coverage/limitations on the wire (see METHODOLOGY.md).
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import Fastify, { type FastifyInstance, type FastifyError } from "fastify";
import fastifyStatic from "@fastify/static";
import type { Pool } from "pg";
import { getAgencies, getRoutes } from "../catalog.js";
import {
  getRouteReliability,
  getReliabilityByTimeOfDay,
  getReliabilityByDayOfWeek,
  getStopReliability,
} from "../metrics/reliability.js";
import type { ApiList } from "./types.js";

interface BuildOptions {
  pool: Pool;
  logger?: boolean;
}

function list<T>(data: T[], extra: { limit?: number; offset?: number } = {}): ApiList<T> {
  return {
    data,
    meta: {
      count: data.length,
      ...extra,
      lowCoverageCount: data.filter((d) => (d as { lowCoverage?: boolean }).lowCoverage === true)
        .length,
    },
  };
}

export function buildServer({ pool, logger = false }: BuildOptions): FastifyInstance {
  const app = Fastify({ logger });

  // consistent error shape; never leak internals
  app.setErrorHandler((err: FastifyError, _req, reply) => {
    const statusCode = err.statusCode && err.statusCode >= 400 ? err.statusCode : 500;
    const message = statusCode >= 500 ? "Internal Server Error" : (err.message ?? "Bad Request");
    if (statusCode >= 500) app.log.error(err);
    void reply.code(statusCode).send({ error: { message, statusCode } });
  });

  app.setNotFoundHandler((_req, reply) => {
    void reply.code(404).send({ error: { message: "Not Found", statusCode: 404 } });
  });

  // 404 for an agency we hold no schedule for, so scoped endpoints are honest.
  async function assertAgency(agency: string): Promise<void> {
    const agencies = await getAgencies(pool);
    if (!agencies.some((a) => a.agency === agency)) {
      const e = new Error(`Unknown agency: ${agency}`) as Error & { statusCode: number };
      e.statusCode = 404;
      throw e;
    }
  }

  app.get("/health", async () => ({ status: "ok" }));

  app.get("/agencies", async () => list(await getAgencies(pool)));

  const agencyParams = {
    type: "object",
    required: ["agency"],
    properties: { agency: { type: "string", minLength: 1 } },
  };
  const routeParams = {
    type: "object",
    required: ["agency", "routeId"],
    properties: {
      agency: { type: "string", minLength: 1 },
      routeId: { type: "string", minLength: 1 },
    },
  };

  app.get<{ Params: { agency: string } }>(
    "/agencies/:agency/routes",
    { schema: { params: agencyParams } },
    async (req) => {
      await assertAgency(req.params.agency);
      return list(await getRoutes(pool, req.params.agency));
    },
  );

  app.get<{ Params: { agency: string }; Querystring: { includeLowCoverage?: boolean } }>(
    "/agencies/:agency/reliability/routes",
    {
      schema: {
        params: agencyParams,
        querystring: {
          type: "object",
          properties: { includeLowCoverage: { type: "boolean", default: false } },
        },
      },
    },
    async (req) => {
      await assertAgency(req.params.agency);
      const data = await getRouteReliability(pool, {
        agency: req.params.agency,
        includeLowCoverage: req.query.includeLowCoverage,
      });
      return list(data);
    },
  );

  app.get<{ Params: { agency: string; routeId: string } }>(
    "/agencies/:agency/routes/:routeId/reliability/time-of-day",
    { schema: { params: routeParams } },
    async (req) => {
      await assertAgency(req.params.agency);
      return list(
        await getReliabilityByTimeOfDay(pool, {
          agency: req.params.agency,
          routeId: req.params.routeId,
        }),
      );
    },
  );

  app.get<{ Params: { agency: string; routeId: string } }>(
    "/agencies/:agency/routes/:routeId/reliability/day-of-week",
    { schema: { params: routeParams } },
    async (req) => {
      await assertAgency(req.params.agency);
      return list(
        await getReliabilityByDayOfWeek(pool, {
          agency: req.params.agency,
          routeId: req.params.routeId,
        }),
      );
    },
  );

  // stop reliability can be large (thousands of stops) -> paginated
  app.get<{
    Params: { agency: string };
    Querystring: { route?: string; limit?: number; offset?: number };
  }>(
    "/agencies/:agency/reliability/stops",
    {
      schema: {
        params: agencyParams,
        querystring: {
          type: "object",
          properties: {
            route: { type: "string", minLength: 1 },
            limit: { type: "integer", minimum: 1, maximum: 500, default: 100 },
            offset: { type: "integer", minimum: 0, default: 0 },
          },
        },
      },
    },
    async (req) => {
      await assertAgency(req.params.agency);
      const limit = req.query.limit ?? 100;
      const offset = req.query.offset ?? 0;
      const all = await getStopReliability(pool, {
        agency: req.params.agency,
        routeId: req.query.route,
      });
      const page = all.slice(offset, offset + limit);
      return list(page, { limit, offset });
    },
  );

  // Serve the built dashboard from the same origin when it exists (production).
  // The explicit API routes above take precedence; everything else falls to the
  // static files (index.html at "/"). In dev/CI the build is absent, so this is
  // a no-op and the API runs alone.
  const distDir = join(process.cwd(), "frontend", "dist");
  if (existsSync(join(distDir, "index.html"))) {
    void app.register(fastifyStatic, { root: distDir });
  }

  return app;
}
