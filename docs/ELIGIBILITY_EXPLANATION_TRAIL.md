# Eligibility explanation trail

Route: `/eligibility/explanation-trail` (#1912)

## What it does

After the eligibility wizard shows results, the "Explanation record" box under the results lists, for
each scheme, the rule set version used and the answers its rules read. "Keep explanation record" saves
that as a record. The trail page lists the records per applicant, shows each criterion's outcome, the
official source from the service catalogue, what was missing and what an office still has to confirm,
and says when a scheme's rules have changed since the record was made.

## Data handling

- Records live only in this browser's `localStorage` under
  `civicbridge_eligibility_explanation_trail_v1`. Nothing is sent to a server.
- A record holds an id, the applicant profile id, the time, and per scheme: status, rule version,
  catalogue source, criterion id, label and state, and the answers listed in `inputs` for that scheme.
- Not stored: names, exact age, exact income, social category, state, criterion detail text and the
  result reason (these can contain the exact numbers). Age, income and category are kept only as
  answered or not answered. Yes/no answers and the occupation choice are kept as given, because they
  are what explains most results.
- Nothing is recorded until the person presses "Keep explanation record".
- Export gives a JSON file for the selected applicant. Records can be deleted one by one or all at
  once for an applicant. Deleting an applicant profile also deletes its records.

## Configuration

- `src/data/eligibilityRuleVersions.js`: per scheme `current` version, `history`, `criteria` ids,
  `inputs` and `catalogueId`. `TRAIL_INPUTS` sets the label and how each answer is kept.
- `src/services/eligibilityExplanationTrailService.js`: `MAX_RECORDS_PER_APPLICANT` (20) and
  `RETENTION_DAYS` (180). Expired records are removed from storage the next time the trail is
  read; the oldest records past the limit are removed when a new one is saved.

## Rule updates

When a scheme's rules in `assessmentStorage.js` or `eligibilityCriteria.js` change, bump `current`,
add a `history` line and update `criteria` in the same pull request. The service test fails if the
criteria ids or the answers a criterion reads no longer match the manifest. Records made under the
older version then show "Rules changed since this record" with the history notes since then.

## Validation and permissions

- Building a record fails closed: a bad applicant id, no results or an unreadable result stores
  nothing. Unknown statuses and criterion states become `unknown`, text is trimmed to 200 characters,
  and an occupation value outside the expected format is kept only as answered.
- A record can only be deleted by the applicant it belongs to.
- There is no server part, so there is no server-side validation or admin access. Corrupt or
  unavailable storage is treated as an empty trail and saving reports the failure instead of
  claiming success.

## Limitations

- These are guidance records, not official decisions. The rule versions describe this checker's
  rules, not government notifications.
- The test catches changed criteria ids, not a changed threshold inside a rule. Whoever changes a
  threshold has to bump the version.
- Scholarship results have no catalogue entry, so they show no official source.
- Records are per browser and are lost when site data is cleared.

## Ownership

Maintained with the eligibility wizard. Changes to scheme rules or criteria must update the version
manifest in the same pull request.
