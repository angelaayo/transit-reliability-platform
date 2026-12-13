/**
 * Reads a GTFS zip from disk.
 *
 * - Decompresses only the entries we actually load, so large unused files
 *   (e.g. the 3.3M-row shapes.txt) never enter memory.
 * - Computes a SHA-256 of the whole zip so re-importing identical bytes can be
 *   detected and skipped (idempotent ingestion).
 * - Streams each entry's rows through csv-parse, which handles quoted fields
 *   and strips the UTF-8 BOM (present on some CapMetro files).
 */
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { Readable } from "node:stream";
import { unzipSync } from "fflate";
import { parse } from "csv-parse";

/** GTFS files we load in Iteration 1 (shapes/fares/transfers are deferred). */
const WANTED = new Set([
  "feed_info.txt",
  "agency.txt",
  "routes.txt",
  "stops.txt",
  "trips.txt",
  "stop_times.txt",
  "calendar_dates.txt",
]);

function baseName(name: string): string {
  return name.split("/").pop() ?? name;
}

export class GtfsArchive {
  private constructor(
    readonly contentHash: string,
    private readonly entries: Map<string, Uint8Array>,
  ) {}

  static async open(zipPath: string): Promise<GtfsArchive> {
    const buf = await readFile(zipPath);
    const contentHash = createHash("sha256").update(buf).digest("hex");

    const raw = unzipSync(buf, { filter: (f) => WANTED.has(baseName(f.name)) });
    const entries = new Map<string, Uint8Array>();
    for (const [name, data] of Object.entries(raw)) {
      entries.set(baseName(name), data);
    }
    return new GtfsArchive(contentHash, entries);
  }

  has(entry: string): boolean {
    return this.entries.has(entry);
  }

  /** Stream an entry's rows as objects keyed by CSV header. */
  async *records(entry: string): AsyncGenerator<Record<string, string>> {
    const data = this.entries.get(entry);
    if (!data) throw new Error(`GTFS entry not found in archive: ${entry}`);

    const parser = Readable.from([Buffer.from(data)]).pipe(
      parse({ columns: true, bom: true, skip_empty_lines: true, relax_column_count: true }),
    );
    for await (const record of parser) {
      yield record as Record<string, string>;
    }
  }
}
