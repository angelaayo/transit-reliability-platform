/**
 * Run the transit-reliability MCP server over stdio. Run: `npm run mcp`.
 *
 * stdio carries the JSON-RPC protocol on stdout, so NOTHING may be written to
 * stdout here — all diagnostics go to stderr (console.error).
 */
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { pool } from "../db/pool.js";
import { buildMcpServer } from "./server.js";

async function main(): Promise<void> {
  const server = buildMcpServer(pool);
  const transport = new StdioServerTransport();

  const shutdown = (signal: string): void => {
    console.error(`[mcp] ${signal} received, shutting down`);
    void (async () => {
      await server.close().catch(() => {});
      await pool.end().catch(() => {});
      process.exit(0);
    })();
  };
  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));

  await server.connect(transport);
  console.error("[mcp] transit-reliability server ready on stdio");
}

main().catch((err: unknown) => {
  console.error(`[mcp] failed to start: ${err instanceof Error ? err.message : String(err)}`);
  void pool.end();
  process.exitCode = 1;
});
