# Checkpoint record schema, v1

One JSON object per file, one file per 15-minute interval, named by `seq` with six digits.

```
{
  "seq": "000123",                       // interval index since 2026-12-20T00:00:00Z, fixed width
  "interval_start_utc": "2026-12-21T04:15:00Z",
  "prev": "<64 hex>",                    // previous commitment, or 64 zeros at seq 0
  "commitment": "<64 hex>",              // SHA-256("cp\0" || prev || interval_start_utc || pepper || merkle_root)
  "scheme": "exora-cp-v1:sha256-merkle+ed25519",
  "sig": "<base64 ed25519 over the canonical text of the five fields above>"
}
```

Canonical text signed by `sig`, exactly:

```
seq=<seq>
interval_start_utc=<interval_start_utc>
prev=<prev>
commitment=<commitment>
scheme=<scheme>
```

`merkle_root` is the root of the interval's leaf hashes, `SHA-256("leaf\0" || pepper || "\0" || event)`,
and the root of the empty set is `SHA-256("empty")`. `pepper` is a secret that is never published,
which is why a reader cannot confirm a guessed event from a published commitment.

The writer publishes an empty interval like any other. It refuses to publish an interval whose
predecessor is missing, so a gap in the chain is always a failure of the writer, never a silent skip.

## v2: `published_at` inside the signature

Scheme identifier `exora-cp-v2:sha256-merkle+ed25519`. Same six fields as v1, plus one:

```
"published_at": "2026-12-21T06:30:07Z"   // when the writer says it wrote this record, UTC, second precision
```

Canonical text signed by `sig` in v2, exactly:

```
seq=<seq>
interval_start_utc=<interval_start_utc>
prev=<prev>
commitment=<commitment>
scheme=<scheme>
published_at=<published_at>
```

The verifier branches on `scheme`. v1 records keep verifying under the v1 rules and are unchanged: 42
of them were published before v2 existed and every one of them still passes. A v1 record that carries a
`published_at` field is reported as unsigned, because v1 signs five fields and that is not one of them.
A record whose scheme is neither v1 nor v2 is an error, not a skip.

### What `published_at` does and does not prove

It proves the record was written no earlier than that instant and that nobody has changed the value
since: the signature covers it, so altering it breaks the chain. It does NOT prove the record was
published at that time, because the publisher sets the value with its own clock. A publisher that was
late can sign the time it wishes it had published. Signed is not independent, and a record signed by
its own author cannot witness its own promptness.

Independent evidence needs a clock the publisher does not control, and a record of it that the
publisher cannot rewrite. Until that exists, `published_at` is one measurement among several and must
never be presented as the publication time.

## The independent timestamp: a token per checkpoint, and the rule that makes it a control

v2 records carry a third-party timestamp. The writer hashes the record's canonical text and asks a public
RFC 3161 time-stamp authority to sign "these bytes existed at this instant"; the answer is stored as
`tokens/NNNNNN.tsr` and `verify.mjs` checks it offline against the pinned TSA certificate in
`keys/freetsa-cacert.pem` and `keys/freetsa-tsa.crt`.

**The rule that makes this a control, not evidence:** a v2 record without a valid token is NOT counted as
compliant. `verify.mjs` fails on it, in those words. A day without an observer record is a day with no
independent measurement. Withholding a token is therefore a visible failure rather than a silent option,
which is the only property that turns an optional artefact into a control.

**Validity and timeliness are two different questions and are reported separately.** A token is valid when
it covers these exact bytes and chains to the pinned certificate. It is timely when its genTime falls
between the interval start it attests and that start plus a grace period (`--grace-seconds`, 300 by
default). A late token is reported as late and counted; it becomes a failure only with
`--require-timely`. Collapsing the two would let a late record be called a valid one.

**What the token proves:** that these bytes existed no later than genTime, witnessed by a party the
publisher does not control, and that they have not changed since.

**What the token does not prove:** that they were PUBLISHED then. A token that is never pushed to a public
repository witnesses nothing about publicity; only an observer reading the public repository can measure
that. Nor does a token prove the record is about anything real.

**The pre-computation caveat, stated where it cannot be missed.** In this proof of concept the leaves are
synthetic and deterministic per interval, so a writer COULD compute tomorrow's commitments today and
timestamp them early; the token would then prove existence and nothing about elapsed time. In production
the commitment covers that interval's real audit events, which cannot be known before the interval happens,
so the attack does not carry over. The POC's tokens prove the MECHANISM; the property they establish in
production has to be established there.

**Availability trade, stated because it is real:** if the TSA cannot be reached the writer publishes
nothing for that interval and the boundary is missed. That is a visible failure instead of a
compliant-looking record, and it is the trade this rule makes.
