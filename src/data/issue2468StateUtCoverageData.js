/**
 * @file issue2468StateUtCoverageData.js
 * @description State/UT coverage map data for physical-asset welfare schemes (#2468).
 *
 * The map is keyed by state/UT code (ISO 3166-2:IN suffix) x scheme. Each cell carries its own evidence: source URL, document
 * publication date, locator, short quote and last-verified date. A cell may be `covered` only when its evidence was read from an
 * official page. Anything not read is `unverified` (the default for a missing cell). Nothing here is invented.
 *
 * SEEDED CATEGORY: handloom looms, individual worksheds and lighting units under the National Handloom Development Programme
 * (NHDP), Ministry of Textiles. Source read on 2026-12-07: PIB release PRID 2290320, posted 28 JUL 2026, a written Lok Sabha reply
 * with a State/UT-wise table "during last three financial years". The release does not name the three years.
 *
 * What `covered` means here: the official table shows at least one unit delivered in that state/UT in that period. It does not
 * mean the benefit is open for application now, that a given person qualifies, or that the state still delivers it.
 * What `not_found` means: the table was read and the state/UT is absent from it or is listed with 0. Absence from one national table
 * is not proof that no support exists (states may fund their own schemes; other sources were not read).
 */

/** 28 states and 8 Union Territories, codes per ISO 3166-2:IN. */
export const STATES_AND_UTS = Object.freeze([
  { code: 'AP', name: 'Andhra Pradesh', type: 'state' },
  { code: 'AR', name: 'Arunachal Pradesh', type: 'state' },
  { code: 'AS', name: 'Assam', type: 'state' },
  { code: 'BR', name: 'Bihar', type: 'state' },
  { code: 'CG', name: 'Chhattisgarh', type: 'state' },
  { code: 'GA', name: 'Goa', type: 'state' },
  { code: 'GJ', name: 'Gujarat', type: 'state' },
  { code: 'HR', name: 'Haryana', type: 'state' },
  { code: 'HP', name: 'Himachal Pradesh', type: 'state' },
  { code: 'JH', name: 'Jharkhand', type: 'state' },
  { code: 'KA', name: 'Karnataka', type: 'state' },
  { code: 'KL', name: 'Kerala', type: 'state' },
  { code: 'MP', name: 'Madhya Pradesh', type: 'state' },
  { code: 'MH', name: 'Maharashtra', type: 'state' },
  { code: 'MN', name: 'Manipur', type: 'state' },
  { code: 'ML', name: 'Meghalaya', type: 'state' },
  { code: 'MZ', name: 'Mizoram', type: 'state' },
  { code: 'NL', name: 'Nagaland', type: 'state' },
  { code: 'OD', name: 'Odisha', type: 'state' },
  { code: 'PB', name: 'Punjab', type: 'state' },
  { code: 'RJ', name: 'Rajasthan', type: 'state' },
  { code: 'SK', name: 'Sikkim', type: 'state' },
  { code: 'TN', name: 'Tamil Nadu', type: 'state' },
  { code: 'TG', name: 'Telangana', type: 'state' },
  { code: 'TR', name: 'Tripura', type: 'state' },
  { code: 'UP', name: 'Uttar Pradesh', type: 'state' },
  { code: 'UT', name: 'Uttarakhand', type: 'state' },
  { code: 'WB', name: 'West Bengal', type: 'state' },
  { code: 'AN', name: 'Andaman and Nicobar Islands', type: 'ut' },
  { code: 'CH', name: 'Chandigarh', type: 'ut' },
  { code: 'DH', name: 'Dadra and Nagar Haveli and Daman and Diu', type: 'ut' },
  { code: 'DL', name: 'Delhi', type: 'ut' },
  { code: 'JK', name: 'Jammu and Kashmir', type: 'ut' },
  { code: 'LA', name: 'Ladakh', type: 'ut' },
  { code: 'LD', name: 'Lakshadweep', type: 'ut' },
  { code: 'PY', name: 'Puducherry', type: 'ut' },
]);

export const SOURCE_ID = 'pib-2290320-lok-sabha-2026-07-28';

/** The one source read for the seeded cells. */
export const COVERAGE_SOURCES = Object.freeze({
  [SOURCE_ID]: {
    url: 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2290320',
    title: 'Ministry of Textiles: NATIONAL HANDLOOM DEVELOPMENT PROGRAMME (PIB release, written reply in Lok Sabha)',
    publishedOn: '2026-07-28',
    publicationBasis: 'Printed on the page as "Posted On: 28 JUL 2026 2:16PM by PIB Delhi".',
    tableCaption: 'State/UT-wise details of upgraded looms & accessories, construction of worksheds, lighting units provided under NHDP during last three financial years',
    periodLabel: 'last three financial years (the release does not name the years)',
    lastVerifiedOn: '2026-12-07',
  },
});

/** Schemes (physical assets) tracked in this map. Column numbers refer to the printed table. */
export const SCHEMES = Object.freeze([
  {
    id: 'nhdp-upgraded-looms',
    name: 'Upgraded looms and accessories (Hathkargha Samvardhan Sahayata) under NHDP',
    category: 'looms-and-work-equipment',
    implementingBody: 'Office of the Development Commissioner (Handlooms), Ministry of Textiles, through State Directorates of Handlooms',
    tableColumn: 3,
    columnLabel: 'No. of upgraded looms & accessories',
  },
  {
    id: 'nhdp-individual-workshed',
    name: 'Individual workshed construction under NHDP',
    category: 'looms-and-work-equipment',
    implementingBody: 'Office of the Development Commissioner (Handlooms), Ministry of Textiles, through State Directorates of Handlooms',
    tableColumn: 4,
    columnLabel: 'No. of individual workshed',
  },
  {
    id: 'nhdp-lighting-units',
    name: 'Lighting units under NHDP',
    category: 'looms-and-work-equipment',
    implementingBody: 'Office of the Development Commissioner (Handlooms), Ministry of Textiles, through State Directorates of Handlooms',
    tableColumn: 5,
    columnLabel: 'No. of lighting units',
  },
]);

/**
 * Asset categories named in the issue. Only the first is researched; the rest have no cells, so every state/UT shows `unverified`
 * for them. This list exists so the gap is visible, not hidden.
 */
export const CATEGORY_PLAN = Object.freeze([
  { id: 'looms-and-work-equipment', label: 'Looms, work sheds and equipment (NHDP, central)', researched: true },
  { id: 'laptop-tablet', label: 'Laptops and tablets', researched: false },
  { id: 'mobile-phone', label: 'Mobile phones', researched: false },
  { id: 'bicycle', label: 'Bicycles', researched: false },
  { id: 'scooty', label: 'Scooters / scooties', researched: false },
  { id: 'housing', label: 'Housing', researched: false },
  { id: 'solar', label: 'Solar equipment', researched: false },
]);

/**
 * Rows of the printed table, exactly as shown on the page: [row number, name as printed, looms & accessories, individual
 * worksheds, lighting units, state/UT code]. Printed spellings are kept (for example "Chhatisgarh", "Uttrakhand").
 */
export const PIB_TABLE_ROWS = Object.freeze([
  [1, 'Andhra Pradesh', 4184, 709, 625, 'AP'],
  [2, 'Arunachal Pradesh', 523, 155, 526, 'AR'],
  [3, 'Assam', 1096, 694, 0, 'AS'],
  [4, 'Bihar', 89, 87, 42, 'BR'],
  [5, 'Chhatisgarh', 2429, 59, 0, 'CG'],
  [6, 'Gujarat', 226, 0, 15, 'GJ'],
  [7, 'Haryana', 56, 7, 0, 'HR'],
  [8, 'Himachal Pradesh', 364, 251, 76, 'HP'],
  [9, 'Jammu & Kashmir', 0, 0, 0, 'JK'],
  [10, 'Jharkhand', 224, 88, 262, 'JH'],
  [11, 'Karnataka', 3044, 18, 95, 'KA'],
  [12, 'Kerala', 3756, 464, 697, 'KL'],
  [13, 'Madhya Pradesh', 0, 60, 0, 'MP'],
  [14, 'Maharashtra', 236, 51, 219, 'MH'],
  [15, 'Manipur', 25002, 368, 450, 'MN'],
  [16, 'Meghalaya', 0, 60, 0, 'ML'],
  [17, 'Mizoram', 30, 170, 0, 'MZ'],
  [18, 'Nagaland', 200, 17, 0, 'NL'],
  [19, 'Odisha', 60, 0, 160, 'OD'],
  [20, 'Punjab', 0, 0, 0, 'PB'],
  [21, 'Rajasthan', 142, 54, 76, 'RJ'],
  [22, 'Tamil nadu', 5466, 581, 348, 'TN'],
  [23, 'Telangana', 1391, 73, 16, 'TG'],
  [24, 'Tripura', 210, 27, 0, 'TR'],
  [25, 'Uttar Pradesh', 127, 76, 142, 'UP'],
  [26, 'Uttrakhand', 36, 39, 0, 'UT'],
  [27, 'West Bengal', 0, 108, 0, 'WB'],
]);

export const PIB_TABLE_TOTALS = Object.freeze({ looms: 48891, worksheds: 4216, lighting: 3749 });

/**
 * Builds the cells from the printed table. A listed state/UT with a number above 0 is `covered`; listed with 0 is `not_found`
 * (reason `zero_in_period`); a state/UT missing from the table is `not_found` (reason `absent_from_table`). The evidence of a
 * listed row is the row text as printed; the evidence of an absent state/UT is the table caption, since there is no row to quote.
 */
function buildCells() {
  const source = COVERAGE_SOURCES[SOURCE_ID];
  const byCode = new Map(PIB_TABLE_ROWS.map((r) => [r[5], r]));
  const cells = [];
  for (const place of STATES_AND_UTS) {
    const row = byCode.get(place.code);
    for (const scheme of SCHEMES) {
      const base = {
        stateCode: place.code,
        schemeId: scheme.id,
        sourceId: SOURCE_ID,
        sourceUrl: source.url,
        publishedOn: source.publishedOn,
        periodLabel: source.periodLabel,
        lastVerifiedOn: source.lastVerifiedOn,
        reviewStatus: 'pending_review',
      };
      if (row) {
        const [no, label, a, b, c] = row;
        const n = [a, b, c][scheme.tableColumn - 3];
        cells.push({
          ...base,
          declaredStatus: n > 0 ? 'covered' : 'not_found',
          reason: n > 0 ? 'units_delivered_in_period' : 'zero_in_period',
          units: n,
          sourceLabel: label,
          locator: `Table "${source.tableCaption}", row ${no}, column ${scheme.tableColumn} (${scheme.columnLabel})`,
          quote: `${no} ${label} ${a} ${b} ${c}`,
        });
      } else {
        cells.push({
          ...base,
          declaredStatus: 'not_found',
          reason: 'absent_from_table',
          units: null,
          sourceLabel: null,
          locator: `Table "${source.tableCaption}": no row for ${place.name} among the 27 rows printed`,
          quote: source.tableCaption,
        });
      }
    }
  }
  return cells;
}

export const COVERAGE_CELLS = Object.freeze(buildCells());

export const COVERAGE_MODEL = Object.freeze({
  schemaVersion: 1,
  version: 1,
  statesAndUts: STATES_AND_UTS,
  schemes: SCHEMES,
  sources: COVERAGE_SOURCES,
  cells: COVERAGE_CELLS,
});
