/**
 * Field-level GTFS value conversions.
 *
 * GTFS stores everything as text in CSV. These helpers turn raw strings into
 * the types our schema expects, and centralize the format traps:
 *   - times may exceed 24:00:00 (trips past midnight belong to the prior day);
 *   - dates are YYYYMMDD with no separators;
 *   - "missing" is an empty string, which must become SQL NULL, not "".
 *
 * Each helper throws on genuinely malformed input rather than silently
 * coercing it, so bad data fails loudly during ingestion instead of becoming a
 * wrong number in a reliability metric later.
 */

/** Empty/absent text → null; otherwise the trimmed string. */
export function optText(value: string | undefined): string | null {
  if (value === undefined) return null;
  const v = value.trim();
  return v === "" ? null : v;
}

/** Required text field; throws if empty/absent. */
export function reqText(value: string | undefined, field: string): string {
  const v = optText(value);
  if (v === null) throw new Error(`Missing required GTFS field: ${field}`);
  return v;
}

/** Optional integer; empty → null; throws if present but not an integer. */
export function optInt(value: string | undefined): number | null {
  const v = optText(value);
  if (v === null) return null;
  const n = Number(v);
  if (!Number.isInteger(n)) throw new Error(`Invalid GTFS integer: "${value}"`);
  return n;
}

/** Optional float; empty → null; throws if present but not a number. */
export function optFloat(value: string | undefined): number | null {
  const v = optText(value);
  if (v === null) return null;
  const n = Number(v);
  if (Number.isNaN(n)) throw new Error(`Invalid GTFS number: "${value}"`);
  return n;
}

/**
 * GTFS time ("H:MM:SS", hours may exceed 23) → seconds since service midnight.
 * Empty/absent → null. Throws on malformed input.
 * Examples: "08:30:00" → 30600; "25:10:00" → 90600 (1:10am next calendar day).
 */
export function gtfsTimeToSeconds(value: string | undefined): number | null {
  if (value === undefined) return null;
  const v = value.trim();
  if (v === "") return null;
  const m = /^(\d{1,3}):([0-5]\d):([0-5]\d)$/.exec(v);
  if (!m) throw new Error(`Invalid GTFS time: "${value}"`);
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
}

/** GTFS date ("YYYYMMDD") → ISO "YYYY-MM-DD". Throws on malformed input. */
export function gtfsDateToISO(value: string): string {
  const m = /^(\d{4})(\d{2})(\d{2})$/.exec(value.trim());
  if (!m) throw new Error(`Invalid GTFS date: "${value}"`);
  return `${m[1]}-${m[2]}-${m[3]}`;
}
