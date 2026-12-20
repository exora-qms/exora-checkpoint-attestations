# exora-checkpoint-attestations

A public, fixed-interval record of cryptographic commitments. It is a clock, not a report.

Every 15 minutes one checkpoint is published, including intervals in which nothing happened. Each
checkpoint commits to the previous one, so the published chain is itself a chain, and each is signed
so a reader can tell who published it.

## What this repository contains, and nothing else

`checkpoints/NNNNNN.json`, one file per 15-minute interval, with exactly six fields:

| field | what it is |
|---|---|
| `seq` | the interval index, fixed width |
| `interval_start_utc` | the scheduled interval boundary |
| `prev` | the previous checkpoint's commitment, or 64 zeros for the first |
| `commitment` | a SHA-256 commitment over the interval's contents and the previous commitment |
| `scheme` | the constant scheme identifier |
| `sig` | an Ed25519 signature over the five fields above |

## What it never contains

No tenant or company identifiers. No record counts, volumes, durations or sizes. No business
records, documents or their contents. No user, actor or action identifiers. No credentials. No
personal information. No timestamps finer than the 15-minute interval. If a field is not in the table
above, it is not published.

## What a reader can and cannot conclude

A reader can verify that the chain is continuous, that no interval is missing, that no published
checkpoint was altered after publication, and that each checkpoint was signed by the holder of the
verification key in `keys/signing-key.pub.jwk.json`.

A reader cannot learn how much happened in any interval. An empty interval and a busy one have the
same shape, the same length and the same fields; only the commitment differs, and the commitment is
keyed with a secret that is not published. That is deliberate.

A missing interval is the only signal this repository carries about the publisher: the clock keeps
its promise every interval, and an interval that does not appear means the publisher stopped.

## Tamper evidence, not immutability

Branch protection blocks force pushes and deletions and requires linear history. It does not make the
history immutable: the repository owner can change settings or delete the repository. What protection
buys is that a rewrite is visible to anyone who has mirrored the chain, and this repository is
intended to be mirrored. No claim stronger than that is made here.

## Status: proof of concept, synthetic data only

This chain is a proof of concept. Every commitment in it was computed over synthetic events generated
by the writer, not over real project data. It is not evidence about any real system, and it must not
be read as one. Publishing real checkpoints requires explicit sponsor approval and is a separate,
recorded decision.

## Verify it yourself

```
node scripts/verify.mjs
node scripts/check-freshness.mjs
```

`verify` exits 0 when the chain is continuous and every signature is valid, and non-zero otherwise.

`check-freshness` reports the measured clock and then derives a verdict from it: the gap between
consecutive checkpoints, the gaps wider than one interval and how many of those fell in the last
hour, the age of the newest checkpoint in minutes and in intervals, and the number of scheduled
boundaries that have passed with no checkpoint. The verdict is one of `OK`, `MISSED` (one boundary
unsatisfied, exit 1) or `STALE` (two or more, exit 2). The counts are computed against the 15-minute
grid rather than against the records, so a checkpoint that was itself published late cannot be
counted as a satisfied boundary.
