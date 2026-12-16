/**
 * API entry point: build the server against the shared pool and listen.
 * Run with `npm run api`. Port/host come from the environment.
 */
import { pool } from "../db/pool.js";
import { buildServer } from "./server.js";

// Hosts (e.g. Render) inject PORT and need the process bound to 0.0.0.0.
const port = Number(process.env.PORT ?? process.env.API_PORT ?? 3000);
const host = process.env.API_HOST ?? "0.0.0.0";

const app = buildServer({ pool, logger: true });

async function main(): Promise<void> {
  await app.listen({ port, host });
}

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    void (async () => {
      await app.close();
      await pool.end();
      process.exit(0);
    })();
  });
}

main().catch((err: unknown) => {
  console.error(`API failed to start: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
