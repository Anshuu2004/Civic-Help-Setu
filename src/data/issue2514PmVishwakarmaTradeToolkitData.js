/**
 * @file issue2514PmVishwakarmaTradeToolkitData.js
 * @description Per-trade PM Vishwakarma toolkit records: the 18 notified trades with the tools each trade's official toolkit
 * booklet lists, the advanced tools where the booklet text gives them, and what was not found (#2514).
 *
 * Every fact is { value, sourceUrl, publishedOn, dateBasis, locator, quote, lastVerifiedOn }. Facts were read on 2026-12-07 from
 * the PM Vishwakarma "Guidelines for Implementation" PDF (Para 2.3, Table 1, for each trade's description), the per-trade
 * "Toolkit Booklet" PDFs on pmvishwakarma.gov.in (Table of Contents and Annexure II "Advance Tool List"), the portal home page,
 * the MSME dashboard e-voucher table, and PIB documents. `publishedOn: null` means no publication date is printed; the booklets
 * print a copyright year of 2023 and nothing more precise. `quote` is a short verbatim phrase (25 words or fewer) taken from
 * text extracted from the PDF (a few extracted words lose letters; quotes avoid those) and machine-checked against it. Each tool
 * name in `toolkit` was machine-checked against its booklet text, ignoring letters the extraction drops.
 *
 * Booklets were found for 15 of the 18 trades by trying the trade name in the portal's file path. NOT FOUND (no booklet at any
 * spelling tried): Mason (Rajmistri), Hammer and Tool Kit Maker, Doll and Toy Maker. Those records say so and list no tools. The
 * Stone Breaker shares a guideline row with the Sculptor and only the Sculptor booklet was found. The Annexure II lists of the
 * Armourer, Blacksmith, Cobbler, Coir Weaver, Locksmith and Barber booklets are not in the extracted text (images), so no
 * advanced tools are listed for them. The Boat Maker booklet's advanced list repeats the Carpenter list word for word; that is
 * shown, not corrected.
 *
 * The toolkit is an e-voucher up to Rs 15,000 used at designated centres to buy improved tools. The booklets say "The actual make
 * of the tool provided to you may slightly vary than what is shown in the booklet", so a listed tool is a guide, not a guarantee of
 * a brand or model. No list of designated centres was found, and no source read says which tools an e-voucher must or may buy.
 * The general toolkit record is in the #2439 directory and the tailor trade facts are in #2492; they are cross-referenced.
 * All records are `pending_review`. No application window is recorded.
 */

import { BENEFIT_TYPES } from './issue2492SewingMachineAssistanceData.js';

export { BENEFIT_TYPES };

export const VERIFIED = '2026-12-07';

export const URLS = Object.freeze({
  guidelines: 'https://pmvishwakarma.gov.in/cdn/MiscFiles/eng_v30.0_PM_Vishwakarma_Guidelines_final.pdf',
  portal: 'https://pmvishwakarma.gov.in/',
  dashboard: 'https://dashboard.msme.gov.in/pmv_details.aspx?stid=4',
  pib2026: 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2310717&reg=48&lang=2',
  pib2025: 'https://static.pib.gov.in/WriteReadData/specificdocs/documents/2025/sep/doc2025916638501.pdf',
  booklets: 'https://www.pmvishwakarma.gov.in/CDN/MiscFiles/',
});

const fact = (value, sourceUrl, publishedOn, dateBasis, locator, quote) => ({
  value, sourceUrl, publishedOn, dateBasis, locator, quote, lastVerifiedOn: VERIFIED,
});
const guide = (value, locator, quote) => fact(value, URLS.guidelines, null,
  'No publication date printed in the document. The file is named "eng_v30.0_PM_Vishwakarma_Guidelines_final.pdf" and states the scheme runs "up to 2027-28".', locator, quote);
const booklet = (name, value, locator, quote) => fact(value, `${URLS.booklets}${name.replace(/ /g, '%20')}_ToolKit%20Booklet_English.pdf`, null,
  'No publication date printed. The booklet prints a copyright year of 2023 under a Creative Commons licence.', locator, quote);

export const SAFETY_WARNINGS = Object.freeze([
  'A toolkit listed here is a guide to what the official booklet describes. The toolkit incentive is an e-voucher of up to Rs 15,000 used at designated centres, not cash and not a kit that is handed over free. The booklets say the make of a tool may vary from the picture.',
  'No one can sell you a PM Vishwakarma toolkit or "release" an e-voucher. Registration has no fee. Do not pay agents or shopkeepers who promise a toolkit or ask you to share your voucher details.',
  'No source read lists the designated centres or the tools an e-voucher must or may buy. Do not rely on a shop that says it is approved; ask at the District Industries Centre or on the toll-free helpline.',
  'Do not share OTPs, passwords or bank PINs. This service does not collect Aadhaar, bank details, OTPs or original documents.',
  'Nothing here says registration is open. No dated notice of an application window was found. Confirm at a Common Service Centre.',
]);

export const OFFICIAL_LINKS = Object.freeze([
  { url: URLS.portal, purpose: 'PM Vishwakarma portal: scheme information and login routes. Not used here as a registration link.', httpStatusOn20261207: 200 },
  { url: URLS.guidelines, purpose: 'Guidelines for Implementation (PDF): trade descriptions in Para 2.3, Table 1.', httpStatusOn20261207: 200 },
  { url: 'https://www.pmvishwakarma.gov.in/CDN/MiscFiles/Goldsmith_ToolKit%20Booklet_English.pdf', purpose: 'Example trade toolkit booklet (Goldsmith). The other booklets follow the same path with the trade name.', httpStatusOn20261207: 200 },
  { url: URLS.dashboard, purpose: 'MSME dashboard: state-wise, trade-wise count of e-vouchers issued (a statistics table, not an application page).', httpStatusOn20261207: 200 },
]);

const related = [
  { directory: '#2439', id: 'pm-vishwakarma-toolkit', note: 'The general toolkit record (Rs 15,000 incentive) is in the asset-benefit directory; this guide adds the tools per trade.' },
  { directory: '#2492', id: 'pm-vishwakarma-tailor-darzi', note: 'Tailor-trade toolkit e-voucher, training and registration facts are in the sewing machine records.' },
];

const common = {
  kind: 'trade_toolkit',
  scheme: 'PM Vishwakarma',
  benefitType: 'e-voucher',
  regions: ['central'],
  audiences: ['artisan'],
  administeringBody: 'Ministry of Micro, Small and Medium Enterprises (nodal), with the Ministry of Skill Development and Entrepreneurship and the Department of Financial Services',
  geographicCoverage: 'Nationwide',
  programme: { period: 'up to 2027-28 per the guidelines', statusKnownOn: '2026-09-16', historical: false },
  reviewStatus: 'pending_review',
  version: 1,
  related,
};

export const TRADE_TOOLKIT_RECORDS = [
  {
    ...common,
    id: 'trade-toolkit-carpenter',
    name: 'Carpenter (Suthar/Badhai): toolkit tools',
    trade: 'Carpenter (Suthar/Badhai)',
    tradeCategory: 'Wood based',
    guidelineRow: 1,
    toolkit: {
      listStatus: 'booklet_found',
      booklets: [
        {
          key: 'tools',
          label: 'Carpenter',
          url: `${URLS.booklets}Carpenter_ToolKit%20Booklet_English.pdf`,
          chapterTools: ['Hand Cutter', 'Hand Router/Trimmer', 'Drill Machine', 'Hand Planer', 'Hand Grinder', 'Extension Power Cable', 'Safety Glasses', 'Safety Gloves', 'Safety Shoes', 'Ear Plug'],
          advancedTools: ['Combi Planner', 'Miter Saw', 'Dust Collector', 'Sanding Machine', 'Air Band Nailer', 'Compressor'],
          advancedToolsNote: null,
        },
      ],
    },
    application: {
      route: 'registered_beneficiaries_only',
      selfRegistration: 'not_applicable',
      window: null,
      note: 'The toolkit incentive is given to a registered beneficiary after skill assessment; there is no separate toolkit application in the sources read. The booklet tool lists are a guide, and the designated centres where the e-voucher is used were not found: applications window not announced.',
    },
    facts: {
      trade: guide(
        'Self-employed artisans who work with hands and tools to make or assemble wooden products, or alter and repair wooden fixtures.',
        'Para 2.3, Table 1, row 1',
        'make/assemble wooden products or alter/repair wooden fixtures',
      ),
      tools: booklet(
        'Carpenter',
        'The Carpenter toolkit booklet lists these tools in Chapter 2: Hand Cutter; Hand Router/Trimmer; Drill Machine; Hand Planer; Hand Grinder; Extension Power Cable; Safety Glasses; Safety Gloves; Safety Shoes; Ear Plug.',
        'Table of Contents, Chapter 2',
        '2.1. Hand Cutter 8 2.2. Hand Router/Trimmer 2.3. Drill Machine 9 2.4. Hand Planer 2.5. Hand Grinder 12 2.6. Extension Power Cable 13 2.7. Safety',
      ),
      advancedTools: booklet(
        'Carpenter',
        'The Carpenter booklet Annexure II Advance Tool List names: Combi Planner; Miter Saw; Dust Collector; Sanding Machine; Air Band Nailer; Compressor.',
        'Annexure II, Advance Tool List',
        '1 Combi Planner 2 Miter Saw 3 Dust Collector 4 Sanding Machine 5 Air Band Nailer 44 6 Compressor',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the guidelines and the trade toolkit booklet.' }],
  },
  {
    ...common,
    id: 'trade-toolkit-boat-maker',
    name: 'Boat Maker: toolkit tools',
    trade: 'Boat Maker',
    tradeCategory: 'Wood based',
    guidelineRow: 2,
    toolkit: {
      listStatus: 'booklet_found',
      booklets: [
        {
          key: 'tools',
          label: 'Boat Maker',
          url: `${URLS.booklets}Boat%20Maker_ToolKit%20Booklet_English.pdf`,
          chapterTools: ['Hand Cutter', 'Hand Grinder', 'Drill Machine', 'F-Clamp', 'Extension Power Cable', 'Ear Plug', 'Safety Glasses', 'Safety Gloves', 'Safety Shoes'],
          advancedTools: ['Combi Planner', 'Miter Saw', 'Dust Collector', 'Sanding Machine', 'Air Band Nailer', 'Compressor'],
          advancedToolsNote: null,
        },
      ],
    },
    application: {
      route: 'registered_beneficiaries_only',
      selfRegistration: 'not_applicable',
      window: null,
      note: 'The toolkit incentive is given to a registered beneficiary after skill assessment; there is no separate toolkit application in the sources read. The booklet tool lists are a guide, and the designated centres where the e-voucher is used were not found: applications window not announced.',
    },
    facts: {
      trade: guide(
        'Self-employed artisans who make, assemble, alter or repair wooden boats.',
        'Para 2.3, Table 1, row 2',
        'make, assemble, alter and/or repair wooden boats in the unorganized sector',
      ),
      tools: booklet(
        'Boat Maker',
        'The Boat Maker toolkit booklet lists these tools in Chapter 2: Hand Cutter; Hand Grinder; Drill Machine; F-Clamp; Extension Power Cable; Ear Plug; Safety Glasses; Safety Gloves; Safety Shoes.',
        'Table of Contents, Chapter 2',
        '2.1. Hand Cutter 8 2.2. Hand Grinder 12 2.3. Drill Machine 16 2.4. F-Clamp 21 2.5. Extension Power Cable 24 2.6. Ear Plug 27 2.7.',
      ),
      advancedTools: booklet(
        'Boat Maker',
        'The Boat Maker booklet Annexure II Advance Tool List names: Combi Planner; Miter Saw; Dust Collector; Sanding Machine; Air Band Nailer; Compressor. This list is word for word the Carpenter booklet list.',
        'Annexure II, Advance Tool List',
        '1 Combi Planner 2 Miter Saw 3 Dust Collector 4 Sanding Machine 5 Air Band Nailer 6 Compressor 41',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the guidelines and the trade toolkit booklet.' }],
  },
  {
    ...common,
    id: 'trade-toolkit-armourer',
    name: 'Armourer: toolkit tools',
    trade: 'Armourer',
    tradeCategory: 'Iron, metal and stone based',
    guidelineRow: 3,
    toolkit: {
      listStatus: 'booklet_found',
      booklets: [
        {
          key: 'tools',
          label: 'Armourer',
          url: `${URLS.booklets}Armourer_ToolKit%20Booklet_English.pdf`,
          chapterTools: ['Hand Lever Shearing', 'Oxy-Gas Cutting Torch', 'Angle Grinder', 'Digital Vernier Caliper', 'Safety Equipment'],
          advancedTools: null,
          advancedToolsNote: 'The Annexure II Advance Tool List is not in the extracted text of this booklet (image only), so no advanced tools are listed.',
        },
      ],
    },
    application: {
      route: 'registered_beneficiaries_only',
      selfRegistration: 'not_applicable',
      window: null,
      note: 'The toolkit incentive is given to a registered beneficiary after skill assessment; there is no separate toolkit application in the sources read. The booklet tool lists are a guide, and the designated centres where the e-voucher is used were not found: applications window not announced.',
    },
    facts: {
      trade: guide(
        'Self-employed artisans who make, repair or service arms such as swords, shields, knives and helmets with hands and traditional tools.',
        'Para 2.3, Table 1, row 3',
        'manufacture, repair or service various types of arms like swords, shields, knives, helmets, etc.',
      ),
      tools: booklet(
        'Armourer',
        'The Armourer toolkit booklet lists these tools in Chapter 2: Hand Lever Shearing; Oxy-Gas Cutting Torch; Angle Grinder; Digital Vernier Caliper; Safety Equipment.',
        'Table of Contents, Chapter 2',
        '2.1 Hand Lever Shearing 10 2.2 Oxy-Gas Cutting Torch 13 2.3 Angle Grinder 16 2.4 Digital Vernier Caliper 20 2.5 Safety Equipment 24 24 3',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the guidelines and the trade toolkit booklet.' }],
  },
  {
    ...common,
    id: 'trade-toolkit-blacksmith',
    name: 'Blacksmith (Lohar): toolkit tools',
    trade: 'Blacksmith (Lohar)',
    tradeCategory: 'Iron, metal and stone based',
    guidelineRow: 4,
    toolkit: {
      listStatus: 'booklet_found',
      booklets: [
        {
          key: 'tools',
          label: 'Blacksmith',
          url: `${URLS.booklets}Blacksmith_ToolKit%20Booklet_English.pdf`,
          chapterTools: ['Gas Furnace', 'Blower', 'Angle Grinder', 'Safety Equipment'],
          advancedTools: null,
          advancedToolsNote: 'The Annexure II Advance Tool List is not in the extracted text of this booklet (image only), so no advanced tools are listed.',
        },
      ],
    },
    application: {
      route: 'registered_beneficiaries_only',
      selfRegistration: 'not_applicable',
      window: null,
      note: 'The toolkit incentive is given to a registered beneficiary after skill assessment; there is no separate toolkit application in the sources read. The booklet tool lists are a guide, and the designated centres where the e-voucher is used were not found: applications window not announced.',
    },
    facts: {
      trade: guide(
        'Self-employed blacksmiths, coppersmiths and bronzesmiths who forge iron, copper, brass or bronze by heating, bending and hammering.',
        'Para 2.3, Table 1, row 4',
        'forge metals like iron, copper, brass or bronze to get the required shape',
      ),
      tools: booklet(
        'Blacksmith',
        'The Blacksmith toolkit booklet lists these tools in Chapter 2: Gas Furnace; Blower; Angle Grinder; Safety Equipment.',
        'Table of Contents, Chapter 2',
        '2.1 Gas Furnace 16 20 2.2 Blower 20 21 2.3 Angle Grinder 21 2.4 Safety Equipment 3 Annexure I QR Codes 4 Annexure II Advance',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the guidelines and the trade toolkit booklet.' }],
  },
  {
    ...common,
    id: 'trade-toolkit-hammer-tool-kit-maker',
    name: 'Hammer and Tool Kit Maker: toolkit tools',
    trade: 'Hammer and Tool Kit Maker',
    tradeCategory: 'Iron, metal and stone based',
    guidelineRow: 5,
    toolkit: { listStatus: 'booklet_not_found', booklets: [] },
    application: {
      route: 'registered_beneficiaries_only',
      selfRegistration: 'not_applicable',
      window: null,
      note: 'No toolkit booklet was found for this trade at the portal path used by the other trades (the trade name was tried in several spellings). A booklet may exist under a name not tried; check the portal Knowledge Centre. The Rs 15,000 e-voucher rule is the same for every trade: applications window not announced.',
    },
    facts: {
      trade: guide(
        'Self-employed artisans who forge iron by heating, bending and hammering to make hammers and tools.',
        'Para 2.3, Table 1, row 5',
        'forge metals like iron to get the required shape and size by heating, bending, hammering, etc. to create hammer and tools',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the guidelines; no booklet found.' }],
  },
  {
    ...common,
    id: 'trade-toolkit-locksmith',
    name: 'Locksmith: toolkit tools',
    trade: 'Locksmith',
    tradeCategory: 'Iron, metal and stone based',
    guidelineRow: 6,
    toolkit: {
      listStatus: 'booklet_found',
      booklets: [
        {
          key: 'tools',
          label: 'Locksmith',
          url: `${URLS.booklets}Locksmith_ToolKit%20Booklet_English.pdf`,
          chapterTools: ['Air Hydraulic Rivetter', 'Key Cutting Machine', 'Safety Equipment'],
          advancedTools: null,
          advancedToolsNote: 'The Annexure II Advance Tool List is not in the extracted text of this booklet (image only), so no advanced tools are listed.',
        },
      ],
    },
    application: {
      route: 'registered_beneficiaries_only',
      selfRegistration: 'not_applicable',
      window: null,
      note: 'The toolkit incentive is given to a registered beneficiary after skill assessment; there is no separate toolkit application in the sources read. The booklet tool lists are a guide, and the designated centres where the e-voucher is used were not found: applications window not announced.',
    },
    facts: {
      trade: guide(
        'Self-employed artisans, often at roadside stalls, who assemble, install and repair locks.',
        'Para 2.3, Table 1, row 6',
        'assemble, install and repair locks',
      ),
      tools: booklet(
        'Locksmith',
        'The Locksmith toolkit booklet lists these tools in Chapter 2: Air Hydraulic Rivetter; Key Cutting Machine; Safety Equipment.',
        'Table of Contents, Chapter 2',
        '2.1 Air Hydraulic Rivetter 11 2.2 Key Cutting Machine 14 2.3 Safety Equipment 18 18 3 Annexure I 19 QR Code 19 3 Annexure II',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the guidelines and the trade toolkit booklet.' }],
  },
  {
    ...common,
    id: 'trade-toolkit-sculptor-stone-breaker',
    name: 'Sculptor (Moortikar, stone carver), Stone Breaker: toolkit tools',
    trade: 'Sculptor (Moortikar, stone carver), Stone Breaker',
    tradeCategory: 'Iron, metal and stone based',
    guidelineRow: 7,
    toolkit: {
      listStatus: 'booklet_found',
      booklets: [
        {
          key: 'tools',
          label: 'Sculptor (Moortikar)',
          url: `${URLS.booklets}Sculptor_ToolKit%20Booklet_English.pdf`,
          chapterTools: ['Electric Stone Polisher', 'Paint Spray Gun', 'Electric Stone/Marble Cutter', 'Electric Stone Carving Set', 'Stone Polisher Machine'],
          advancedTools: ['Power Stone Carving Set', 'Stone Polisher Machine'],
          advancedToolsNote: null,
        },
      ],
    },
    application: {
      route: 'registered_beneficiaries_only',
      selfRegistration: 'not_applicable',
      window: null,
      note: 'The toolkit incentive is given to a registered beneficiary after skill assessment; there is no separate toolkit application in the sources read. The booklet tool lists are a guide, and the designated centres where the e-voucher is used were not found: applications window not announced.',
    },
    facts: {
      trade: guide(
        'Self-employed sculptors (Shilpis or Moortikars) who carve, break or shape stones into three-dimensional artworks. The Stone Breaker is listed in the same row; the only booklet found is titled Sculptor.',
        'Para 2.3, Table 1, row 7',
        'carve, break or shape stones into three-dimensional artworks in the unorganized sector',
      ),
      tools: booklet(
        'Sculptor',
        'The Sculptor (Moortikar) toolkit booklet lists these tools in Chapter 2: Electric Stone Polisher; Paint Spray Gun; Electric Stone/Marble Cutter; Electric Stone Carving Set; Stone Polisher Machine.',
        'Table of Contents, Chapter 2',
        '2.1 Electric Stone Polisher 11 15 2.2 Paint Spray Gun 19 22 2.3 Electric Stone/ Marble Cutter 27 2.4 Electric Stone Carving Set 27 2.5',
      ),
      advancedTools: booklet(
        'Sculptor',
        'The Sculptor (Moortikar) booklet Annexure II Advance Tool List names: Power Stone Carving Set; Stone Polisher Machine.',
        'Annexure II, Advance Tool List',
        '1. Power Stone Carving Set 2. Stone Polisher',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the guidelines and the trade toolkit booklet.' }],
  },
  {
    ...common,
    id: 'trade-toolkit-goldsmith',
    name: 'Goldsmith (Sonar): toolkit tools',
    trade: 'Goldsmith (Sonar)',
    tradeCategory: 'Gold and silver based',
    guidelineRow: 8,
    toolkit: {
      listStatus: 'booklet_found',
      booklets: [
        {
          key: 'tools',
          label: 'Goldsmith (Sunar)',
          url: `${URLS.booklets}Goldsmith_ToolKit%20Booklet_English.pdf`,
          chapterTools: ['Dapping Block with Punches', 'Grooving / Forming Block', 'Digital Vernier Caliper', 'Digital Weighing Balance', 'Gas Micro Torch with Refilling Cylinder', 'Micro-Motor with accessories', 'Jeweller\'s Needle File Set', 'Ceramic Solder Plate', 'Protective Goggle & Face Mask', 'Jeweller\'s Saw', 'Heavy Duty Cutter'],
          advancedTools: ['Dapping Block with Punches', 'Grooving / Forming Block', 'Digital Vernier Caliper', 'Digital Weighing Balance', 'Gas Micro Torch with Refilling Cylinder', 'Micro-Motor with Accessories', 'Jeweller\'s Needle File Set', 'Ceramic Solder Plate', 'Protective Goggle & Face Mask', 'Jeweller\'s Saw', 'Heavy Duty Cutter'],
          advancedToolsNote: null,
        },
      ],
    },
    application: {
      route: 'registered_beneficiaries_only',
      selfRegistration: 'not_applicable',
      window: null,
      note: 'The toolkit incentive is given to a registered beneficiary after skill assessment; there is no separate toolkit application in the sources read. The booklet tool lists are a guide, and the designated centres where the e-voucher is used were not found: applications window not announced.',
    },
    facts: {
      trade: guide(
        'Self-employed goldsmiths, silversmiths and swarnakars who create and design jewellery and ornamental pieces with gold and other precious metals.',
        'Para 2.3, Table 1, row 8',
        'create and design intricate jewellery and ornamental pieces with gold and other precious metals',
      ),
      tools: booklet(
        'Goldsmith',
        'The Goldsmith (Sunar) toolkit booklet lists these tools in Chapter 2: Dapping Block with Punches; Grooving / Forming Block; Digital Vernier Caliper; Digital Weighing Balance; Gas Micro Torch with Refilling Cylinder; Micro-Motor with accessories; Jeweller\'s Needle File Set; Ceramic Solder Plate; Protective Goggle & Face Mask; Jeweller\'s Saw; Heavy Duty Cutter.',
        'Table of Contents, Chapter 2',
        '2.1 Dapping Block with Punches 07 2.2 Grooving / Forming Block 10 2.3 Digital Vernier Caliper 13 2.4 Digital Weighing Balance 16 2.5 Gas Micro',
      ),
      advancedTools: booklet(
        'Goldsmith',
        'The Goldsmith (Sunar) booklet Annexure II Advance Tool List names: Dapping Block with Punches; Grooving / Forming Block; Digital Vernier Caliper; Digital Weighing Balance; Gas Micro Torch with Refilling Cylinder; Micro-Motor with Accessories; Jeweller\'s Needle File Set; Ceramic Solder Plate; Protective Goggle & Face Mask; Jeweller\'s Saw; Heavy Duty Cutter.',
        'Annexure II, Advance Tool List',
        '1. Dapping Block with Punches 2. Grooving / Forming Block 3. Digital Vernier Caliper 4. Digital Weighing Balance 5. Gas Micro Torch with Refilling Cylinder',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the guidelines and the trade toolkit booklet.' }],
  },
  {
    ...common,
    id: 'trade-toolkit-potter',
    name: 'Potter (Kumhaar): toolkit tools',
    trade: 'Potter (Kumhaar)',
    tradeCategory: 'Clay based',
    guidelineRow: 9,
    toolkit: {
      listStatus: 'booklet_found',
      booklets: [
        {
          key: 'tools',
          label: 'Potter (Kumhar)',
          url: `${URLS.booklets}Potter_ToolKit%20Booklet_English.pdf`,
          chapterTools: ['Electric Potter Wheel', 'Pug Mill', 'Gas Kiln', 'Clay Modeling/Cutting/Painting Tools'],
          advancedTools: ['Pug Mill', 'Gas Kiln'],
          advancedToolsNote: null,
        },
      ],
    },
    application: {
      route: 'registered_beneficiaries_only',
      selfRegistration: 'not_applicable',
      window: null,
      note: 'The toolkit incentive is given to a registered beneficiary after skill assessment; there is no separate toolkit application in the sources read. The booklet tool lists are a guide, and the designated centres where the e-voucher is used were not found: applications window not announced.',
    },
    facts: {
      trade: guide(
        'Self-employed potters who make pottery articles by moulding clay on a wheel and baking them in a kiln.',
        'Para 2.3, Table 1, row 9',
        'create pottery articles by moulding clay on a wheel and baking them in a kiln',
      ),
      tools: booklet(
        'Potter',
        'The Potter (Kumhar) toolkit booklet lists these tools in Chapter 2: Electric Potter Wheel; Pug Mill; Gas Kiln; Clay Modeling/Cutting/Painting Tools.',
        'Table of Contents, Chapter 2',
        '2.1 Electric Potter Wheel 08 2.2 Pug Mill 12 2.3 Gas Kiln 16 2.4 Clay Modeling/Cutting/Painting Tools 20 3 Annexure I 25 QR Code 25',
      ),
      advancedTools: booklet(
        'Potter',
        'The Potter (Kumhar) booklet Annexure II Advance Tool List names: Pug Mill; Gas Kiln.',
        'Annexure II, Advance Tool List',
        '1. Pug Mill 2. Gas Kiln',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the guidelines and the trade toolkit booklet.' }],
  },
  {
    ...common,
    id: 'trade-toolkit-cobbler',
    name: 'Cobbler (Charmakar)/Shoesmith/Footwear Artisan: toolkit tools',
    trade: 'Cobbler (Charmakar)/Shoesmith/Footwear Artisan',
    tradeCategory: 'Leather based',
    guidelineRow: 10,
    toolkit: {
      listStatus: 'booklet_found',
      booklets: [
        {
          key: 'tools',
          label: 'Cobbler (Charmakar)',
          url: `${URLS.booklets}Cobbler_ToolKit%20Booklet_English.pdf`,
          chapterTools: ['Electric Shoe Polishing Kit', 'Hand Operated Punching & Riveting Kit', 'Hot Air Blower', 'Cutting Mat', 'Stackable Material Organizer'],
          advancedTools: null,
          advancedToolsNote: 'The Annexure II Advance Tool List is not in the extracted text of this booklet (image only), so no advanced tools are listed.',
        },
      ],
    },
    application: {
      route: 'registered_beneficiaries_only',
      selfRegistration: 'not_applicable',
      window: null,
      note: 'The toolkit incentive is given to a registered beneficiary after skill assessment; there is no separate toolkit application in the sources read. The booklet tool lists are a guide, and the designated centres where the e-voucher is used were not found: applications window not announced.',
    },
    facts: {
      trade: guide(
        'Self-employed artisans, often at roadside stalls, who make, repair, restore and modify footwear.',
        'Para 2.3, Table 1, row 10',
        'manufacture, repair, restore and modify footwear',
      ),
      tools: booklet(
        'Cobbler',
        'The Cobbler (Charmakar) toolkit booklet lists these tools in Chapter 2: Electric Shoe Polishing Kit; Hand Operated Punching & Riveting Kit; Hot Air Blower; Cutting Mat; Stackable Material Organizer.',
        'Table of Contents, Chapter 2',
        '2.1 Electric Shoe Polishing Kit 21 2.2 Hand Operated Punching & Riveting Kit 25 2.3 Hot Air Blower 25 2.4 Cutting Mat 2.5 Stackable Material',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the guidelines and the trade toolkit booklet.' }],
  },
  {
    ...common,
    id: 'trade-toolkit-mason',
    name: 'Mason (Rajmistri): toolkit tools',
    trade: 'Mason (Rajmistri)',
    tradeCategory: 'Architecture and construction based',
    guidelineRow: 11,
    toolkit: { listStatus: 'booklet_not_found', booklets: [] },
    application: {
      route: 'registered_beneficiaries_only',
      selfRegistration: 'not_applicable',
      window: null,
      note: 'No toolkit booklet was found for this trade at the portal path used by the other trades (the trade name was tried in several spellings). A booklet may exist under a name not tried; check the portal Knowledge Centre. The Rs 15,000 e-voucher rule is the same for every trade: applications window not announced.',
    },
    facts: {
      trade: guide(
        'Artisans who build with brick or block, plaster, and do cement and waterproofing work. Also known as Rajmistri.',
        'Para 2.3, Table 1, row 11',
        'constructing structure using brick/block, plastering, cement, water proofing work, etc.',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the guidelines; no booklet found.' }],
  },
  {
    ...common,
    id: 'trade-toolkit-basket-mat-broom-coir',
    name: 'Basket/Mat/Broom Maker/Coir Weaver: toolkit tools',
    trade: 'Basket/Mat/Broom Maker/Coir Weaver',
    tradeCategory: 'Others',
    guidelineRow: 12,
    toolkit: {
      listStatus: 'booklet_found',
      booklets: [
        {
          key: 'basket',
          label: 'Basket Maker',
          url: `${URLS.booklets}Basket%20Maker_ToolKit%20Booklet_English.pdf`,
          chapterTools: ['Jet Saw', 'Bamboo Grinder', 'Hammer and Chisel', 'Bamboo Thin Sliver Machine'],
          advancedTools: ['Bamboo Thin Sliver Machine'],
          advancedToolsNote: null,
        },
        {
          key: 'mat',
          label: 'Mat Maker',
          url: `${URLS.booklets}Mat%20Weaver_ToolKit%20Booklet_English.pdf`,
          chapterTools: ['Bamboo Splitter', 'Electric Planer', 'Normal Sewing Machines', 'Heavy-duty Cutters', 'Permanent Fabric Dye', 'Bamboo Thin Sliver Machine'],
          advancedTools: ['Bamboo Thin Sliver Machine'],
          advancedToolsNote: null,
        },
        {
          key: 'broom',
          label: 'Broom Maker',
          url: `${URLS.booklets}Broom%20Maker_ToolKit%20Booklet_English.pdf`,
          chapterTools: ['Broom Assembling Machine', 'Broom Splinter', 'Sealer for Packaging', 'Broom Pipes', 'Stick Making Electric Machine', 'Grass for broom'],
          advancedTools: ['Stick Making Electric Machine', 'Grass for broom'],
          advancedToolsNote: null,
        },
        {
          key: 'coir',
          label: 'Coir Weaver',
          url: `${URLS.booklets}Coir%20Weaver_ToolKit%20Booklet_English.pdf`,
          chapterTools: ['Grade I Mixed White Coir Fibre', 'Spinning Machine', 'Two-Ply Yarn Spinning Machine', 'Coir Mat Frame', 'Professional Pliers, Aluminium Wires, Heavy Duty Scissors', 'Yarn Spool Rewinding Machine'],
          advancedTools: null,
          advancedToolsNote: 'The Annexure II Advance Tool List is not in the extracted text of this booklet (image only), so no advanced tools are listed.',
        },
      ],
    },
    application: {
      route: 'registered_beneficiaries_only',
      selfRegistration: 'not_applicable',
      window: null,
      note: 'The toolkit incentive is given to a registered beneficiary after skill assessment; there is no separate toolkit application in the sources read. The booklet tool lists are a guide, and the designated centres where the e-voucher is used were not found: applications window not announced.',
    },
    facts: {
      trade: guide(
        'Self-employed basket makers, mat makers and coir weavers who weave pliable, coir or bamboo materials, and broom makers who process grass bristles. The guidelines list them as one trade; four separate booklets were found.',
        'Para 2.3, Table 1, row 12',
        'weave pliable materials in order to make different types of baskets in the unorganised sector',
      ),
      toolsBasket: booklet(
        'Basket Maker',
        'The Basket Maker toolkit booklet lists these tools in Chapter 2: Jet Saw; Bamboo Grinder; Hammer and Chisel; Bamboo Thin Sliver Machine.',
        'Table of Contents, Chapter 2 (Basket Maker booklet)',
        '2.1 Jet Saw 11 2.2 Bamboo Grinder 15 2.3 Hammer and Chisel 19 2.4 Bamboo Thin Sliver Machine 24 24 3. Annexure I 25 QR',
      ),
      advancedToolsBasket: booklet(
        'Basket Maker',
        'The Basket Maker booklet Annexure II Advance Tool List names: Bamboo Thin Sliver Machine.',
        'Annexure II, Advance Tool List (Basket Maker booklet)',
        '1 Bamboo Thin Sliver Machine',
      ),
      toolsMat: booklet(
        'Mat Weaver',
        'The Mat Maker toolkit booklet lists these tools in Chapter 2: Bamboo Splitter; Electric Planer; Normal Sewing Machines; Heavy-duty Cutters; Permanent Fabric Dye; Bamboo Thin Sliver Machine.',
        'Table of Contents, Chapter 2 (Mat Maker booklet)',
        '2.1 Bamboo Splitter 12 2.2 Electric Planer 17 2.3 Normal Sewing Machines 20 2.4 Heavy-duty Cutters 25 2.5 Permanent Fabric Dye 29 2.6 Bamboo Thin',
      ),
      advancedToolsMat: booklet(
        'Mat Weaver',
        'The Mat Maker booklet Annexure II Advance Tool List names: Bamboo Thin Sliver Machine.',
        'Annexure II, Advance Tool List (Mat Maker booklet)',
        '1 Bamboo Thin Sliver Machine',
      ),
      toolsBroom: booklet(
        'Broom Maker',
        'The Broom Maker toolkit booklet lists these tools in Chapter 2: Broom Assembling Machine; Broom Splinter; Sealer for Packaging; Broom Pipes; Stick Making Electric Machine; Grass for broom.',
        'Table of Contents, Chapter 2 (Broom Maker booklet)',
        '2.1 Broom Assembling Machine 12 2.2 Broom Splinter 17 2.3 Sealer for Packaging 21 2.4 Broom Pipes 23 2.5 Stick Making Electric Machine 27 2.6',
      ),
      advancedToolsBroom: booklet(
        'Broom Maker',
        'The Broom Maker booklet Annexure II Advance Tool List names: Stick Making Electric Machine; Grass for broom.',
        'Annexure II, Advance Tool List (Broom Maker booklet)',
        '1 Stick Making Electric Machine 2 Grass for broom 32',
      ),
      toolsCoir: booklet(
        'Coir Weaver',
        'The Coir Weaver toolkit booklet lists these tools in Chapter 2: Grade I Mixed White Coir Fibre; Spinning Machine; Two-Ply Yarn Spinning Machine; Coir Mat Frame; Professional Pliers, Aluminium Wires, Heavy Duty Scissors; Yarn Spool Rewinding Machine.',
        'Table of Contents, Chapter 2 (Coir Weaver booklet)',
        '2.1 Grade I Mixed White Coir Fibre 8 2.2 Spinning Machine 11 2.3 Two-Ply Yarn Spinning Machine 15 2.4 Coir Mat Frame 19 2.5 Professional',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the guidelines and the trade toolkit booklets.' }],
  },
  {
    ...common,
    id: 'trade-toolkit-doll-toy-maker',
    name: 'Doll & Toy Maker (Traditional): toolkit tools',
    trade: 'Doll & Toy Maker (Traditional)',
    tradeCategory: 'Others',
    guidelineRow: 13,
    toolkit: { listStatus: 'booklet_not_found', booklets: [] },
    application: {
      route: 'registered_beneficiaries_only',
      selfRegistration: 'not_applicable',
      window: null,
      note: 'No toolkit booklet was found for this trade at the portal path used by the other trades (the trade name was tried in several spellings). A booklet may exist under a name not tried; check the portal Knowledge Centre. The Rs 15,000 e-voucher rule is the same for every trade: applications window not announced.',
    },
    facts: {
      trade: guide(
        'Self-employed artisans who make dolls and toys from materials such as wool, threads, cotton and wood.',
        'Para 2.3, Table 1, row 13',
        'make Dolls and Toys by using materials such as wool, threads, cotton, wood, etc.',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the guidelines; no booklet found.' }],
  },
  {
    ...common,
    id: 'trade-toolkit-barber',
    name: 'Barber (Naai): toolkit tools',
    trade: 'Barber (Naai)',
    tradeCategory: 'Others',
    guidelineRow: 14,
    toolkit: {
      listStatus: 'booklet_found',
      booklets: [
        {
          key: 'tools',
          label: 'Barber (Hairdresser)',
          url: `${URLS.booklets}Barber_ToolKit%20Booklet_English.pdf`,
          chapterTools: ['Clipper', 'Section Clips', 'Scissors', 'Combs & Brushes', 'Dryer', 'Iron', 'High-Frequency Machine', 'Coloring / Cutting Sheet & Apron'],
          advancedTools: null,
          advancedToolsNote: 'The Annexure II Advance Tool List is not in the extracted text of this booklet (image only), so no advanced tools are listed.',
        },
      ],
    },
    application: {
      route: 'registered_beneficiaries_only',
      selfRegistration: 'not_applicable',
      window: null,
      note: 'The toolkit incentive is given to a registered beneficiary after skill assessment; there is no separate toolkit application in the sources read. The booklet tool lists are a guide, and the designated centres where the e-voucher is used were not found: applications window not announced.',
    },
    facts: {
      trade: guide(
        'Self-employed artisans who provide grooming services, mainly hair cutting and shaving.',
        'Para 2.3, Table 1, row 14',
        'provide grooming services to people, primarily hair cutting, shaving, etc.',
      ),
      tools: booklet(
        'Barber',
        'The Barber (Hairdresser) toolkit booklet lists these tools in Chapter 2: Clipper; Section Clips; Scissors; Combs & Brushes; Dryer; Iron; High-Frequency Machine; Coloring / Cutting Sheet & Apron.',
        'Table of Contents, Chapter 2',
        '2.1 Clipper 7',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the guidelines and the trade toolkit booklet.' }],
  },
  {
    ...common,
    id: 'trade-toolkit-garland-maker',
    name: 'Garland Maker (Malakaar): toolkit tools',
    trade: 'Garland Maker (Malakaar)',
    tradeCategory: 'Others',
    guidelineRow: 15,
    toolkit: {
      listStatus: 'booklet_found',
      booklets: [
        {
          key: 'tools',
          label: 'Malakar (Garland Maker)',
          url: `${URLS.booklets}Malakar_ToolKit%20Booklet_English.pdf`,
          chapterTools: ['Jewel Beads and Bead Reamer', 'Thick and Colorful Threads, Advanced Needles, Scissors', 'Water Spray Bottle, Chiller (Ice Box)', 'Colour Papers/Ribbons, Foam, Baskets, Flowers & Spray'],
          advancedTools: ['Flower Baskets', 'Chiller Ice Box', 'Sprays'],
          advancedToolsNote: null,
        },
      ],
    },
    application: {
      route: 'registered_beneficiaries_only',
      selfRegistration: 'not_applicable',
      window: null,
      note: 'The toolkit incentive is given to a registered beneficiary after skill assessment; there is no separate toolkit application in the sources read. The booklet tool lists are a guide, and the designated centres where the e-voucher is used were not found: applications window not announced.',
    },
    facts: {
      trade: guide(
        'Self-employed artisans who make decorative garlands of flowers, leaves or other materials for rituals and ceremonies.',
        'Para 2.3, Table 1, row 15',
        'create decorative garlands made of flowers, leaves, or other materials',
      ),
      tools: booklet(
        'Malakar',
        'The Malakar (Garland Maker) toolkit booklet lists these tools in Chapter 2: Jewel Beads and Bead Reamer; Thick and Colorful Threads, Advanced Needles, Scissors; Water Spray Bottle, Chiller (Ice Box); Colour Papers/Ribbons, Foam, Baskets, Flowers & Spray.',
        'Table of Contents, Chapter 2',
        '2.1 Jewel Beads and Bead Reamer 8 2.2 Thick and Colorful Threads, Advanced Needles, Scissors 12 2.3 Water Spray Bottle, Chiller (Ice Box) 16 2.4',
      ),
      advancedTools: booklet(
        'Malakar',
        'The Malakar (Garland Maker) booklet Annexure II Advance Tool List names: Flower Baskets; Chiller Ice Box; Sprays.',
        'Annexure II, Advance Tool List',
        '1 Flower Baskets 2 Chiller Ice Box 3 Sprays',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the guidelines and the trade toolkit booklet.' }],
  },
  {
    ...common,
    id: 'trade-toolkit-washerman',
    name: 'Washerman (Dhobi): toolkit tools',
    trade: 'Washerman (Dhobi)',
    tradeCategory: 'Others',
    guidelineRow: 16,
    toolkit: {
      listStatus: 'booklet_found',
      booklets: [
        {
          key: 'tools',
          label: 'Washerman (Dhobi)',
          url: `${URLS.booklets}Washerman_ToolKit%20Booklet_English.pdf`,
          chapterTools: ['Washing Machine', 'Steam Iron With Tank', 'Ironing Board', 'Stain Removal Spray Gun', 'Electric Iron', 'Hose Pipe With Connectors', 'Tub', 'Fabric Disinfectants', 'Stain Removing Agent', 'Boots', 'Laundry Detergent', 'Gloves', 'Oxygen Bleach', 'Cloth Washing Brush'],
          advancedTools: ['Industrial Washing Machine', 'Calendaring Machine'],
          advancedToolsNote: null,
        },
      ],
    },
    application: {
      route: 'registered_beneficiaries_only',
      selfRegistration: 'not_applicable',
      window: null,
      note: 'The toolkit incentive is given to a registered beneficiary after skill assessment; there is no separate toolkit application in the sources read. The booklet tool lists are a guide, and the designated centres where the e-voucher is used were not found: applications window not announced.',
    },
    facts: {
      trade: guide(
        'Self-employed artisans who wash and iron clothes for people.',
        'Para 2.3, Table 1, row 16',
        'provide services such as washing and ironing of clothes to people',
      ),
      tools: booklet(
        'Washerman',
        'The Washerman (Dhobi) toolkit booklet lists these tools in Chapter 2: Washing Machine; Steam Iron With Tank; Ironing Board; Stain Removal Spray Gun; Electric Iron; Hose Pipe With Connectors; Tub; Fabric Disinfectants; Stain Removing Agent; Boots; Laundry Detergent; Gloves; Oxygen Bleach; Cloth Washing Brush.',
        'Table of Contents, Chapter 2',
        '2.1: Washing Machine 08 2.2: Steam Iron With Tank 11 2.3: Ironing Board 13 2.4: Stain Removal Spray Gun 17 2.5: Electric Iron 19 2.6:',
      ),
      advancedTools: booklet(
        'Washerman',
        'The Washerman (Dhobi) booklet Annexure II Advance Tool List names: Industrial Washing Machine; Calendaring Machine.',
        'Annexure II, Advance Tool List',
        '1. Industrial Washing Machine 2. Calendaring Machine 42',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the guidelines and the trade toolkit booklet.' }],
  },
  {
    ...common,
    id: 'trade-toolkit-tailor',
    name: 'Tailor (Darzi): toolkit tools',
    trade: 'Tailor (Darzi)',
    tradeCategory: 'Others',
    guidelineRow: 17,
    toolkit: {
      listStatus: 'booklet_found',
      booklets: [
        {
          key: 'tools',
          label: 'Tailor (Darji)',
          url: `${URLS.booklets}Tailor_ToolKit%20Booklet_English.pdf`,
          chapterTools: ['Sewing Machine', 'Bobbin & Bobbin Case', 'Seam Ripper', 'Scissors', 'Tracing Wheel', 'Tailor\'s Chalk', 'Safety Pins', 'L scale', 'Measuring tape', 'French Curve', 'Hip Curve', 'Thread', 'Pencil', 'Thread cutter'],
          advancedTools: ['Over Lock Machine', 'Steam Press'],
          advancedToolsNote: null,
        },
      ],
    },
    application: {
      route: 'registered_beneficiaries_only',
      selfRegistration: 'not_applicable',
      window: null,
      note: 'The toolkit incentive is given to a registered beneficiary after skill assessment; there is no separate toolkit application in the sources read. The booklet tool lists are a guide, and the designated centres where the e-voucher is used were not found: applications window not announced.',
    },
    facts: {
      trade: guide(
        'Self-employed artisans who stitch and alter dresses and garments using a sewing machine, scissors, needles and similar tools. Toolkit e-voucher and training facts for this trade are in the #2492 records.',
        'Para 2.3, Table 1, row 17',
        'stitch and alter various dresses/garments in the unorganized sector',
      ),
      tools: booklet(
        'Tailor',
        'The Tailor (Darji) toolkit booklet lists these tools in Chapter 2: Sewing Machine; Bobbin & Bobbin Case; Seam Ripper; Scissors; Tracing Wheel; Tailor\'s Chalk; Safety Pins; L scale; Measuring tape; French Curve; Hip Curve; Thread; Pencil; Thread cutter.',
        'Table of Contents, Chapter 2',
        'Chapter 2: Tools & Equipment Sewing Machine An automated electric',
      ),
      advancedTools: booklet(
        'Tailor',
        'The Tailor (Darji) booklet Annexure II Advance Tool List names: Over Lock Machine; Steam Press.',
        'Annexure II, Advance Tool List',
        '1 Over Lock Machine 2 Steam Press',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the guidelines and the trade toolkit booklet.' }],
  },
  {
    ...common,
    id: 'trade-toolkit-fishing-net-maker',
    name: 'Fishing Net Maker: toolkit tools',
    trade: 'Fishing Net Maker',
    tradeCategory: 'Others',
    guidelineRow: 18,
    toolkit: {
      listStatus: 'booklet_found',
      booklets: [
        {
          key: 'tools',
          label: 'Fishing Net Maker',
          url: `${URLS.booklets}Fishing%20Net%20Maker_ToolKit%20Booklet_English.pdf`,
          chapterTools: ['Needle, Shuttle & Twine', 'Tools for making fish net', 'Tools for net mending', 'Measuring Tools', 'Cutting Tools', 'Grip & Piercing Tools', 'Hygiene and Fiber Tools'],
          advancedTools: ['Small Almirah', 'Small Stool (Low Height)', 'Chairs', 'Raw material', 'Weighing Machine', 'Table', 'Wheel Barrow', 'Sewing Machine'],
          advancedToolsNote: null,
        },
      ],
    },
    application: {
      route: 'registered_beneficiaries_only',
      selfRegistration: 'not_applicable',
      window: null,
      note: 'The toolkit incentive is given to a registered beneficiary after skill assessment; there is no separate toolkit application in the sources read. The booklet tool lists are a guide, and the designated centres where the e-voucher is used were not found: applications window not announced.',
    },
    facts: {
      trade: guide(
        'Self-employed artisans who craft fishing nets from ropes, twines or threads.',
        'Para 2.3, Table 1, row 18',
        'craft fishing nets using various materials like ropes, twines, or threads',
      ),
      tools: booklet(
        'Fishing Net Maker',
        'The Fishing Net Maker toolkit booklet lists these tools in Chapter 2: Needle, Shuttle & Twine; Tools for making fish net; Tools for net mending; Measuring Tools; Cutting Tools; Grip & Piercing Tools; Hygiene and Fiber Tools.',
        'Table of Contents, Chapter 2',
        '2.1.1 Needle, Shuttle & Twine 9 2.1.2 Steps to Use Tools for Making Fish Net 12 2.1.3 Steps to Use Tools for Net Mending 15',
      ),
      advancedTools: booklet(
        'Fishing Net Maker',
        'The Fishing Net Maker booklet Annexure II Advance Tool List names: Small Almirah; Small Stool (Low Height); Chairs; Raw material; Weighing Machine; Table; Wheel Barrow; Sewing Machine.',
        'Annexure II, Advance Tool List',
        '1. Small Almirah 2. Small Stool (Low Height) 3. Chairs',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the guidelines and the trade toolkit booklet.' }],
  },
  {
    ...common,
    id: 'pmv-trade-toolkit-common',
    name: 'PM Vishwakarma toolkits: what applies to every trade, and where the sources differ',
    benefitType: 'e-voucher',
    application: {
      route: 'registered_beneficiaries_only',
      selfRegistration: 'not_applicable',
      window: null,
      note: 'Common points only. No list of designated centres and no list of tools an e-voucher may buy was found: applications window not announced.',
    },
    facts: {
      booklets: booklet(
        'Goldsmith',
        'Each trade has a Toolkit Booklet on the portal knowledge centre, built with practitioners of the trade, industry and experts. This was read for 15 of the 18 trades.',
        'Cover and Chapter 1, Goldsmith booklet',
        'a tool kit has been drawn up for Goldsmith(Sunar)',
      ),
      knowledgeCentre: booklet(
        'Goldsmith',
        'The booklet cover says its e-booklet can be read through a QR code on the knowledge centre.',
        'Cover, Goldsmith booklet',
        'e-Booklet on knowledge centre',
      ),
      makeMayVary: booklet(
        'Goldsmith',
        'The booklet warns that the tool you receive may differ slightly from the picture, so a listed tool is a guide and not a guarantee of a model.',
        'Disclaimer page, Goldsmith booklet',
        'The actual make of the tool provided to you may slightly vary than what is shown in the booklet.',
      ),
      manualsReleased: fact(
        'PIB (16 Sep 2025) says toolkit manuals were released with the toolkit incentive, as a list of essential tools and equipment.',
        URLS.pib2025, '2025-09-16', 'Printed on the document: "16 September, 2025".',
        'Section "Toolkit Incentive"',
        'toolkit manuals were also released',
      ),
      tradeNameDiffersPib: fact(
        'The PIB backgrounder of 16 Sep 2026 lists "Metalsmith" in the place where the guidelines and portal list "Blacksmith (Lohar)". The sources use different names for the iron and metal trade; the booklet found is titled Blacksmith.',
        URLS.pib2026, '2026-09-16', 'Printed on the page: "Posted On: 16 SEP 2026 11:10AM by PIB Delhi".',
        'Section "Trades Covered under PM Vishwakarma"',
        'Armourer Metalsmith Hammer and Tool Kit Maker',
      ),
      portalMetalNote: fact(
        'The portal home page notes that the iron, metal and stone group also includes manufacture of bronze, brass, copper, Dias, utensils and figurines.',
        URLS.portal, null, 'No publication date printed. The page footer prints "© 2026 PM Vishwakarma. All rights reserved."',
        'Eligible Trades, note under Iron/Metal Based',
        'Also includes manufacture of Bronze, Brass, Copper, Dias, Utensils, Figurines, etc.',
      ),
      dashboardColumns: fact(
        'The MSME dashboard table of e-vouchers issued by trade has a column named "Metalsmith/Metal Caster" and none named Blacksmith. It is a count of vouchers issued, not an approved tool list.',
        URLS.dashboard, null, 'No publication date printed on the page; it carries the title "PM Vishwakarma State wise - Trade wise e-Voucher Issued".',
        'Table header',
        'Metalsmith/Metal Caster',
      ),
    },
    history: [{ version: 1, at: VERIFIED, summary: 'Initial record from the booklets, the portal, the MSME dashboard and PIB.' }],
  },
];

export const NOT_FOUND = Object.freeze([
  'Toolkit booklets for Mason (Rajmistri), Hammer and Tool Kit Maker, and Doll and Toy Maker (tried several spellings of the portal file path; a booklet may exist under another name).',
  'A separate booklet for the Stone Breaker (listed with the Sculptor in one guideline row).',
  'The Annexure II advanced tool list of the Armourer, Blacksmith, Cobbler, Coir Weaver, Locksmith and Barber booklets (image only in the extracted text).',
  'A list of designated centres where the e-voucher can be used, and any rule on which tools the e-voucher may buy.',
  'A dated notice that registration or toolkit issue is open or closed.',
  'The per-trade toolkit contents in the 2023 PIB release and the portal FAQ (they give only the Rs 15,000 e-voucher rule).',
]);
