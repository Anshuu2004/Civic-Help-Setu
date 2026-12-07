# PM Vishwakarma trade-wise toolkit guide (#2534)

One record per notified trade (17 records; Tailor is in the #2492 records) plus one cross-trade record on what supports toolkit use and what the official sources do not publish.

Files: `src/data/issue2534PmVishwakarmaTradeToolkitData.js`, `src/services/issue2534PmVishwakarmaTradeToolkitService.js` and its test.

## What the sources give per trade
The trade name, local names, the group heading and the official description of the work, including any tools the text names (for example cutter, hammer, needle and threads for locksmiths and cobblers). Source: Guidelines for Implementation PDF, Para 2.3 Table 1 (no publication date printed; the file says the scheme runs up to 2027-28), plus the PIB backgrounder of 16 Sep 2026 for naming differences.

## What they do not give
No per-trade toolkit contents, per-trade toolkit value or designated-centre list was found on the portal, in the guidelines or in PIB. Each record carries `contentsForThisTrade`, `valueForThisTrade` and `designatedCentres` as `not_announced`, and the engine never fills them in. The single toolkit rule (up to Rs 15,000 through e-RUPI or e-vouchers after skill assessment) is in the #2490 records and the #2439 directory and is not restated.

## Status rule
`applicationOpen` is always false. No dated notice of an open window was found; the portal says the 30 lakh registration target was achieved in September 2025, and the guidelines and PIB disagree on whether CSCs are the only route. Records are shown as inside the approved period (to 2027-28) until facts go stale or the period ends without a continuation source.

## Not covered
The toolkit login behind the portal's "India Post Login" link (purpose not described anywhere read), state notices, any UI, translation or storage. All records are `pending_review`.
