# Women self-help group livelihood support (DAY-NRLM): records and engine (#2493)

## What it is
Versioned, source-grounded records for DAY-NRLM support to women self-help groups (SHGs), plus a pure, dependency-free engine that decides what may be shown. Nothing is collected or sent anywhere. Fact checks, record status and version diffs are reused from the #2492, #2535 and #2346 engines.

- Data: `src/data/issue2493ShgLivelihoodSupportData.js`
- Engine: `src/services/issue2493ShgLivelihoodSupportService.js`
- Tests: `src/services/issue2493ShgLivelihoodSupportService.test.js` (`npx vitest run src/services/issue2493ShgLivelihoodSupportService.test.js`)

The money is shown as a group corpus: it is paid to the SHG or its federation, stays with the group and is lent on to members. It is not a personal grant and the sources read do not hand out equipment.

## Records (read from official sources on 2026-12-07)
4 records, 21 sourced facts. Each fact has `value`, `sourceUrl`, `publishedOn` (or a `dateBasis`), `locator`, a verbatim `quote` (25 words or fewer) and `lastVerifiedOn`. Every quote was machine-checked against the fetched text.

| Record | Covers | Sources |
| --- | --- | --- |
| Revolving fund and community investment fund | Rs 20,000-30,000 revolving fund and up to Rs 2.50 lakh community investment fund per SHG (PIB 4 Aug 2026, 22 Jul 2025); the lower Rs 10,000-15,000 figure in the 6 Dec 2023 explainer shown as a conflict; Panchasutra; funds stay with the group | PIB 2022, 2023, 2025, 2026 |
| Bank credit with interest subvention | 7% a year up to Rs 3 lakh; above Rs 3 lakh to Rs 5 lakh the lower of one-year MCLR or 10%; bank linkage | PIB 4 Aug 2026; PIB explainer 6 Dec 2023 |
| Enterprise, vehicle and equipment-related support | Start-up Village Entrepreneurship Programme (part cost, rest from own savings or bank credit), Aajeevika Grameen Express Yojana vehicles, Micro-Enterprise Development; no direct equipment grant found | PIB 22 Jul 2025 and 21 Jul 2026 |
| Households covered and block-level route | SECC-2011 deprivation, Participatory Identification of Poor with Gram Sabha vetting, all of the country except Delhi and Chandigarh, SRLM, district and block mission units, FY 2026-27 operation | PIB 2023, 2025, 2026; PIB explainer 6 Dec 2023 |

## Rules in the engine
- A fact is shown only with an official https source, a locator, a quote of at most 25 words, valid dates or an explicit basis, and verification within 90 days. Otherwise it is withheld.
- No application window exists for these supports; none is recorded and nothing is shown as open. `ongoing_per_source` means a dated source describes the Mission as running, not that a group will receive a fund.
- `fundAmounts` lists the current figures first, flags the disagreement with the older explainer, and returns no amount when the current sources are stale.
- `supportRoute` gives six numbered steps; a step is withheld when a fact behind it cannot be shown.
- `selfCheck` takes three fixed choices, rejects anything else and never says "eligible".

## Not done
UI, multilingual explanations, persistence, reviewer audit log and any application link. Not read: nrlm.gov.in (its certificate is issued for lokos.in only, so it fails certificate checks, which were not switched off), aajeevika.gov.in (did not connect), the DAY-NRLM Framework for Implementation, and every State Rural Livelihoods Mission site, so no state-specific SHG asset or equipment grant is recorded. Parliament question text on sansad.in was read for orientation only and not used as a source, because the shared fact check accepts only gov.in, nic.in, ac.in and edu.in hosts. No document checklist, application form, equipment list or grievance contact was found.
