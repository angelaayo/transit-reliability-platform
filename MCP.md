# MCP server

An [MCP](https://modelcontextprotocol.io) server that exposes the reliability
data as tools, so an AI agent (Claude Desktop, Claude Code, any MCP client) can
answer questions like _"is route 10 reliable?"_ or _"which stops run latest?"_
in plain language.

It wraps the same readers the REST API uses, so the numbers — and their honesty
caveats (sample size, the `LOW CONFIDENCE` flag under 20 arrivals, origin-stop
exclusion, the −60s/+300s on-time window) — match everywhere. Each tool returns
a short human-readable summary **and** the full structured rows as JSON.

## Tools

| Tool | Answers |
| --- | --- |
| `list_agencies` | Which agencies have data (keys, names, timezones). |
| `list_routes` | The routes in an agency's current schedule. |
| `route_reliability` | On-time % and delay distribution — one route ("is my bus late?") or all routes worst-first. |
| `route_by_time_of_day` | How a route's reliability varies by time-of-day band. |
| `route_by_day_of_week` | How a route's reliability varies by weekday. |
| `worst_stops` | The stops with the lowest on-time performance. |

## Run it

```bash
npm run mcp   # speaks MCP over stdio; reads DATABASE_URL from .env
```

It logs only to stderr (stdout is the JSON-RPC channel) and shuts down cleanly on
SIGINT/SIGTERM. Point it at any database that has the schema and some data — the
local Docker DB, or your Neon connection string.

## Register it with a client

**Claude Code** (run from the repo root):

```bash
claude mcp add transit-reliability -e DATABASE_URL=postgres://transit:transit@localhost:5432/transit -- npx tsx src/mcp/start.ts
```

**Claude Desktop** — add to `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "transit-reliability": {
      "command": "npx",
      "args": ["tsx", "src/mcp/start.ts"],
      "cwd": "C:/Users/oyin1/Documents/Project",
      "env": { "DATABASE_URL": "postgres://transit:transit@localhost:5432/transit" }
    }
  }
}
```

Then ask the client, e.g. _"Using transit-reliability, is CapMetro route 10 on time?"_

## Future enhancement

Tools currently return structured data inside their text content. Declaring an
`outputSchema` per tool (and returning `structuredContent`) would let clients
consume the rows as typed objects directly — a clean follow-up.
