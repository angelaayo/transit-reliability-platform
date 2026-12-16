/**
 * Prune old observations per the retention policy. Run: `npm run prune`.
 * Window comes from RETENTION_DAYS (default 90).
 */
import { pool } from "../db/pool.js";
import { log } from "../log.js";
import { pruneObservations } from "./retention.js";

const retentionDays = Number(process.env.RETENTION_DAYS ?? 90);

pruneObservations(pool, retentionDays)
  .then(async (removed) => {
    log.info("retention prune complete", { retentionDays, removed });
    await pool.end();
  })
  .catch((err: unknown) => {
    log.error("retention prune failed", {
      error: err instanceof Error ? err.message : String(err),
    });
    void pool.end();
    process.exitCode = 1;
  });
