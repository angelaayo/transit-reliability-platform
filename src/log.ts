/**
 * Minimal structured logger.
 *
 * Emits one JSON object per line (ts, level, msg, + any extra fields). Machine-
 * parseable logs matter for a long-running service: when the collector has been
 * polling for days, you want to grep/filter events, not read prose.
 */
type Level = "info" | "warn" | "error";
type Fields = Record<string, unknown>;

function emit(level: Level, msg: string, fields?: Fields): void {
  const line = JSON.stringify({ ts: new Date().toISOString(), level, msg, ...fields });
  if (level === "error") console.error(line);
  else console.log(line);
}

export const log = {
  info: (msg: string, fields?: Fields): void => emit("info", msg, fields),
  warn: (msg: string, fields?: Fields): void => emit("warn", msg, fields),
  error: (msg: string, fields?: Fields): void => emit("error", msg, fields),
};
