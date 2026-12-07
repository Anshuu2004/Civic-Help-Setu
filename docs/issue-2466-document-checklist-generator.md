# Reusable document checklist generator for asset-benefit applications (#2466)

## What it is
A data-driven generator that turns a scheme record into a printable document checklist, plus a small researched data set. The service holds no scheme facts: a scheme is data, and the generator checks that data and decides whether it may be shown as current.

Code: `src/services/issue2466DocumentChecklistService.js`. Data: `src/data/issue2466DocumentChecklistData.js`. Tests: `src/services/issue2466DocumentChecklistService.test.js` (run `npx vitest run src/services/issue2466DocumentChecklistService.test.js`). Freshness limit, date parser, India-date helper and official-domain list are imported from `issue2356ScholarshipAlertService.js`.

## Data model
- **Catalogue**: 19 kinds of document in 10 groups (identity, residence, income, caste, disability, education, bank, land, institution, forms/other). It names kinds only; it states no issuing authority or rule.
- **Scheme record**: implementing body, source URL, source title, publication date (or a stated basis when none is printed), last-verified date, academic year, scheme period, target group, application route and a list of requirements.
- **Requirement**: document id, `mandatory` or `conditional` (with a declared condition key and the source's own wording), locator, quote, quote basis, and an issuer only where the source states one, with its own locator and quote.

## Researched schemes (5, 31 requirements)
Read on 2026-12-07 from official pages:

| Scheme | Source | Source date | Status on 2026-12-07 |
| --- | --- | --- | --- |
| ADIP (aids and appliances), DEPwD | adip.depwd.gov.in guidelines PDF, OM dated 02.04.2024 | 2024-04-02 | period_ended (guidelines run to 31.03.2026) |
| Andhra Pradesh APDASCAC laptops for students with disabilities | apdascac.ap.gov.in | not printed | current, with caveats (no date, route or cycle stated) |
| Goa free laptops, SC/ST Class X, 2025-26 | infotech.goa.gov.in | not printed | cycle_ended |
| ZP Dharashiv girls' bicycles 2023-24 | zpdharashiv.maharashtra.gov.in | page updated 2025-01-25 | period_ended |
| ZP Palghar girls' cycles | zppalghar.gov.in | page updated 2025-06-05 | source_old |

ADIP quotes come from text extracted from the official PDF with page locators. The other four were read through a page-reading tool; each requirement records its `quoteBasis` (`verbatim_pdf_text`, `verbatim_per_page_reader`, or `paraphrase_per_page_reader`). Paraphrased issuer wording (Goa caste and birth certificates) is marked "wording paraphrased" in the printout. A maintainer should spot-check the linked pages.

## When a scheme may show as current
`evaluateScheme` returns one status, in this order: `invalid` (a fact without source, locator or quote, a non-official or non-https source, bad dates, a condition not declared), `stale` (verified over 30 days ago), `period_ended` (a stated period has passed), `cycle_ended` (the academic year has ended; a year such as 2025-26 is treated as ending on 31 March of its second year, which is an assumption stated in the output), `source_old` (published or last updated over a year ago), else `current`. Only `current` sets `showAsCurrent`. Anything else prints with a "REFERENCE ONLY" banner. Caveats (publication date not printed, application route not stated, cycle not stated) are listed but do not change the status.

## Generating a checklist
`generateChecklist(schemeOrId, { answers, now })`
- Answers are booleans for conditions the scheme declares (for example "the applicant is disabled"). Any other value, number, text, file or unknown key is refused, so the generator cannot be given a document number, scan, Aadhaar, bank detail, OTP or password.
- A conditional document is required when the answer is true, moved to "not needed" when false, and marked "check if this applies" when unanswered.
- Items are sorted by category and catalogue order, so the same input always gives the same output.
- An issuer is shown only where the source states it; otherwise the item says the source does not state who issues it. Groups the source does not list (for example land records, which no covered source requires) are shown as "not listed by this source".
- `printableChecklist` gives plain text with checkboxes and no place to write a number. `commonDocuments` lists documents shared by several schemes so they can be gathered once.

## Not covered
- No UI, form, mobile layout, accessibility checks, translations or persistence.
- Only five schemes. No national asset-benefit scheme, state laptop or cycle scheme beyond these was mapped, and myScheme scheme pages were not used as a source (the home page lists no documents).
- Eligibility, benefit values, selection, status tracking, correction and grievance routes are not modelled; the generator covers documents. Target group and application route are shown only where the source states them.
- No scheme here has a confirmed, currently open application window, so none is linked as an application form.
- The academic-year end rule is an assumption.
