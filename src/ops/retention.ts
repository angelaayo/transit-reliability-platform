/**
 * Data-retention policy (mechanism).
 *
 * Raw vehicle observations accumulate quickly (~250 rows every ~15s ≈ >1M/day).
 * The policy: KEEP raw observations for a configurable window and prune older
 * ones. Pruning raw data means fine-grained metrics can no longer be recomputed
 * for pruned periods -- so the intended follow-up (noted in PROGRESS/README) is
 * to persist a daily reliability SUMMARY before pruning, preserving long-term
 * trends without keeping every row forever. Until that exists, keep the window
 * generous (or unset = keep everything).
 */
import type { Pool, PoolClient } from "pg";

/** Delete observations captured more than `retentionDays` ago. Returns rows removed. */
export async function pruneObservations(
  db: Pool | PoolClient,
  retentionDays: number,
): Promise<number> {
  if (!Number.isFinite(retentionDays) || retentionDays <= 0) {
    throw new Error(`retentionDays must be a positive number, got ${retentionDays}`);
  }
  const res = await db.query(
    `delete from vehicle_observation
     where captured_at < now() - make_interval(days => $1)`,
    [retentionDays],
  );
  return res.rowCount ?? 0;
}
