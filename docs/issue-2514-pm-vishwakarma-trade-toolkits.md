# PM Vishwakarma toolkit by trade and approved tool list: records and engine (#2514)

## What it is
One record per notified PM Vishwakarma trade (the 18 rows of the guidelines, Para 2.3 Table 1) with the tools that trade's official Toolkit Booklet lists, plus a common record, and a pure, dependency-free engine that decides what may be shown. Nothing is collected or sent anywhere. Fact checks, record status and version diffs are reused from the #2492, #2535 and #2346 engines.

- Data: `src/data/issue2514PmVishwakarmaTradeToolkitData.js`
- Engine: `src/services/issue2514PmVishwakarmaTradeToolkitService.js`
- Tests: `src/services/issue2514PmVishwakarmaTradeToolkitService.test.js` (`npx vitest run src/services/issue2514PmVishwakarmaTradeToolkitService.test.js`)

This guide is about the exact tools per trade. The general toolkit record (#2439) and the tailor-trade facts (#2492) are cross-referenced, not repeated. Eligibility, registration and e-voucher issue rules are the subject of #2490.

## Records (read from official sources on 2026-12-07)
19 records, 55 sourced facts. Each fact has `value`, `sourceUrl`, `publishedOn` (or a `dateBasis`), `locator`, a verbatim `quote` (25 words or fewer) and `lastVerifiedOn`. Every quote was machine-checked against the text extracted from its source, and every tool name was machine-checked against its booklet text.

- Booklets were found on pmvishwakarma.gov.in for 15 of the 18 trades (18 booklets; the Basket, Mat, Broom and Coir row has four). Each gives a Chapter 2 tool list; 12 booklets also give an Annexure II "Advance Tool List" in text. Booklets print only a copyright year of 2023.
- Not found: Mason (Rajmistri), Hammer and Tool Kit Maker, Doll and Toy Maker. Their records list no tools and say so. A booklet may exist under a name that was not tried.
- Not in the extracted text (images): the advanced lists of the Armourer, Blacksmith, Cobbler, Coir Weaver, Locksmith and Barber booklets.
- The Boat Maker booklet's advanced list repeats the Carpenter list word for word; this is shown, not corrected.
- Source differences shown: the PIB backgrounder of 16 Sep 2026 lists "Metalsmith" where the guidelines and portal list "Blacksmith (Lohar)", and the MSME e-voucher dashboard has a "Metalsmith/Metal Caster" column and no Blacksmith column.
- The booklets say the make of a tool may vary from the picture, so a listed tool is a guide, not a guarantee of a model.

## What is not known
No list of designated centres where the e-voucher can be used, and no rule on which tools it may buy, was found on any official page read. A tool in a booklet is therefore not shown as "approved" or "purchasable".

## Rules in the engine
- A fact is shown only with an official https source, a locator, a quote of at most 25 words, valid dates or an explicit basis, and verification within 90 days. A tool list is shown only while the fact that carries it can be shown.
- No window is recorded; nothing is shown as open. `ongoing_per_source` means a dated source (PIB, 16 Sep 2026) describes the scheme as running.
- `tradeIndex`, `toolkitForTrade`, `findTradesByTool` (2 to 40 characters from a fixed set) and `tradeListDifferences` return only shown facts; a trade without a booklet never borrows another trade's list.

## Not done
UI, multilingual explanations, persistence, reviewer audit log and any registration link. Pictures and QR codes in the booklets were not read.
