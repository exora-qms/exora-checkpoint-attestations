// Reports the clock as numbers, then derives a verdict from them.
// A chain can verify perfectly and still be dead: this is the instrument that says so.
// Exit codes: 0 healthy, 1 MISSED (one boundary passed unsatisfied), 2 STALE (two or more), 3 nothing published.
import { readdirSync, readFileSync } from "node:fs";

const STEP_MS = 15 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

const files = readdirSync("checkpoints").filter((f) => f.endsWith(".json")).sort();
if (files.length === 0) {
  console.error("FRESHNESS no checkpoints published at all");
  process.exit(3);
}
const recs = files.map((f) => JSON.parse(readFileSync(`checkpoints/${f}`, "utf8")));
const head = recs[recs.length - 1];
const nowMs = Date.now();

// Boundaries are the schedule, not the record: snap both ends to the grid so a record that is
// itself late cannot be counted as a satisfied boundary.
const grid = (ms) => Math.floor(ms / STEP_MS) * STEP_MS;
const headBoundaryMs = grid(Date.parse(head.interval_start_utc));
const currentBoundaryMs = grid(nowMs);

const ageMs = nowMs - headBoundaryMs;
const ageIntervals = ageMs / STEP_MS;
const missed = Math.round((currentBoundaryMs - headBoundaryMs) / STEP_MS);

const gaps = [];
for (let i = 1; i < recs.length; i++) {
  const d = grid(Date.parse(recs[i].interval_start_utc)) - grid(Date.parse(recs[i - 1].interval_start_utc));
  gaps.push({ from: recs[i - 1].seq, to: recs[i].seq, intervals: d / STEP_MS });
}
const wide = gaps.filter((g) => g.intervals > 1);
const wideLastHour = wide.filter((g) => nowMs - grid(Date.parse(recs.find((r) => r.seq === g.to).interval_start_utc)) <= HOUR_MS);
const intervals = gaps.map((g) => g.intervals);
const mean = intervals.length ? intervals.reduce((a, b) => a + b, 0) / intervals.length : null;

console.log(`head_seq=${head.seq}`);
console.log(`head_interval_start_utc=${head.interval_start_utc}`);
console.log(`head_boundary_utc=${new Date(headBoundaryMs).toISOString().replace(".000Z", "Z")}`);
console.log(`current_boundary_utc=${new Date(currentBoundaryMs).toISOString().replace(".000Z", "Z")}`);
console.log(`age_minutes=${(ageMs / 60000).toFixed(1)}`);
console.log(`age_intervals=${ageIntervals.toFixed(2)}`);
console.log(`checkpoints=${recs.length}`);
console.log(`gap_intervals_min=${intervals.length ? Math.min(...intervals) : "n/a"}`);
console.log(`gap_intervals_max=${intervals.length ? Math.max(...intervals) : "n/a"}`);
console.log(`gap_intervals_mean=${mean === null ? "n/a" : mean.toFixed(2)}`);
console.log(`gaps_wider_than_one_interval=${wide.length}`);
console.log(`gaps_wider_than_one_interval_last_hour=${wideLastHour.length}`);
for (const g of wide) console.log(`  gap ${g.from}->${g.to} = ${g.intervals} intervals`);
console.log(`boundaries_passed_without_a_checkpoint=${missed}`);

if (missed >= 2) {
  console.log(`verdict=STALE (${missed} boundaries unsatisfied: the writer has stopped)`);
  console.error(`FRESHNESS STALE: head ${head.seq} satisfies the ${new Date(headBoundaryMs).toISOString()} boundary and ${missed} boundaries since have none`);
  process.exit(2);
}
if (missed === 1) {
  console.log(`verdict=MISSED (1 boundary unsatisfied: the writer missed a slot)`);
  console.error(`FRESHNESS MISSED: head ${head.seq} satisfies the ${new Date(headBoundaryMs).toISOString()} boundary; the ${new Date(currentBoundaryMs).toISOString()} boundary has no checkpoint`);
  process.exit(1);
}
console.log(`verdict=OK (no boundary unsatisfied)`);
