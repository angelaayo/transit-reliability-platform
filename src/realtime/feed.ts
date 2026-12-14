/**
 * Fetch and decode a GTFS-Realtime feed.
 *
 * Unlike the static feed (CSV in a zip), the realtime feed is a binary
 * Protocol Buffers message. We fetch the raw bytes over HTTP and decode them
 * with the official GTFS-Realtime schema (gtfs-realtime-bindings) into
 * structured objects.
 */
import { createRequire } from "node:module";

// gtfs-realtime-bindings is a CommonJS (protobufjs) module. Loading it via
// createRequire is the reliable way to get it at runtime from an ES module,
// while `as typeof import(...)` preserves its TypeScript types.
const nodeRequire = createRequire(import.meta.url);
const { transit_realtime } = nodeRequire(
  "gtfs-realtime-bindings",
) as typeof import("gtfs-realtime-bindings");

export type FeedMessage = import("gtfs-realtime-bindings").transit_realtime.FeedMessage;

/** Decode raw protobuf bytes into a FeedMessage. */
export function decodeFeed(bytes: Uint8Array): FeedMessage {
  return transit_realtime.FeedMessage.decode(bytes);
}

export interface FetchResult {
  feed: FeedMessage;
  /** OUR clock when the response arrived — distinct from the feed's own timestamp. */
  capturedAt: Date;
}

/**
 * Fetch a feed with a hard timeout. Throws on timeout or any non-2xx response,
 * so the caller's loop can decide how to recover.
 */
export async function fetchFeed(url: string, timeoutMs = 15000): Promise<FetchResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`);
    const bytes = new Uint8Array(await res.arrayBuffer());
    return { feed: decodeFeed(bytes), capturedAt: new Date() };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Protobuf 64-bit integers (like timestamps) arrive as either a plain number or
 * a Long object. Normalize both to a JS number (or null when absent).
 */
export function toNumber(value: number | { toNumber(): number } | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  return typeof value === "number" ? value : value.toNumber();
}
