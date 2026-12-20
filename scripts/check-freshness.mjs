// Reports the clock as numbers, then derives a verdict from them.
// A chain can verify perfectly and still be dead: this is the instrument that says so.
import { readdirSync, readFileSync } from "node:fs";

const STEP_MS = 15 * 60 * 1000;
const ALARM_INTERVALS = 2;      // the promise is 15 minutes; the alarm is two intervals
const HOUR_MS = 60 * 60 * 1000;

const files = readdirSync("checkpoints").filter((f) => f.endsWith(".json")).sort();
if (files.length === 0) {
  console.error("FRESHNESS no checkpoints published at all");
  process.exit(2);
}
const recs = files.map((f) => JSON.parse(readFileSync(`checkpoints/${f}`, "utf8")));
const head = recs[recs.length - 1];
const headMs = Date.parse(head.interval_start_utc);
const nowMs = Date.now();

const ageMs = nowMs - headMs;
const ageIntervals = ageMs / STEP_MS;

// every consecutive pair, measured rather than assumed
const gaps = [];
for (let i = 1; i < recs.length; i++) {
  const d = Date.parse(recs[i].interval_start_utc) - Date.parse(recs[i - 1].interval_start_utc);
  gaps.push({ from: recs[i - 1].seq, to: recs[i].seq, intervals: d / STEP_MS });
}
const wide = gaps.filter((g) => g.intervals > 1);
const wideLastHour = wide.filter((g) => nowMs - Date.parse(recs.find((r) => r.seq === g.to).interval_start_utc) <= HOUR_MS);
const intervals = gaps.map((g) => g.intervals);
const mean = intervals.length ? intervals.reduce((a, b) => a + b, 0) / intervals.length : null;

console.log(`head_seq=${head.seq}`);
console.log(`head_interval_start_utc=${head.interval_start_utc}`);
console.log(`age_minutes=${(ageMs / 60000).toFixed(1)}`);
console.log(`age_intervals=${ageIntervals.toFixed(2)}`);
console.log(`checkpoints=${recs.length}`);
console.log(`gap_intervals_min=${intervals.length ? Math.min(...intervals) : "n/a"}`);
console.log(`gap_intervals_max=${intervals.length ? Math.max(...intervals) : "n/a"}`);
console.log(`gap_intervals_mean=${mean === null ? "n/a" : mean.toFixed(2)}`);
console.log(`gaps_wider_than_one_interval=${wide.length}`);
console.log(`gaps_wider_than_one_interval_last_hour=${wideLastHour.length}`);
for (const g of wide) console.log(`  gap ${g.from}->${g.to} = ${g.intervals} intervals`);

// boundaries that have passed with no checkpoint published for them
const currentBoundary = Math.floor(nowMs / STEP_MS) * STEP_MS;
const missed = Math.max(0, Math.round((currentBoundary - headMs) / STEP_MS));
console.log(`boundaries_passed_without_a_checkpoint=${missed}`);

const stale = ageIntervals > ALARM_INTERVALS;
console.log(`verdict=${stale ? "STALE" : "OK"} (alarm at age_intervals > ${ALARM_INTERVALS})`);
if (stale) {
  console.error(`FRESHNESS the writer has missed ${Math.floor(ageIntervals) - 1} interval(s): head ${head.seq} at ${head.interval_start_utc}`);
  process.exit(1);
}
