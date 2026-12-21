// Proves the two properties schema v2 exists for, against the real verifier.
//
// 1. A v2 record's published_at is bound: changing it breaks the signature.
// 2. A v1 record's published_at is not bound: changing it does not, which is why v1 cannot carry a time.
//
// Runs the shipped scripts/verify.mjs in throwaway directories with a throwaway key, then runs it once
// against the real repository so backward compatibility is measured rather than assumed.
import { generateKeyPairSync, createHash, sign } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const VERIFIER = resolve(import.meta.dirname, "verify.mjs");
const ROOT = resolve(import.meta.dirname, "..");
const V1 = "exora-cp-v1:sha256-merkle+ed25519";
const V2 = "exora-cp-v2:sha256-merkle+ed25519";
const ZERO = "0".repeat(64);

const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const jwk = publicKey.export({ format: "jwk" });

const sha = (s) => createHash("sha256").update(s).digest("hex");
const canonical = (r) =>
  `seq=${r.seq}\ninterval_start_utc=${r.interval_start_utc}\nprev=${r.prev}\ncommitment=${r.commitment}\nscheme=${r.scheme}\n` +
  (r.scheme === V2 ? `published_at=${r.published_at}\n` : "");

// Builds a linked chain: each record's prev is the previous record's commitment, which is the only
// thing verify.mjs will accept. A fixture that does not link would fail on prev and prove nothing
// about the scheme, which is exactly how the first version of this selftest lied.
const chain = (seqs, scheme, extraFor = () => ({})) => {
  const out = [];
  let prev = ZERO;
  for (const seq of seqs) {
    const r = {
      seq: String(seq).padStart(6, "0"),
      interval_start_utc: `2026-12-21T0${seq}:00:00Z`,
      prev,
      commitment: sha(`c${seq}`),
      scheme,
      ...(scheme === V2 ? { published_at: "2026-12-21T05:00:07Z" } : {}),
      ...extraFor(seq)
    };
    r.sig = sign(null, Buffer.from(canonical(r)), privateKey).toString("base64");
    out.push(r);
    prev = r.commitment;
  }
  return out;
};
const record = (seq, scheme, extra = {}) => chain([seq], scheme, () => extra)[0];

// Both streams, always: the verifier states its warnings on stderr, and a harness that captures only
// stdout would report a passing case while the warning it is asserting on was never seen.
const run = (dir) => {
  const r = spawnSync("node", [VERIFIER], { cwd: dir, encoding: "utf8" });
  return { code: r.status ?? 1, out: `${r.stdout ?? ""}${r.stderr ?? ""}` };
};

const repo = (records) => {
  const dir = mkdtempSync(join(tmpdir(), "cp-selftest-"));
  mkdirSync(join(dir, "checkpoints"));
  mkdirSync(join(dir, "keys"));
  writeFileSync(join(dir, "keys", "signing-key.pub.jwk.json"), JSON.stringify(jwk));
  for (const cert of ["freetsa-cacert.pem", "freetsa-tsa.crt"]) {
    writeFileSync(join(dir, "keys", cert), readFileSync(join(ROOT, "keys", cert)));
  }
  records.forEach((r) => writeFileSync(join(dir, "checkpoints", `${r.seq}.json`), JSON.stringify(r)));
  return dir;
};

const results = [];
const check = (name, ok, detail = "") => results.push({ name, ok, detail });

{
  const dir = repo(chain([0, 1], V2));
  const r = run(dir);
  // No token can be minted offline for a throwaway key, and that is the point: a v2 chain without
  // tokens must FAIL. The positive case is the committed fixture, below.
  check(
    "a v2 chain with no tokens fails closed, naming the missing token",
    r.code === 1 && /not counted as compliant/.test(r.out) && /0 v1 \/ 2 v2/.test(r.out),
    r.out.trim()
  );
  rmSync(dir, { recursive: true, force: true });
}

{
  const [a, b] = chain([0, 1], V2);
  b.published_at = "2026-12-21T04:00:00Z"; // the publisher's claim, edited after signing
  const dir = repo([a, b]);
  const r = run(dir);
  check("v2 published_at is bound by the signature", r.code === 1 && /signature invalid/.test(r.out), r.out.trim());
  rmSync(dir, { recursive: true, force: true });
}

{
  const a = record(0, V2);
  delete a.published_at;
  const dir = repo([a]);
  const r = run(dir);
  check("v2 without published_at is an error, not a skip", r.code === 1 && /without a well-formed published_at/.test(r.out), r.out.trim());
  rmSync(dir, { recursive: true, force: true });
}

{
  const [a, b] = chain([0, 1], V1, (seq) => ({
    published_at: seq === 0 ? "2026-12-21T05:00:07Z" : "2026-12-21T04:00:00Z" // the second is a lie
  }));
  const dir = repo([a, b]);
  const r = run(dir);
  check("v1 published_at is NOT bound (which is why v1 cannot carry a time)", r.code === 0 && /NOT sign/.test(r.out), r.out.trim());
  rmSync(dir, { recursive: true, force: true });
}

{
  const dir = repo([record(0, "exora-cp-v9:something-else")]);
  const r = run(dir);
  check("unknown scheme is an error, never a skip", r.code === 1 && /unknown scheme/.test(r.out), r.out.trim());
  rmSync(dir, { recursive: true, force: true });
}

{
  const root = resolve(import.meta.dirname, "..");
  const files = readdirSync(join(root, "checkpoints")).filter((f) => f.endsWith(".json")).sort();
  const r = run(root);
  check(
    `the ${files.length} published v1 records still verify (backward compatibility)`,
    r.code === 0 && r.out.includes(`checked ${files.length} checkpoints, 0 errors`) && r.out.includes(`head ${files[files.length - 1]}`),
    r.out.trim()
  );
}

// The token cases. They use the committed fixture - a real TSA token, the record it covers, and the
// throwaway public key that signed that record - so the positive case is proved offline rather than by
// hoping the network is up in CI.
{
  const fixture = resolve(import.meta.dirname, "fixtures", "tsa-token");
  const recordJson = readFileSync(join(fixture, "record.json"), "utf8");
  const tokenBytes = readFileSync(join(fixture, "record.tsr"));
  const fixtureJwk = readFileSync(join(fixture, "signing-key.pub.jwk.json"), "utf8");
  const withFixture = (mutate = (r) => r, withToken = true) => {
    const dir = mkdtempSync(join(tmpdir(), "cp-selftest-"));
    mkdirSync(join(dir, "checkpoints"));
    mkdirSync(join(dir, "keys"));
    mkdirSync(join(dir, "tokens"));
    writeFileSync(join(dir, "keys", "signing-key.pub.jwk.json"), fixtureJwk);
    for (const cert of ["freetsa-cacert.pem", "freetsa-tsa.crt"]) {
      writeFileSync(join(dir, "keys", cert), readFileSync(join(ROOT, "keys", cert)));
    }
    const rec = JSON.parse(recordJson);
    mutate(rec);
    writeFileSync(join(dir, "checkpoints", "000000.json"), JSON.stringify(rec));
    if (withToken) writeFileSync(join(dir, "tokens", "000000.tsr"), tokenBytes);
    return dir;
  };

  {
    const dir = withFixture();
    const r = run(dir);
    check("a v2 record with its real TSA token verifies offline", r.code === 0 && /1 verified, 0 missing/.test(r.out), r.out.trim());
    rmSync(dir, { recursive: true, force: true });
  }
  {
    const dir = withFixture(undefined, false);
    const r = run(dir);
    check(
      "a v2 record with NO token is an error, not a warning (fail closed)",
      r.code === 1 && /not counted as compliant/.test(r.out),
      r.out.trim()
    );
    rmSync(dir, { recursive: true, force: true });
  }
  {
    const dir = withFixture((rec) => {
      rec.commitment = rec.commitment.replace(/^./, (c) => (c === "a" ? "b" : "a"));
    });
    const r = run(dir);
    check(
      "a token does not cover a record that changed after it was issued",
      r.code === 1 && /token does not cover this record/.test(r.out),
      r.out.trim()
    );
    rmSync(dir, { recursive: true, force: true });
  }
}

const failed = results.filter((r) => !r.ok);
for (const r of results) {
  const last = r.detail.split("\n").filter(Boolean).slice(-1)[0] ?? "";
  console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.name}${last ? `   [${last}]` : ""}`);
}
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length === 0 ? 0 : 1);
