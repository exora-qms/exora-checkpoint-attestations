A real FreeTSA token, its record and the throwaway key that signed it, captured on 21 December 2026 so the
token checks can be proved offline instead of depending on the network in CI.

`record.json` is a v2 checkpoint, `record.tsr` is the RFC 3161 token the TSA issued for its canonical text,
and `signing-key.pub.jwk.json` is the public half of a throwaway Ed25519 key generated for this fixture. It
signs nothing else and it is not the repository's key.

The token proves that this exact record existed at the TSA's genTime. It does not prove the record was
published then, and it does not prove the record is about anything.
