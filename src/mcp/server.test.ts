/**
 * MCP server tests. Links a client and the server over an in-memory transport
 * (no process, no socket) and checks the tool surface and that calls return
 * cleanly. Data-independent, so it passes on a fresh CI database too.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { Pool } from "pg";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { buildMcpServer } from "./server.js";

const databaseUrl = process.env.DATABASE_URL ?? "postgres://transit:transit@localhost:5432/transit";

const TOOLS = [
  "list_agencies",
  "list_routes",
  "route_by_day_of_week",
  "route_by_time_of_day",
  "route_reliability",
  "worst_stops",
].sort();

test("mcp server: tool surface and clean responses over in-memory transport", async (t) => {
  const pool = new Pool({ connectionString: databaseUrl, connectionTimeoutMillis: 2000 });
  const server = buildMcpServer(pool);
  const client = new Client({ name: "test", version: "0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  t.after(async () => {
    await client.close();
    await server.close();
    await pool.end();
  });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

  // The advertised tools are exactly the ones we registered.
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map((x) => x.name).sort(), TOOLS);
  // Every tool declares a description, so an agent knows when to use it.
  for (const x of tools) assert.ok(x.description && x.description.length > 0, `${x.name} desc`);

  // A no-arg tool returns text content without erroring.
  const agencies = await client.callTool({ name: "list_agencies", arguments: {} });
  assert.equal(agencies.isError ?? false, false);
  assert.ok(Array.isArray(agencies.content));
  assert.equal(agencies.content[0]?.type, "text");

  // An unknown agency is answered cleanly (empty data), not a crash.
  const unknown = await client.callTool({
    name: "route_reliability",
    arguments: { agency: "no_such_agency" },
  });
  assert.equal(unknown.isError ?? false, false);

  // A bad argument type is rejected by the input schema.
  const bad = await client.callTool({
    name: "list_routes",
    arguments: { agency: 123 as unknown as string },
  });
  assert.equal(bad.isError, true);
});
