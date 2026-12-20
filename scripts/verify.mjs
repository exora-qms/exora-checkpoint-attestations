// Verifies the published chain: sequence continuity, prev linkage, and every signature.
import { createHash, createPublicKey, verify } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";

const SCHEME = "exora-cp-v1:sha256-merkle+ed25519";
const pub = createPublicKey({ key: JSON.parse(readFileSync("keys/signing-key.pub.jwk.json", "utf8")), format: "jwk" });
const files = readdirSync("checkpoints").filter((f) => f.endsWith(".json")).sort();
if (files.length === 0) { console.error("no checkpoints"); process.exit(2); }

let expectedSeq = null, prev = null, errors = 0;
for (const f of files) {
  const r = JSON.parse(readFileSync(`checkpoints/${f}`, "utf8"));
  const seq = Number(r.seq);
  if (f !== `${String(seq).padStart(6, "0")}.json`) { console.error(`${f}: filename does not match seq`); errors++; }
  if (expectedSeq !== null && seq !== expectedSeq) { console.error(`${f}: sequence gap, expected ${expectedSeq}`); errors++; }
  if (prev !== null && r.prev !== prev) { console.error(`${f}: prev does not match previous commitment`); errors++; }
  if (seq === 0 && r.prev !== "0".repeat(64)) { console.error(`${f}: genesis prev is not zeros`); errors++; }
  if (r.scheme !== SCHEME) { console.error(`${f}: unknown scheme`); errors++; }
  const canonical = `seq=${r.seq}\ninterval_start_utc=${r.interval_start_utc}\nprev=${r.prev}\ncommitment=${r.commitment}\nscheme=${r.scheme}\n`;
  if (!verify(null, Buffer.from(canonical), pub, Buffer.from(r.sig, "base64"))) { console.error(`${f}: signature invalid`); errors++; }
  prev = r.commitment; expectedSeq = seq + 1;
}
console.log(`checked ${files.length} checkpoints, ${errors} errors, head ${files[files.length - 1]}`);
process.exit(errors === 0 ? 0 : 1);
