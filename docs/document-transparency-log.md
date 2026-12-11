# Tamper-evident civic document verification with a permissioned transparency log (#2737)

Module: `src/services/documentTransparencyLogService.js`. Tests: `src/services/documentTransparencyLogService.test.js`.

An OPTIONAL, pure core for an append-only transparency log of document fingerprints. It is not a blockchain and needs none. The module itself has no UI, no storage and no network code. The conventional process stays the source of truth and can always be used instead.

The app integration (API, Firestore storage, roles, key custody, citizen page, issuer dashboard, mirrors and monitoring) was added for #2757 on top of this module, without changing it. See `docs/document-verification-workflow.md`.

## What is stored, and what is not

Stored per entry: a SHA-256 fingerprint of the document, the issuer id, a timestamp, an optional document type and an optional opaque reference. Revocation and replacement entries add a coded reason and a short text (200 characters at most, no control or bidi characters). The log record also keeps the id of the person who made the entry, so changes are traceable.

Not stored and rejected on input: document contents, names, phone numbers, e-mail addresses, any unknown field, and opaque references that look like a phone or national-id number or an e-mail address.

Fingerprints are one-way, but a fingerprint of a low-entropy document (for example a short form with only guessable fields) can be guessed by trying candidates. Issuers must embed a random nonce of at least 128 bits in each document before fingerprinting it, so the fingerprint cannot be brute-forced. The test fixtures show this pattern. Nothing stops an issuer from skipping it, so this is a policy item for the privacy review.

## Design

```
issuer / admin  --append-->  log (Merkle tree, append-only)  --checkpoint(sign)-->  signed tree head
citizen's file --hash locally--> verifyProofBundle(file, proofBundle, signedHead, publicKeyring)
auditor / monitor --export--> auditExport(replay, check every signed head and consistency)
```

- Merkle tree: leaf hash is SHA-256 of `leaf:` plus the canonical JSON of the record. Node hash is SHA-256 of `node:` plus the two child hashes. The tree shape and the inclusion and consistency algorithms follow RFC 6962 and RFC 9162, but the encoding is text based, so it is NOT byte-compatible with those RFCs. Do not mix it with Certificate Transparency tooling.
- Inclusion proofs show an entry is in a tree of a given size. Consistency proofs show an older tree is a prefix of a newer one, so history was only appended to. Both are tested for every leaf and every size pair up to 17 entries.
- Signed tree heads: `checkpoint(signer)` signs `log id | size | root | time | key id`. Signing is injected (`signer.sign`), so a deployment can use an HSM or a signing service. Ed25519 helpers using WebCrypto (`generateEd25519Key`, `ed25519Verify`) are included for tooling and tests. Ed25519 in WebCrypto needs a recent runtime (Node 20 or later, current browsers). `verifySignedHead` accepts a custom `verifier`.
- Status is derived from the entries, never edited: `valid`, `revoked` (with reason code and text), `replaced` (with the replacement fingerprint), or `unknown`. A replacement fingerprint becomes `valid` and inherits the issuer. Revoke and replace need an existing, correctly stateful document.

## Roles

| Role | May add |
| --- | --- |
| `issuer` | `issue` under its own `issuerId`, `revoke` or `replace` its own documents |
| `admin` | `revoke` or `replace` any document, `key_rotation` |

Refused attempts are kept in `denials()`. The real authentication that maps people to these roles is outside this module.

## Key management

The keyring holds public keys with `validFrom`, optional `validTo` and `compromisedFrom`. `rotate` retires a key at a time and activates the next. Heads signed after the old key's end are rejected (`key_expired`). `markCompromised` rejects heads signed at or after the compromise time (`key_compromised`) while earlier heads stay valid. Rotations are also recorded in the log as `key_rotation` entries so auditors can see them. Private keys never enter this module. Where they live (HSM, split custody) and how the first keyring is distributed to verifiers are deployment decisions.

## Independent verifier

`verifyProofBundle` needs only the file or its fingerprint, a bundle from the log, a signed head and the public keyring. The file is hashed on the citizen's device and is never sent anywhere. It checks the head signature and key validity, every inclusion proof against the signed root, that each entry concerns the document (or one it replaced), derives the status, and flags a stale head (default older than 24 hours), a head from the future and a wrong issuer. `valid` is true only when the status is `valid` and no flag was raised. Any other result carries `fallback` text that sends the person to the issuing office's usual channel, and "unknown" is worded so it never says "forged".

The result is a technical check of a record. It is not a legal decision about a document.

## Auditing and reproducible deployment

`exportLog()` returns deterministic JSON (entries, the log id and signed checkpoints). `auditExport` replays it from nothing: recomputes every leaf, checks sequence numbers, time order, entry validity, duplicate issues, every checkpoint signature and key validity, that each checkpoint root equals the recomputed root for that size, and that consecutive checkpoints are consistent. The same entries and times always give the same root (tested), so independent parties can run their own mirror and compare roots.

Suggested deployment (not built here): one write-restricted log service, a public read-only copy of exports and proof bundles as static files, at least one independent monitor that runs `auditExport` on a schedule and publishes the latest root it has seen, and keyring distribution through the issuer's official website plus in-person channels.

## Threat model

| Threat | Mitigation | Remaining risk |
| --- | --- | --- |
| Operator edits or deletes history | hash chain of the tree, signed checkpoints, `auditExport`, consistency proofs | detected only by someone who holds an older signed head or replays the export. A single client that never compares heads can be fed a rewritten view |
| Operator hides a revocation from one client | freshness check on the head, independent monitors, status derived from entries with proofs | a stale-but-signed head within the freshness window can still be served. Shorten the window or require an online check for high-value uses |
| Forged document | fingerprint must be in the log under a signed head | an authorised issuer who signs a false document is outside the scope of any log |
| Fingerprint guessing | nonce in documents, no contents stored | issuer discipline, see above |
| Stolen signing key | rotation, compromise marking, short head freshness | heads signed by the thief before detection need a policy decision |
| Insider misuse | roles, traceable actor id, coded reasons, denial log, two roles | the admin role is powerful. Use two-person control in deployment |
| PII leakage | whitelist, no unknown fields, opaque refs only | a reason text typed by an admin may contain personal data by mistake. Staff guidance and review are needed |
| Replay of an old valid bundle after revocation | head age check, `stale_head` | see above |

## Privacy review notes

The public data is fingerprints, issuer ids, timestamps, document types, coded reasons and short reason texts. A revoked fingerprint is visible to anyone, so reason texts must not describe a person. A privacy impact assessment and legal review are needed before any real use. Nothing here puts personal data, raw documents or biometric data anywhere. Retention: log entries are append-only by design. If a legal erasure duty could apply, document how fingerprints (not contents) are treated before deployment.

## Failure and fallback

| Failure | Behaviour |
| --- | --- |
| Log or keyring unreachable | the verifier is not called. The conventional channel (in person or the issuing office) is used. The log is optional |
| Bad or missing proof | `invalid`, with a reason code and the fallback text |
| Document not found | `unknown`, with the fallback text. Not "forged" |
| Stale head | not `valid`, with the `stale_head` flag |
| Signing unavailable | `checkpoint` fails. Entries can still be appended and signed later. Heads are the only trust anchor, so stale-head limits apply |

## Accessibility

Results are codes plus plain text, so a UI can show them as text, read them aloud and translate them. The module ships no UI and no translations. A UI built on it needs to work with a keyboard and a screen reader, run on small screens, and explain "unknown" and "stale" in the person's language without alarming wording.

## Not done in this change

No UI, no deployed log, no key custody, no real issuer integration, no mirrors or monitors, no integration with any existing document feature, no evaluation of performance at production scale (the tree is in memory and recomputes ranges with a cache; 100000 entries is the configured cap), and no legal review.

Update (#2757): the UI, API, persistent storage, roles, key custody, mirror and monitor tooling, integration with the document authenticity guide and the vault, and scale tests are now in place; see `docs/document-verification-workflow.md`. A deployed log, real issuers and the legal review are still open.

## Rollout and rollback

Start in shadow mode for one document type at one office: issue fingerprints in parallel with the existing process and compare. Run an independent monitor from day one. Rollback is to stop calling the module. The existing process is unchanged, so nothing depends on the log. Keep the exports as evidence of what was published.
