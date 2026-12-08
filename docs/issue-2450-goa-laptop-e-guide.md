# Goa Laptop-e Scheme (Class XI): source status, boundary and enquiry route (#2450)

## What it is
Source-grounded records and a pure, dependency-free engine for the Goa "Laptop-e Scheme for Class XI students". Fact checks come from the #2535 engine and window rules from the #2346 engine (imported, not copied).

- Data: `src/data/issue2450GoaLaptopEData.js`
- Engine: `src/services/issue2450GoaLaptopEService.js`
- Tests: `src/services/issue2450GoaLaptopEService.test.js` (`npx vitest run src/services/issue2450GoaLaptopEService.test.js`)

## What the research found (read on 2026-12-07, last verified 2026-12-07)
No official Goa document describing a Class XI Laptop-e scheme could be fetched. So the guide does not state Laptop-e eligibility, device, benefit, documents, dates or an application link. It states that none is verified, and shows no window as open.

| Record | Official source | What it holds |
| --- | --- | --- |
| `goa-cm-portal-laptop-boundary` | CM Scholarship portal page named in the issue | The only laptop listing there is the SC/ST Class X scheme under the IT department. The phrase "Laptop-e" does not occur on the page. |
| `goa-sc-st-laptop-2023-notice` | Information and Publicity release, 6 Sep 2023 | A closed Class X SC/ST window (last date 5 Oct 2023), kept so it is never read as a Laptop-e date. |
| `goa-cyberage-dip-release-2017` | Information and Publicity release, 21 Nov 2017 | Cyberage laptops were run by the Directorate of Education with ITG. No class or eligibility is printed. |
| `goa-ict-school-laptops-dip-2023` | Information and Publicity release, 13 Jun 2023 | ICT laptops went to 19 school managements: a school benefit, not a student benefit. |
| `goa-directorate-education-charter-2025` | Directorate of Education Citizen's Charter 2025 | Headquarters and the Directorate email. The word "laptop" does not occur in the Charter. |
| `goa-laptop-e-class-xi-unverified` | none | Placeholder with no facts: every detail unverified. |

9 quoted facts and 3 checked absences, all machine-matched against the fetched text. All records are `pending_review`.

## Engine
- `laptopEStatus`: `no_official_source` unless a `laptop_e_official` record with shown facts passes the #2346 window rules (dated official notice, approved review, fresh check). Never open on the shipped records.
- `schemeBoundary`: fixed choice among the SC/ST Class X scheme, Laptop-e, the 2017 Cyberage distribution and the school ICT laptops, with a reminder not to reuse SC/ST conditions.
- `pastWindowNote`: the 2023 closing date is reported as passed and not Laptop-e.
- `enquiryRoute`: ask the school, then write to the Directorate email printed in the Charter; lists the steps no source describes.
- `claimsToConfirm`: five claims that appear only on aggregator pages (Class XI, device specification, school route, documents/fee, ownership change), each `unverified`.
- Stale (over 90 days), unofficial, over-25-word or unquoted facts are withheld.

## Not done
User interface, multilingual text, persistence, status tracking, and any Laptop-e eligibility, specification, window or application link (no official source was found). The myScheme listing and the Goa startup article could not be read (JavaScript page, expired certificate), so they are not used.
