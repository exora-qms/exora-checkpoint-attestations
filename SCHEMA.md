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
