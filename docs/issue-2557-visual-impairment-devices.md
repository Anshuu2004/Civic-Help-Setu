# Assistive devices for blindness and low vision: source-checked records and guide logic (#2557)

## What it is
Two source-grounded records and a small pure engine for white canes, Braille equipment, screen-reader phones and laptops, and school learning kits for blind students under the national ADIP scheme. Nothing is collected or sent anywhere. Fact checks, freshness, route status, the scheme-period check, integrity and quote checks are reused by import from the disability-device engine (#2477, built on #2439).

- Data: `src/data/issue2557VisualImpairmentDevicesData.js`
- Engine: `src/services/issue2557VisualImpairmentDevicesService.js`
- Tests: `src/services/issue2557VisualImpairmentDevicesService.test.js` (`npx vitest run src/services/issue2557VisualImpairmentDevicesService.test.js`)

## Records (read from official sources on 2026-12-07)
17 facts, each with source URL, locator, quote of 25 words or fewer (machine-checked against the fetched text), a date or explicit basis and last-verified 2026-12-07. File sizes and SHA-256 are in `FETCH_EVIDENCE`.

- DEPwD comprehensive list of aids (Office Memorandum 9 July 2024, from 1 July 2024), visual impairment section: smart cane (Rs 5,000), IL Braille slate (Rs 300), student smartphone (Rs 12,000, Class 10+, once in five years), Visual Impaired Kit with a smartphone with screen reading software and magnifier apps (Rs 15,000, Class 10+, five years), Braille kit (Rs 2,800), laptop (Rs 30,000, Class 10+, ten years), primary and upper primary kits for blind students (Rs 9,500 and Rs 9,850), and the deaf-blindness refreshable Braille display (Rs 25,000, Class 6+). Prices are maximum prices, not what a person pays.
- Scheme text of 26 September 2024: the cost and income rules, the five-year phone rule, CSR top-up, and how the April 2024 category wording ("low vision aids") was replaced by the comprehensive list.
- NIEPVD Dehradun home page: units to ask (Centre for Low Vision, Braille appliances) and a tender that is not an individual benefit.

Prices of three items (Type A Braille slate, cane, standard universal Braille kit) are not recorded because the PDF table layout does not tie each figure to its row without doubt.

## Rules in the engine
- `deviceCatalog` lists only items whose source fact is currently verified. `itemsForClass` compares a class (1 to 12) with the printed class windows and never says "eligible".
- `subsidyCeiling` works the scheme's cost rule and income rule on an item's maximum price and shows the lower as an illustrative ceiling, stating that the text does not say how the rules combine.
- `nextRepeatDate` applies "once in N years" to a date, only for items that print a gap.
- The scheme's own period ended on 31 March 2026 and no continuation was found, so no route is shown as open.

## Not done
UI (mobile, offline, screen reader), multilingual text, persistence. Not found: any State scheme for canes, Braille equipment or screen readers for individuals; camp dates; the ARJUN form (login needed); status tracking and repair steps; a continuation order after 31 March 2026. The Odisha visually impaired laptop scheme is in #2471.
