// Publishes one checkpoint per 15-minute interval, including empty intervals.
// The first published interval is genesis: it fixes the clock; every later seq is that interval plus 15 minutes.
import { createHash, createPrivateKey, sign } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync } from "node:fs";

const STEP_MS = 15 * 60 * 1000;
const SCHEME = "exora-cp-v1:sha256-merkle+ed25519";

const seed = process.env.CP_SIGNING_SEED;
if (!seed) { console.error("CP_SIGNING_SEED missing: refusing to publish"); process.exit(2); }
const pubJwk = JSON.parse(readFileSync("keys/signing-key.pub.jwk.json", "utf8"));
const priv = createPrivateKey({ key: { kty: "OKP", crv: "Ed25519", d: seed, x: pubJwk.x }, format: "jwk" });

const sha = (b) => createHash("sha256").update(b).digest();
const hex = (b) => b.toString("hex");
const pepper = sha(Buffer.concat([Buffer.from("pepper\x00"), Buffer.from(seed)]));
const name = (seq) => `checkpoints/${String(seq).padStart(6, "0")}.json`;

// synthetic events, deterministic per interval: the POC publishes no real data and a rerun is idempotent
function synth(seq, intervalIso) {
  let s = (seq * 2654435761 + 7) >>> 0;
  const rnd = () => (s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32;
  const n = Math.floor(rnd() * 4);
  const out = [];
  for (let i = 0; i < n; i++) out.push(JSON.stringify({
    event_id: `ev-${seq}-${i}`, tenant: `tenant-${Math.floor(rnd() * 3)}`,
    actor: `user-${Math.floor(rnd() * 50)}`, action: i % 2 ? "case.view" : "case.create",
    record: `rec-${seq}-${i}`, at: intervalIso,
  }));
  return out;
}

mkdirSync("checkpoints", { recursive: true });
const existing = readdirSync("checkpoints").filter((f) => f.endsWith(".json")).sort();
const genesisMs = existing.length === 0
  ? Date.now() - (Date.now() % STEP_MS)
  : Date.parse(JSON.parse(readFileSync("checkpoints/000000.json", "utf8")).interval_start_utc);
const target = Math.floor((Date.now() - genesisMs) / STEP_MS);
const last = existing.length === 0 ? -1 : Number(existing[existing.length - 1].slice(0, 6));
if (last >= target) { console.log(`interval ${last} already published`); process.exit(0); }

for (let seq = last + 1; seq <= target; seq++) {
  const intervalIso = new Date(genesisMs + seq * STEP_MS).toISOString().replace(".000Z", "Z");
  const prev = seq === 0
    ? "0".repeat(64)
    : (existsSync(name(seq - 1)) ? JSON.parse(readFileSync(name(seq - 1), "utf8")).commitment : null);
  if (prev === null) { console.error(`missing predecessor ${name(seq - 1)}: refusing to publish a gap`); process.exit(3); }

  const leaves = synth(seq, intervalIso).map((e) =>
    sha(Buffer.concat([Buffer.from("leaf\x00"), pepper, Buffer.from("\x00"), Buffer.from(e)])));
  let root;
  if (leaves.length === 0) root = sha(Buffer.from("empty"));
  else {
    let level = leaves;
    while (level.length > 1) {
      const next = [];
      for (let i = 0; i < level.length; i += 2) {
        const a = level[i], b = level[i + 1] ?? level[i];
        next.push(sha(Buffer.concat([Buffer.from("node\x00"), a, b])));
      }
      level = next;
    }
    root = level[0];
  }

  const commitment = hex(sha(Buffer.concat([
    Buffer.from("cp\x00"), Buffer.from(prev, "hex"), Buffer.from(intervalIso), pepper, root,
  ])));
  const canonical = `seq=${String(seq).padStart(6, "0")}\ninterval_start_utc=${intervalIso}\nprev=${prev}\ncommitment=${commitment}\nscheme=${SCHEME}\n`;
  const sig = sign(null, Buffer.from(canonical), priv).toString("base64");

  writeFileSync(name(seq), JSON.stringify({
    seq: String(seq).padStart(6, "0"), interval_start_utc: intervalIso,
    prev, commitment, scheme: SCHEME, sig,
  }));
  console.log(`${name(seq)} ${commitment}`);
}
