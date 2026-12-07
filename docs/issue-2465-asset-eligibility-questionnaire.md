# Physical-asset scheme eligibility questionnaire: rules and engine (#2465)

## What it is
A non-binding questionnaire engine over source-grounded rule records for welfare schemes that give a physical asset (a device, connection, toolkit, solar system or pump). It never says a person is eligible. The strongest statement is "May be eligible: verify at the official source". Nothing is stored or sent; answers stay in the caller's memory.

- Data: `src/data/issue2465AssetEligibilityData.js`
- Engine: `src/services/issue2465AssetEligibilityService.js` (imports date, source and staleness helpers from the #2346 engine instead of copying them)
- Tests: `src/services/issue2465AssetEligibilityService.test.js` (`npx vitest run src/services/issue2465AssetEligibilityService.test.js`)

## Schemes covered (official documents read on 2026-12-07)
| Scheme | Source | Rules used | Status shown |
| --- | --- | --- | --- |
| ADIP aids and appliances | adip.depwd.gov.in ADIP_English.pdf (OM dated 02.04.2024) | disability 40% documented, monthly income up to Rs 30,000 (bands), no same aid in last 3 years | The document states the period ends 31.03.2026 and no extension was read, so it is shown as period ended, not current. |
| PM Ujjwala (new LPG connection) | pmuy.gov.in/ujjwala2.html | adult woman, no other LPG connection in household, deprivation declaration | Page prints no date; no application window stated. |
| PM Vishwakarma toolkit | pmvishwakarma.gov.in | listed trade, age 18+, no similar loan in past 5 years, no government service in family | Page prints no date; registration status not verified. |
| PM Surya Ghar | MNRE Annexure I on static.pib.gov.in (file metadata Aug 2024, no printed date) | residential DISCOM consumer | Still-running status not verified. |
| PM-KUSUM Component B | same annexure | pump for irrigation, no grid-connected pump on land; 50% central assistance noted for the listed States | Still-running status not verified. |

Each rule has `sourceUrl`, `publishedOn`, `publishedBasis`, `locator`, a short verbatim `quote` and `lastVerifiedOn`. `publishedOn: null` means the document prints no date, and `publishedBasis` says why. Quotes were machine-checked against the fetched text of each source.

## Questions
A closed list of coarse answers (state, income band, and yes/no/unsure flags). Each question exists only because an official rule uses it. Student status and category group are not asked, because none of the five schemes' rules read here uses them. Aadhaar, phone, bank, OTP or any free text is rejected.

## Engine rules
- A rule or scheme is usable only with an https official-domain source, a quote, a locator, a valid last-verified date, and either a published date or an explicit basis for none.
- Verification older than 90 days is withheld as stale. A scheme whose stated period has ended is labelled "period ended"; its rules are listed as not current.
- Precedence: unverified, period ended, stale, then rule matching. A failed rule beats missing answers. Only when every rule is answered and met does the result say "may be eligible: verify".
- Benefit notes appear only where an official table or sentence gives them (ADIP income slab, PM-KUSUM State rate).

## Update workflow
1. Open the official document, copy only stated facts, record locator and short quote, set `lastVerifiedOn` to the day checked.
2. Bump `version`; have a second person review before changing `reviewStatus`.
3. Re-verify at least every 90 days.

## Not done
No UI (mobile, screen reader, keyboard, low-bandwidth), no multilingual text, no persistence or reviewer audit log, no direct application links (none confirmed as currently open). Only five schemes are covered. State scholarship, cycle, laptop and sewing-machine schemes were not added because no official guideline page could be read. Application routes, grievance contacts and selection steps are mostly not stated, because they were not read from the sources.
