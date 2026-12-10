# Air-quality hotspot attribution assistant for civic inspection (#2777)

Engine: `src/services/airQualityHotspotInspectionService.js`. Tests: `src/services/airQualityHotspotInspectionService.test.js`.

Last verified: 2026-12-08. This is a pure, dependency-free, in-process library. It adds no UI, storage, network access or learned model and changes no existing code. Nothing imports it yet; it is meant to be wired later. It is distinct from the construction dust log (`issue1098ConstructionDustAirLogService`), which records site-level dust control, and from the noise service.

## Purpose and the three-way separation

The module fuses approved low-cost sensor readings, weather and complaint clusters to suggest where an inspector should look. It keeps three ideas apart in every output:

| Idea | What the module does |
| --- | --- |
| Measurement | Reports what approved sensors read, relative to a city background |
| Correlation | Notes complaints in the same cell and sources that are near and upwind |
| Attribution | Never established. `attribution` is `not_established` until a field inspector records an observation |

Output is advisory: `enforcementAllowed` is false and `automaticActions` is empty at every tier. Nothing names a responsible party, issues a penalty or closes a site.

## Data schema (`air-hotspot/1`)

Strict whitelists. Any extra field (a name, photo reference, free text) rejects the record. Rejected records go to a quarantine list with an id and reason codes only; a repeated id is dropped.

| Kind | Fields |
| --- | --- |
| sensor | sensorId, lat, lon, status (`approved`, `unapproved`, `faulty`) |
| reading | id, sensorId, parameter (`pm25`, `pm10`), value, observedAt |
| weather | id, observedAt, windSpeedMs, windFromDeg, precipMm |
| complaint | id, category (`smoke`, `dust`, `odour`, `open_burning`), reportedAt, lat, lon, reporterKey (opaque) |
| source | sourceId, category (`construction`, `waste_burning`, `road_traffic`, `industrial`, `unpaved_road`, `other`), lat, lon |

Complaint and sensor positions are converted to grid cells (0.01 degrees, about 1 km) on ingest and the exact coordinates are not kept or returned. Source inventory positions are infrastructure, not personal data, and are used for distance and bearing.

## Provenance and freshness

Each zone has a freshness state (`fresh`, `stale`, `missing`) from its latest trusted reading, the rule and schema versions, and the full effective configuration is in the result. Sensor quality is listed per sensor with reasons (`status_unapproved`, `status_faulty`, `flatlined`). A sensor that repeats the same value for a configured run is treated as stuck and excluded.

## Rules (deterministic, configurable, explained)

The city background for each hour is the median of cell means across at least 3 cells with trusted data, so one polluted cell cannot drag it up. Excess is a cell mean minus that background.

| Rule | Fires when |
| --- | --- |
| H1 local excess | at least `minExcessHours` (3) hours with excess of at least `excessUgm3` (30) and an absolute level of at least `minAbsoluteUgm3` (60) |
| H2 persistence | at least two excess hours spanning `persistHoursSpan` (6) hours or more |
| H3 complaint support | at least `minDistinctReporters` (3) distinct reporters in the cell or its 8 neighbours; one complaint counts per reporter, category and day |

Tier: `inspect` needs H1 and (H2 or H3); any other fired rule gives `watch`; none gives `no_signal`. Every rule returns evidence and a plain explanation, and says when it could not be evaluated (for example fewer than 3 cells with data).

All numbers in `DEFAULT_CONFIG` are SYNTHETIC placeholders. An operator must set them from the applicable standard and local policy.

## Weather and candidate sources

- Wind: speed-weighted circular mean of the wind-from direction, with a consistency value. When consistency is below `minWindConsistency` the wind is treated as unknown.
- Stagnant weather (all observations calm and dry) and a city-wide elevation both lower the priority and add caveats, because they can raise readings everywhere.
- Candidate source categories are listed only for zones that fired H1 or H3: sources within `sourceRadiusKm` and, when the wind is usable, inside the upwind sector (default plus or minus 45 degrees). With unknown wind all nearby sources are listed and marked `wind_unknown`. Each candidate carries `evidenceType: proximity_and_wind_sector_only`. This is a lead for the inspector, not a finding.

## Confidence

A heuristic priority score (excess size, distinct reporters, excess hours, any candidate) reduced for data-quality caveats, with an uncertainty band that narrows with more evidence. It is not a calibrated probability and the output says so.

## Field validation and the correction loop

`recordFieldValidation` is the only step that can move attribution, and only for an inspector. Outcomes are `source_found` (with a category), `no_source_found`, `inconclusive` and `sensor_fault`. A found source is marked `field_confirmed_listed_candidate` or `field_confirmed_unlisted_source`. It still creates no penalty or order. Outcomes feed the evaluation below.

## Evaluation against a baseline

`evaluateAgainstBaseline` compares the zone ranking with a baseline that ranks cells by their single highest raw reading, using precision at k, Wilson intervals and a seeded bootstrap interval on the difference. The verdict is `zones_better`, `baseline_better`, `inconclusive` or `too_few_items`. Tests use synthetic labels only; real use needs field validation outcomes. No learned model is included.

## Access control, audit, overrides, corrections

- Roles: `public`, `ward_officer`, `analyst`, `inspector`, `supervisor`, `auditor`, `admin`, with explicit action lists. Unknown roles get nothing.
- Hash-chained audit log with salted pseudonymous actors; subjects are ids and reason codes only.
- A supervisor can dismiss, escalate or downgrade a zone with a reason code. The computed tier stays visible beside the override.
- Four-eyes corrections (void a reading or complaint, change a sensor status). The requester cannot resolve their own correction. Corrections are applied as a view; originals stay unchanged.

## Reports and export

- Public: per ward particulate band from approved sensors, complaint count (below the minimum cell size, `publicMinCell` 5, it reads "fewer than 5") and data currency. No cell ids, tiers, candidate sources or reporter data. The notice says it is not an official air quality index or a health advisory.
- Officer: zones with rank, tier, confidence, fired rules, candidate categories, attribution state and caveats. Needs `view_zone_detail`. Ward filter is supported.
- CSV export needs `export_report`, escapes cells starting with `=`, `+`, `-`, `@`, tab or carriage return, quotes commas and quotes, and writes an audit entry.
- `describeForScreenReader` gives a caption and one plain sentence per row so nothing depends on colour. The visual dashboard is not included.

## Failure modes and fallback

`loadFeeds` applies a timeout per feed. A failed, slow or malformed feed falls back to its last-known snapshot marked `stale_fallback` with its age, or `unavailable`. One failure does not block the others. Missing weather gives wind-unknown candidates and a caveat; too few sensor cells gives "not evaluated", never a false all-clear.

## Threat model

- Complainant identification: strict schema, opaque keys, grid cells, minimum cell size on public output.
- Poisoned or faulty sensors: approval status, flat-line exclusion, median background, distinct-hour requirements.
- Complaint flooding: one count per reporter, category and day, and distinct reporters required.
- Over-reading the result: attribution fixed at `not_established`, no enforcement path, caveats on stagnation and city-wide episodes.
- Formula injection in exports: cell escaping. Tampering: hash chain and non-destructive corrections.

## Retention and privacy

The module keeps nothing. Callers should keep raw readings and complaints for a limited period and then aggregate or delete. Audit entries hold pseudonyms and codes.

## Rollout and rollback

Run officer-only for a few wards, compare suggestions with field validation outcomes, then consider a public summary. Rollback is removing the flag; there is no state.

## What is not here

A dashboard UI, API routes, storage, live sensor, weather and complaint feeds, a learned fusion model, standards-based thresholds, and legal review. Evaluation figures come from synthetic fixtures only.
