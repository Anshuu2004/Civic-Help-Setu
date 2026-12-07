/**
 * @file issue2534PmVishwakarmaTradeToolkitData.js
 * @description Trade-by-trade guide to the 18 trades notified under PM Vishwakarma and the toolkit support that goes with them (#2534).
 *
 * What the official sources give per trade is the trade name, its local names and the official description of the work and the
 * tools named in it. They give NO per-trade toolkit contents, NO per-trade toolkit value and NO list of designated centres. Those
 * are recorded as `not_announced` in `toolkitDetail`, never guessed. The single toolkit rule (up to Rs 15,000 through e-RUPI or
 * e-vouchers after skill assessment) is in the sibling record set for #2490 and in the #2439 directory and is not restated here;
 * Tailor (Darzi) is covered by #2492 and is only pointed to.
 *
 * Every fact is { value, sourceUrl, publishedOn, dateBasis, locator, quote, lastVerifiedOn }. Facts were read on 2026-12-07 from
 * the PM Vishwakarma portal (home page) and its Guidelines for Implementation PDF, and from the PIB backgrounder of 16 Sep 2026.
 * `publishedOn: null` means no publication date is printed; `dateBasis` then says what is printed. `quote` is a short verbatim
 * phrase (25 words or fewer) machine-checked against the fetched text. All records are `pending_review`.
 *
 * Programme status: the guidelines say the scheme runs "up to 2027-28". No application window with dates was found on an official
 * notice; the portal says the 30 lakh registration target was achieved in September 2025 and the PIB backgrounder says applications
 * go through CSCs only. So `applicationOpen` is never true here.
 *
 * NOT READ: the toolkit portal behind the "India Post Login" link, the designated-centre list, any state toolkit notice, the
 * "Annexure" tool lists (none found), and the Tailor and Fishing Net rows are only partly relevant to toolkit detail.
 */

export const VERIFIED = '2026-12-07';

export const URLS = Object.freeze({
  portal: 'https://pmvishwakarma.gov.in/',
  guidelines: 'https://pmvishwakarma.gov.in/cdn/MiscFiles/eng_v30.0_PM_Vishwakarma_Guidelines_final.pdf',
  pib2026: 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2310717&reg=48&lang=2',
});

export const BENEFIT_TYPES = Object.freeze({
  'e-voucher': 'A voucher worth up to Rs 15,000 that is used at designated centres to buy tools. It is not cash and not a free handed-over kit.',
  service: 'Information, training or a guide rather than money or goods.',
});

const GUIDE_BASIS = 'No publication date printed in the document. The file is named "eng_v30.0_PM_Vishwakarma_Guidelines_final.pdf" and states the scheme runs "up to 2027-28".';
const PAGE_BASIS = 'No publication date printed. The page footer prints "© 2026 PM Vishwakarma. All rights reserved."';

export const fact = (value, sourceUrl, publishedOn, dateBasis, locator, quote) => ({
  value, sourceUrl, publishedOn, dateBasis, locator, quote, lastVerifiedOn: VERIFIED,
});
const guide = (value, locator, quote) => fact(value, URLS.guidelines, null, GUIDE_BASIS, locator, quote);
const portal = (value, locator, quote) => fact(value, URLS.portal, null, PAGE_BASIS, locator, quote);
const pib = (value, locator, quote) => fact(value, URLS.pib2026, '2026-09-16', 'Printed on the page: "Posted On: 16 SEP 2026 11:10AM by PIB Delhi".', locator, quote);

export const SAFETY_WARNINGS = Object.freeze([
  'The toolkit is an e-voucher of up to Rs 15,000 for buying tools at designated centres after skill assessment. It is not cash. Nobody can sell you a "trade toolkit" that guarantees a benefit.',
  'Registration and the toolkit incentive cost nothing. The guidelines say there is no fee for enrolment. Do not pay agents or "kit sellers".',
  'No source read prints the list of tools, the toolkit value or the designated centres for any single trade. Anyone quoting a trade-wise kit list or price as official should be asked for the official document.',
  'Do not share OTPs, passwords or bank PINs. This service does not collect Aadhaar, bank details, OTPs or original documents.',
  'No dated notice of an open registration window was found. Confirm at a Common Service Centre or the scheme helpline; nothing here says registration is open today.',
]);

export const OFFICIAL_LINKS = Object.freeze([
  { url: URLS.portal, purpose: 'PM Vishwakarma portal: eligible trades, benefits, login routes. Not used here as a registration link.' },
  { url: URLS.guidelines, purpose: 'Guidelines for Implementation (PDF): Para 2.3 Table 1 lists the trades with descriptions; Para 3.3 and 6.3 describe the toolkit.' },
  { url: URLS.pib2026, purpose: 'PIB backgrounder of 16 Sep 2026: trade list, toolkit progress to 15 Sep 2026.' },
]);

const programme = { period: 'up to 2027-28 per the guidelines', periodEndsOn: '2028-03-31', continuation: null };

const related = [
  { directory: '#2490', note: 'Eligibility, registration, verification and the toolkit e-voucher rule (Rs 15,000) are in the #2490 records; not repeated here.' },
  { directory: '#2514', note: 'A sibling toolkit-by-trade set for #2514 may exist; this set was built from the official text and was not compared against it.' },
  { directory: '#2492', id: 'pm-vishwakarma-tailor-darzi', note: 'Tailor (Darzi) facts are in the sewing machine records.' },
  { directory: '#2439', id: 'pm-vishwakarma-toolkit', note: 'The general Rs 15,000 toolkit record is in the asset-benefit directory.' },
];

const periodFact = () => guide(
  'The scheme is planned for five years, up to 2027-28.',
  'Para 1.6',
  'PM Vishwakarma will be initially implemented for five years up to 2027-28.',
);

const tradeCommon = {
  scheme: 'PM Vishwakarma',
  kind: 'trade',
  benefitType: 'e-voucher',
  regions: ['central'],
  administeringBody: 'Ministry of Micro, Small and Medium Enterprises, with the Ministry of Skill Development and Entrepreneurship for training',
  geographicCoverage: 'Nationwide',
  programme,
  application: {
    route: 'csc_or_portal_unconfirmed',
    selfRegistration: 'conflicting_sources',
    window: null,
    note: 'The guidelines (Para 5.1.3) allow enrolment through a CSC or self-application on the portal; the PIB backgrounder of 16 Sep 2026 says CSCs only. No dated notice of an open window was found: application window not announced. The toolkit e-voucher goes to a registered beneficiary after skill assessment; there is no separate toolkit application in the sources read.',
  },
  toolkitDetail: {
    voucherRule: 'See the #2490 records (up to Rs 15,000 through e-RUPI or e-vouchers, after skill assessment).',
    contentsForThisTrade: 'not_announced',
    valueForThisTrade: 'not_announced',
    designatedCentres: 'not_announced',
  },
  reviewStatus: 'pending_review',
  version: 1,
  related,
};

/** [id, name, localNames, group, locator, description value, quote] */
const TRADES = [
  ['carpenter', 'Carpenter', 'Suthar, Badhai', 'Wood based', 'Para 2.3 Table 1, row 1',
    'Makes or assembles wooden products, or alters and repairs wooden fixtures, mostly in the traditional or unorganised sector. The official text names no tools.',
    'work with their hands and tools to make/assemble wooden products or alter/repair wooden fixtures'],
  ['boat-maker', 'Boat Maker', '', 'Wood based', 'Para 2.3 Table 1, row 2',
    'Makes, assembles, alters or repairs wooden boats in the unorganised sector. The official text names no tools.',
    'to make, assemble, alter and/or repair wooden boats in the unorganized sector'],
  ['armourer', 'Armourer', '', 'Iron, metal or stone based', 'Para 2.3 Table 1, row 3',
    'Manufactures, repairs or services arms such as swords, shields, knives and helmets using hands and traditional tools.',
    'arms like swords, shields, knives, helmets, etc. using hands and traditional tools'],
  ['blacksmith', 'Blacksmith', 'Lohar; the description also covers coppersmiths and bronzesmiths', 'Iron, metal or stone based', 'Para 2.3 Table 1, row 4',
    'Forges iron, copper, brass or bronze into the required shape and size by heating, bending and hammering. The PIB backgrounder lists this trade as "Metalsmith".',
    'forge metals like iron, copper, brass or bronze to get the required shape and size by heating, bending, hammering'],
  ['hammer-toolkit-maker', 'Hammer and Tool Kit Maker', '', 'Iron, metal or stone based', 'Para 2.3 Table 1, row 5',
    'Forges metals like iron into hammers and tools by heating, bending and hammering. These artisans make tools; the official text does not say they receive a different voucher.',
    'to create hammer and tools in the unorganized sector'],
  ['locksmith', 'Locksmith', '', 'Iron, metal or stone based', 'Para 2.3 Table 1, row 6',
    'Works at small roadside stalls or travels in streets. Uses hands and traditional tools like cutter, hammer, needle and threads to assemble, install and repair locks.',
    'traditional tools like cutter, hammer, needle, threads, etc. in the unorganised sector to assemble, install and repair locks'],
  ['sculptor-stone-breaker', 'Sculptor, Stone Carver and Stone Breaker', 'Moortikar, Shilpi', 'Iron, metal or stone based', 'Para 2.3 Table 1, row 7',
    'Carves, breaks or shapes stones into three-dimensional artworks. The PIB backgrounder lists this as "Sculptor, Stone Breaker".',
    'carve, break or shape stones into three-dimensional artworks in the unorganized sector'],
  ['goldsmith', 'Goldsmith', 'Sonar, Swarnakar; the description also covers silversmiths', 'Gold or silver based', 'Para 2.3 Table 1, row 8',
    'Creates and designs jewellery and ornamental pieces with gold and other precious metals. The official text names no tools.',
    'create and design intricate jewellery and ornamental pieces with gold and other precious metals'],
  ['potter', 'Potter', 'Kumhaar', 'Clay based', 'Para 2.3 Table 1, row 9',
    'Makes pottery by moulding clay on a wheel and baking it in a kiln by traditional methods.',
    'create pottery articles by moulding clay on a wheel and baking them in a kiln using traditional methods'],
  ['cobbler', 'Cobbler, Shoesmith and Footwear Artisan', 'Charmakar', 'Leather based', 'Para 2.3 Table 1, row 10',
    'Works at small roadside stalls or travels in streets. Uses traditional tools like cutter, hammer, needle and threads to manufacture, repair, restore and modify footwear.',
    'hammer, needle, threads, etc. to manufacture, repair, restore and'],
  ['mason', 'Mason', 'Rajmistri', 'Architecture or construction based', 'Para 2.3 Table 1, row 11',
    'Constructs structures using brick or block, does plastering, cement and water-proofing work. The official text names no tools.',
    'constructing structure using brick/block, plastering, cement, water proofing work'],
  ['basket-mat-broom-coir', 'Basket, Mat and Broom Maker, Coir Weaver', '', 'Other', 'Para 2.3 Table 1, row 12',
    'Basket makers weave pliable materials; mat makers and coir weavers weave coir and bamboo; broom makers process grass or coconut bristles using a wooden handle, scissors and a knife.',
    'make brooms by using tools such as wooden handle, scissors, knife, etc.'],
  ['doll-toy-maker', 'Doll and Toy Maker (Traditional)', '', 'Other', 'Para 2.3 Table 1, row 13',
    'Makes dolls and toys using materials such as wool, threads, cotton and wood. The official text names no tools.',
    'make Dolls and Toys by using materials such as wool, threads, cotton, wood, etc.'],
  ['barber', 'Barber', 'Naai', 'Other', 'Para 2.3 Table 1, row 14',
    'Uses scissors, blades, combs and shaving creams to provide grooming services, mainly hair cutting and shaving.',
    'using scissors, blades, combs, shaving creams, etc. to provide grooming services to people'],
  ['garland-maker', 'Garland Maker', 'Malakaar', 'Other', 'Para 2.3 Table 1, row 15',
    'Creates decorative garlands from flowers, leaves or other materials for rituals and cultural or ceremonial occasions. The official text names no tools.',
    'create decorative garlands made of flowers, leaves, or other materials'],
  ['washerman', 'Washerman', 'Dhobi', 'Other', 'Para 2.3 Table 1, row 16',
    'Provides washing and ironing services, mainly with manual washing techniques, local soaps, the wooden stick "thapi" and coal-based irons.',
    "local soaps, wooden stick `thapi' and coal-based irons"],
  ['fishing-net-maker', 'Fishing Net Maker', '', 'Other', 'Para 2.3 Table 1, row 18',
    'Crafts fishing nets from ropes, twines or threads using traditional techniques or modern machinery, weaving and knotting them into specific designs and sizes.',
    'to craft fishing nets using various materials like ropes, twines, or threads'],
];

const tradeRecords = TRADES.map(([id, name, localNames, group, locator, value, quote]) => ({
  ...tradeCommon,
  id: `pmv-trade-${id}`,
  name: `PM Vishwakarma trade: ${name}`,
  trade: name,
  localNames: localNames || null,
  tradeGroup: group,
  facts: {
    programmePeriod: periodFact(),
    officialDescription: guide(value, locator, quote),
  },
  history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the Guidelines for Implementation, Table 1.' }],
}));

const tradeRecordsWithPib = tradeRecords.map((r) => {
  if (r.id === 'pmv-trade-blacksmith') {
    return { ...r, facts: { ...r.facts, pibListing: pib('The PIB backgrounder of 16 Sep 2026 lists the metal-forging trade as "Metalsmith" in its list of trades.', 'Section "Trades Covered under PM Vishwakarma"', 'Armourer Metalsmith Hammer and Tool Kit Maker Locksmith') } };
  }
  if (r.id === 'pmv-trade-sculptor-stone-breaker') {
    return { ...r, facts: { ...r.facts, pibListing: pib('The PIB backgrounder lists the trade as "Sculptor, Stone Breaker".', 'Section "Trades Covered under PM Vishwakarma"', 'Goldsmith Potter Sculptor, Stone Breaker Cobbler / Shoesmith / Footwear Artisan') } };
  }
  return r;
});

export const TOOLKIT_SUPPORT_RECORD = {
  ...tradeCommon,
  id: 'pmv-toolkit-trade-support-and-gaps',
  kind: 'cross_trade',
  name: 'PM Vishwakarma: what supports toolkit use for every trade, and what is not published per trade',
  benefitType: 'service',
  trade: null,
  localNames: null,
  tradeGroup: null,
  facts: {
    programmePeriod: periodFact(),
    suitableForOccupation: guide(
      'The e-voucher is for buying improved tools suitable for the occupation the beneficiary practises. That is the only trade-specific wording about the toolkit in the guidelines; no tool list is given.',
      'Para 6.3',
      'improved tools suitable for the occupation practiced by the Vishwakarma',
    ),
    trainingCustomised: guide(
      'The Basic Training programme was developed as customised training for each trade or type of Vishwakarma, and toolkits.',
      'Para 3.2.1.3',
      'customized training programme for each trade/ type of Vishwakarmas, and toolkits',
    ),
    digitalGuide: guide(
      'A digital guide and short video tutorials are provided to help Vishwakarmas handle the modern tools in their trades.',
      'Para 3.3 (ii)',
      'A digital guide and short video tutorials will be provided to Vishwakarmas',
    ),
    printedManuals: guide(
      'Basic training comes with manuals on toolkits in printed, electronic and audio-visual form.',
      'Para 3.2.1.4',
      'manuals on toolkits, in printed, electronic and audio-visual form will be provided',
    ),
    advancedVideoManuals: guide(
      'Advanced Training beneficiaries get video manuals on toolkits. Advanced Training is open only after Basic Training.',
      'Para 3.2.2.2',
      'Video manuals on toolkits will be provided to the beneficiaries.',
    ),
    supplyChannels: guide(
      'The Department of Consumer Affairs is to help enlist and operate credible supply channels or agencies for modern toolkits. No list of such agencies was found.',
      'Para 9.5',
      'credible supply channels/agencies for modern toolkits',
    ),
    tradeListMayChange: guide(
      'The list of trades may be updated and modified by the National Steering Committee with the approval of the Minister for MSME. A trade not in the 18 listed is not covered unless the list changes.',
      'Para 2.3, note under Table 1',
      'The list of trades may be updated and modified by the National Steering Committee',
    ),
    progressPib: pib(
      'As of 15 September 2026, more than 18.16 lakh artisans had received toolkits.',
      'Section "Skill Upgradation and Toolkit Support"',
      'and more than 18.16 lakh had received toolkits',
    ),
    progressPortal: portal(
      'The portal home page shows 19,05,034 applicants who have received a modern toolkit. The page prints no date for this figure.',
      'Key indicators block',
      '19,05,034 No. Of Applicants Successfully Received Modern Toolkit',
    ),
    toolkitLoginLink: portal(
      'The portal Login menu lists an "India Post Login". On the home page its link points to the host pmvtoolkit.udyamimitra.in. No page read says what this login does or who uses it, so it is not treated as a beneficiary route.',
      'Login menu',
      'India Post Login',
    ),
  },
  history: [{ version: 1, at: VERIFIED, summary: 'Initial cross-trade record from the guidelines, portal and PIB backgrounder.' }],
};

export const PM_VISHWAKARMA_TRADE_RECORDS = [...tradeRecordsWithPib, TOOLKIT_SUPPORT_RECORD];
