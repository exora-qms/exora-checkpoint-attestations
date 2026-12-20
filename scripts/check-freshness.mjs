// Fails when the published chain has stopped advancing. A truncated chain verifies internally;
// freshness is the only check that catches a head that was removed or a writer that stopped.
import { readdirSync, readFileSync } from "node:fs";
const STEP_MS = 15 * 60 * 1000;
const files = readdirSync("checkpoints").filter((f) => f.endsWith(".json")).sort();
if (files.length === 0) { console.error("FRESHNESS: no checkpoints"); process.exit(2); }
const head = JSON.parse(readFileSync(`checkpoints/${files[files.length - 1]}`, "utf8"));
const headMs = Date.parse(head.interval_start_utc);
const age = Date.now() - headMs;
const intervals = Math.floor(age / STEP_MS);
console.log(`head ${head.seq} at ${head.interval_start_utc}, ${(age / 60000).toFixed(1)} minutes old`);
if (intervals > 2) { console.error(`FRESHNESS: head is ${intervals} intervals old; the writer has stopped`); process.exit(1); }
console.log("fresh");
