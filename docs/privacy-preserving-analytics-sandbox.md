# Privacy-preserving analytics sandbox with synthetic civic datasets (#2827)

Engine: `src/services/syntheticAnalyticsSandboxService.js`. Tests: `src/services/syntheticAnalyticsSandboxService.test.js`.

Contributors and analysts get complaint and service datasets that are generated, not copied. The engine tests disclosure risk before a steward releases a dataset, serves only released synthetic data, and refuses every role access to production-classified sources. It is a pure in-memory library: no storage, network, file access or UI. It has no function that reads production rows.

## Architecture and data flow

```
approved offline job (data owner)         sandbox (this module)
  aggregate counts  --epsilon, seed-->  buildProfile: Laplace noise, small-cell suppression, budget spend
  salted reference fingerprints ------>  assessDisclosureRisk (copy check)
                                          |
 contributor: requestDataset -> generateDataset (seeded) -> fidelity report -> runRiskCheck
 steward (not the requester): release -> released, expires after retention period
 analyst: query (aggregate only, small groups suppressed)     contributor: readRecords (paged)
 any role: accessSource(production) -> denied and audited
```

## Data model

Record (synthetic): `record_id` (`SYN-000001`...), `category`, `ward_code` (`W01`..`W12`), `channel`, `priority`, `status`, `created_minute` (0..525599), `resolution_days` (resolved records only). There is no free text, name, address, phone number, coordinate or any identifier. A dataset carries `synthetic: true`, the generator name, seed, profile id and hash, and a dataset hash.

Profile: marginal weights per dimension plus mean resolution days per category. `DEFAULT_PROFILE` is a hand-written illustration, not a statistic about any place. Resolution time is generated independently of ward by design; the fidelity report checks this.

## Privacy mechanisms

- Generation reads only a profile and a seed. Same inputs, same dataset.
- Profiles derived from real aggregates (`buildProfile`): the input must be integer counts per allowed category, ward, channel, priority and status; unknown keys and row-like payloads are rejected. Laplace noise is added to each cell. Because the five histograms come from the same records, epsilon is split across them (noise scale 5/epsilon). Cells under the minimum cell size (5) after noise are set to zero, weights are renormalised, and a profile with too few counts is refused. Per-release epsilon is limited to 0.1..0.5 and a total budget of 1.0 is tracked; an overspending release is refused and does not change the budget. This is a guard on the aggregate counts only.
- Resolution means are coarsened to 5-day steps but are not differentially private. Supply only means that the data owner has already approved for release.
- The noise generator is seeded and non-cryptographic so tests are reproducible. A deployment must use a secure source of randomness for real releases and have the mechanism reviewed.
- Disclosure risk (`assessDisclosureRisk`): k-anonymity over ward and category (default minimum 5), share of unique records (default at most 1 percent), l-diversity of `status` (default at least 2), and a copy check. The data owner computes salted fingerprints of reference records offline (`fingerprintRecords`) and supplies only the fingerprints; the sandbox reports the share of synthetic records that match exactly (default at most 0.1 percent). Records carry a minute-level timestamp so an exact match is meaningful and not a chance collision. Without a reference the copy check is marked as not run and the report does not pass.
- Passing is evidence for a steward, not a guarantee. Synthetic data from a marginal-based generator carries little record-level information, but release approval stays a human decision.

## Release and access

| Step | Rule |
| --- | --- |
| request | contributor or above; 1,000..50,000 rows; at most 5 unreleased datasets per person |
| risk check | contributor or above; must pass all checks |
| release | steward or admin who is not the requester; fidelity gap at most 0.05; expires after 90 days |
| revoke | steward or admin with a reason; stored records are dropped |
| read records | released only, paged (at most 500), contributor or above |
| aggregate query | released only, analyst or above, group by at most two fields, groups under 5 suppressed, margin of error shown for shares |
| production source | `accessSource` denies every role including admin and writes an audit entry |

A per-person query limit (default 200) applies. Datasets that are not released, are revoked or have expired cannot be read.

## Roles

| Capability | analyst | contributor | steward | admin |
| --- | --- | --- | --- | --- |
| list released datasets, aggregate queries | yes | yes | yes | yes |
| request datasets, risk check, read records | no | yes | yes | yes |
| release, revoke, register sources, release profiles | no | no | yes | yes |
| export audit | no | no | yes | yes |
| change or roll back configuration | no | no | no | yes |

## Explainability and uncertainty

Every risk check lists each threshold, the measured value and a plain-language reason. Fidelity reports give the largest marginal gap. Shares carry a 95 percent margin of error. Every query result states that the data is synthetic and illustrates tooling, not real conditions.

## Configuration and rollback

Configuration is versioned, validated with safety floors (cell size at least 5, k at least 5, l at least 2, copy rate at most 1 percent, epsilon total at most 2), immutable once registered and recorded in the audit log. `rollbackConfig` re-activates an earlier version. A stricter version applies to the next risk check.

## Threat model

| Threat | Mitigation |
| --- | --- |
| Production data entering the sandbox | No ingestion API; only aggregate counts with strict keys go to `buildProfile`; production-classified sources are refused for all roles and audited. The classification is set by stewards, so it depends on correct cataloguing. |
| Memorised or copied records | Generation from marginals only; copy check against salted fingerprints; release is gated on it. |
| Re-identification through rare combinations | k-anonymity, uniqueness and l-diversity checks; no fine-grained fields beyond ward; no free text. |
| Repeated releases leaking aggregates | Budget tracking and per-release limits; epsilon split across histograms. |
| Differencing through repeated queries | Group-size suppression, at most two grouping fields, a query limit. Because the data is synthetic this protects the tooling pattern more than people. |
| Dishonest labelling | Records and results are marked synthetic; ids use a `SYN-` prefix. |
| Audit tampering | Hash chain with `verifyAudit()`. FNV-1a 64 is not cryptographic; anchor the head outside the app. |

## Fairness

The generator has no ward-specific or group-specific behaviour beyond the profile weights, and the fidelity report checks ward spread in resolution time. Synthetic data reproduces the profile, so any bias in the source aggregates is reproduced too. Analysts must not read results on synthetic data as findings about real wards, and no result here feeds any decision about a person.

## Failure modes

| Failure | Behaviour |
| --- | --- |
| Invalid request, counts or query | `SandboxError` with a code; nothing stored or spent. |
| Risk check fails | Release refused with the failing check codes. |
| Budget exhausted | Release refused; existing profiles still usable. |
| Bad configuration | `invalid_config`, or `rollbackConfig`. |
| Dataset problem found after release | `revoke`; records dropped. |
| Audit chain broken | `verifyAudit()` returns the first broken entry. |

## Operational runbook

1. The data owner prepares aggregate counts and reference fingerprints in their own environment and hands over only those.
2. A steward releases a profile with a chosen epsilon, records the remaining budget, and reviews suppressed cells.
3. A contributor requests a dataset; the risk check runs; the steward reviews the report and fidelity numbers and releases or declines.
4. Analysts query; stewards review the audit weekly and store the head hash outside the application.
5. Revoke on any doubt. Rotate the fingerprint salt when a reference set is retired.

## Accessibility notes for the later interface

Not built here. Show dataset state, risk results and the synthetic label as text, not colour alone; present query results as accessible tables with headers; explain suppressed groups in words; support keyboard-only use and announce state changes.

## Limits

Single process, in memory. Up to 50,000 rows per dataset. The schema is complaints only; other service datasets need a new schema and profile. The generator models marginals only: it does not reproduce correlations between fields, which keeps risk low and realism limited.

## Rollout and rollback

Ship unused (this change); add persistence and an admin-only release screen; trial with synthetic profiles only; add profiles from real aggregates after a privacy review. Roll back by revoking datasets and disabling the sandbox route; nothing else depends on it.

## Not in this change

Persistence, API routes, the interface, secure noise generation, a formal privacy review, real aggregate profiles and reference fingerprints, other service schemas, and deployed audit anchoring. All fixtures are synthetic.
