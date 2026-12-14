/**
 * One-off probe (NOT part of the running collector): measure how often Capital
 * Metro's VehiclePositions feed actually refreshes and how many vehicles it
 * carries. The results inform the poll interval and storage estimate so those
 * are chosen from real data instead of guessed.
 *
 * Run: npx tsx src/realtime/measure-cadence.ts
 */
import { fetchFeed, toNumber } from "./feed.js";

const VP_URL = "https://data.texas.gov/download/eiei-9rpf/application%2Foctet-stream";
const POLL_EVERY_MS = 5000;
const DURATION_MS = 90_000;

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function main(): Promise<void> {
  console.log(
    `Polling VehiclePositions every ${POLL_EVERY_MS / 1000}s for ${DURATION_MS / 1000}s\n`,
  );
  const start = Date.now();
  const distinctFeedTs = new Set<number>();
  const vehicleCounts: number[] = [];
  let polls = 0;
  let failures = 0;
  let lastFeedTs: number | null = null;

  while (Date.now() - start < DURATION_MS) {
    const tickStart = Date.now();
    try {
      const { feed, capturedAt } = await fetchFeed(VP_URL);
      polls++;
      const feedTs = toNumber(feed.header?.timestamp);
      const n = feed.entity?.length ?? 0;
      vehicleCounts.push(n);
      if (feedTs !== null) distinctFeedTs.add(feedTs);
      const isNew = feedTs !== null && feedTs !== lastFeedTs;
      // "age" = how old the feed's data is relative to when we received it.
      const ageSec = feedTs !== null ? Math.round(capturedAt.getTime() / 1000 - feedTs) : null;
      console.log(
        `#${String(polls).padStart(2)} vehicles=${n} feedTs=${feedTs ?? "?"} ` +
          `${isNew ? "NEW " : "same"} age=${ageSec ?? "?"}s`,
      );
      lastFeedTs = feedTs;
    } catch (err) {
      failures++;
      console.log(`poll failed: ${(err as Error).message}`);
    }
    await sleep(Math.max(0, POLL_EVERY_MS - (Date.now() - tickStart)));
  }

  // Estimate the real refresh interval from the gaps between distinct timestamps.
  const sorted = [...distinctFeedTs].sort((a, b) => a - b);
  const gaps: number[] = [];
  for (let i = 1; i < sorted.length; i++) gaps.push(sorted[i]! - sorted[i - 1]!);
  const avgGap = gaps.length ? gaps.reduce((a, b) => a + b, 0) / gaps.length : null;
  const minV = vehicleCounts.length ? Math.min(...vehicleCounts) : 0;
  const maxV = vehicleCounts.length ? Math.max(...vehicleCounts) : 0;
  const avgV = vehicleCounts.length
    ? Math.round(vehicleCounts.reduce((a, b) => a + b, 0) / vehicleCounts.length)
    : 0;

  console.log(`\n=== summary ===`);
  console.log(`polls: ${polls} (failures: ${failures})`);
  console.log(`distinct feed timestamps: ${distinctFeedTs.size}`);
  console.log(`gaps between refreshes (s): ${gaps.length ? gaps.join(", ") : "n/a"}`);
  console.log(`average refresh interval: ${avgGap !== null ? avgGap.toFixed(1) + "s" : "n/a"}`);
  console.log(`vehicles per snapshot: min ${minV}, avg ${avgV}, max ${maxV}`);
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
