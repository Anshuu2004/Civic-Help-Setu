import { describe, it, expect } from 'vitest';
import {
  COMMON_RECORD_ID,
  MAX_QUOTE_WORDS,
  RECORD_STATUS,
  diffRecords,
  evaluateFact,
  evaluateRecord,
  evaluateRecordStatus,
  findTradesByTool,
  listRecords,
  printableGuide,
  toolkitForTrade,
  tradeIndex,
  tradeListDifferences,
} from './issue2514PmVishwakarmaTradeToolkitService.js';
import { BENEFIT_TYPES, NOT_FOUND, OFFICIAL_LINKS, SAFETY_WARNINGS, TRADE_TOOLKIT_RECORDS } from '../data/issue2514PmVishwakarmaTradeToolkitData.js';
import { ASSET_BENEFIT_RECORDS } from '../data/issue2439AssetBenefitData.js';
import { SEWING_MACHINE_RECORDS } from '../data/issue2492SewingMachineAssistanceData.js';

const at = (day, time = '12:00:00') => new Date(`${day}T${time}+05:30`);
const TODAY = at('2026-12-07');
const byId = (id) => TRADE_TOOLKIT_RECORDS.find((r) => r.id === id);
const clone = (o) => JSON.parse(JSON.stringify(o));
const trades = TRADE_TOOLKIT_RECORDS.filter((r) => r.id !== COMMON_RECORD_ID);

describe('researched records', () => {
  it('has the 18 guideline trades plus one common record, 55 sourced facts', () => {
    expect(TRADE_TOOLKIT_RECORDS).toHaveLength(19);
    expect(trades).toHaveLength(18);
    expect(new Set(TRADE_TOOLKIT_RECORDS.map((r) => r.id)).size).toBe(19);
    expect(trades.map((r) => r.guidelineRow)).toEqual(Array.from({ length: 18 }, (_, i) => i + 1));
    expect(TRADE_TOOLKIT_RECORDS.reduce((a, r) => a + Object.keys(r.facts).length, 0)).toBe(55);
  });
  it('found booklets for 15 trades (18 booklets) and says plainly that 3 trades have none', () => {
    const found = trades.filter((r) => r.toolkit.listStatus === 'booklet_found');
    expect(found).toHaveLength(15);
    expect(found.reduce((a, r) => a + r.toolkit.booklets.length, 0)).toBe(18);
    const missing = trades.filter((r) => r.toolkit.listStatus === 'booklet_not_found').map((r) => r.id);
    expect(missing).toEqual(['trade-toolkit-hammer-tool-kit-maker', 'trade-toolkit-mason', 'trade-toolkit-doll-toy-maker']);
    for (const id of missing) {
      expect(byId(id).toolkit.booklets).toEqual([]);
      expect(Object.keys(byId(id).facts)).toEqual(['trade']);
      expect(byId(id).application.note).toMatch(/No toolkit booklet was found/);
    }
    expect(NOT_FOUND.join(' ')).toMatch(/Mason.*Hammer and Tool Kit Maker.*Doll and Toy Maker/);
  });
  it('every fact has an official source, locator, quote of at most 25 words, last-verified date and a date or basis', () => {
    for (const r of TRADE_TOOLKIT_RECORDS) {
      for (const f of Object.values(r.facts)) {
        expect(evaluateFact(f, TODAY).shown).toBe(true);
        expect(f.sourceUrl.startsWith('https://')).toBe(true);
        expect(f.lastVerifiedOn).toBe('2026-12-07');
        expect(f.quote.trim().split(/\s+/).length).toBeLessThanOrEqual(MAX_QUOTE_WORDS);
        expect(f.publishedOn !== null || f.dateBasis.length > 10).toBe(true);
      }
    }
  });
  it('all records are pending review and use an allowed benefit type', () => {
    for (const r of TRADE_TOOLKIT_RECORDS) {
      expect(r.reviewStatus).toBe('pending_review');
      expect(Object.keys(BENEFIT_TYPES)).toContain(r.benefitType);
      expect(r.application.window).toBeNull();
    }
  });
  it('lists tools exactly as the booklets do for sample trades', () => {
    expect(byId('trade-toolkit-goldsmith').toolkit.booklets[0].chapterTools).toHaveLength(11);
    expect(byId('trade-toolkit-carpenter').toolkit.booklets[0].advancedTools).toEqual(['Combi Planner', 'Miter Saw', 'Dust Collector', 'Sanding Machine', 'Air Band Nailer', 'Compressor']);
    expect(byId('trade-toolkit-potter').toolkit.booklets[0].chapterTools).toEqual(['Electric Potter Wheel', 'Pug Mill', 'Gas Kiln', 'Clay Modeling/Cutting/Painting Tools']);
    expect(byId('trade-toolkit-tailor').toolkit.booklets[0].advancedTools).toEqual(['Over Lock Machine', 'Steam Press']);
    expect(byId('trade-toolkit-washerman').toolkit.booklets[0].chapterTools).toHaveLength(14);
  });
  it('shows four booklets for the combined basket, mat, broom and coir row', () => {
    const r = byId('trade-toolkit-basket-mat-broom-coir');
    expect(r.toolkit.booklets.map((b) => b.key)).toEqual(['basket', 'mat', 'broom', 'coir']);
    expect(Object.keys(r.facts)).toEqual(expect.arrayContaining(['toolsBasket', 'toolsMat', 'toolsBroom', 'toolsCoir', 'advancedToolsBasket', 'advancedToolsBroom']));
  });
  it('flags that the Boat Maker advanced list repeats the Carpenter list and that some advanced lists are not in the text', () => {
    expect(byId('trade-toolkit-boat-maker').facts.advancedTools.value).toMatch(/word for word the Carpenter booklet list/);
    expect(byId('trade-toolkit-armourer').toolkit.booklets[0].advancedTools).toBeNull();
    expect(byId('trade-toolkit-armourer').toolkit.booklets[0].advancedToolsNote).toMatch(/image only/);
  });
  it('shows where the sources name the metal trade differently', () => {
    const c = byId(COMMON_RECORD_ID);
    expect(c.facts.tradeNameDiffersPib.value).toMatch(/Metalsmith.*Blacksmith/);
    expect(c.facts.dashboardColumns.value).toMatch(/not an approved tool list/);
    expect(c.facts.makeMayVary.value).toMatch(/guide and not a guarantee/);
  });
  it('has anti-fraud warnings that say a toolkit is an e-voucher, not cash, and no designated-centre list was found', () => {
    expect(SAFETY_WARNINGS[0]).toMatch(/e-voucher.*not cash/);
    expect(SAFETY_WARNINGS.join(' ')).toMatch(/OTP/);
    expect(SAFETY_WARNINGS.join(' ')).toMatch(/does not collect Aadhaar/);
    expect(SAFETY_WARNINGS[2]).toMatch(/designated centres/);
    expect(OFFICIAL_LINKS.every((l) => l.url.startsWith('https://') && l.purpose.length > 10 && l.httpStatusOn20261207 === 200)).toBe(true);
    const keys = new Set(TRADE_TOOLKIT_RECORDS.flatMap((r) => [...Object.keys(r), ...Object.keys(r.application)]));
    for (const k of keys) expect(k).not.toMatch(/aadhaar|aadhar|otp|password|account|phone|email|mobile/i);
  });
  it('points to the existing directory and sewing records instead of repeating them', () => {
    const refs = byId('trade-toolkit-tailor').related.map((x) => x.id);
    expect(refs).toEqual(expect.arrayContaining(['pm-vishwakarma-toolkit', 'pm-vishwakarma-tailor-darzi']));
    expect(ASSET_BENEFIT_RECORDS.map((r) => r.id)).toContain('pm-vishwakarma-toolkit');
    expect(SEWING_MACHINE_RECORDS.map((r) => r.id)).toContain('pm-vishwakarma-tailor-darzi');
    expect(byId('trade-toolkit-tailor').facts.trade.value).toMatch(/#2492/);
  });
});

describe('status on 2026-12-07', () => {
  it('is ongoing per a dated source but never open', () => {
    for (const r of TRADE_TOOLKIT_RECORDS) {
      const v = evaluateRecord(r, TODAY);
      expect(v.status.status).toBe(RECORD_STATUS.ONGOING_PER_SOURCE);
      expect(v.applications.state).toBe('not_announced');
      expect(v.warnings).toBe(SAFETY_WARNINGS);
    }
  });
  it('becomes unconfirmed once the dated source is over a year old', () => {
    const r = clone(byId('trade-toolkit-potter'));
    for (const f of Object.values(r.facts)) f.lastVerifiedOn = '2027-09-19';
    expect(evaluateRecordStatus(r, at('2027-09-20')).status).toBe(RECORD_STATUS.SOURCE_OLD);
  });
  it('withholds facts and is never current when verification is stale', () => {
    const r = clone(byId('trade-toolkit-potter'));
    for (const f of Object.values(r.facts)) f.lastVerifiedOn = '2026-06-01';
    const v = evaluateRecord(r, TODAY);
    expect(v.status.status).toBe(RECORD_STATUS.STALE);
    expect(v.showAsCurrent).toBe(false);
    expect(v.facts).toHaveLength(0);
  });
  it('shows a window as open only with an approved review', () => {
    // TEST DATA ONLY: placeholder window and host.
    const r = clone(byId('trade-toolkit-potter'));
    r.application.window = { opensOn: '2026-12-01', closesOn: '2026-12-31', noticeUrl: 'https://example.gov.in/notice' };
    expect(evaluateRecord(r, TODAY).status.status).toBe(RECORD_STATUS.DATES_IN_RANGE_PENDING_REVIEW);
    r.reviewStatus = 'approved';
    expect(evaluateRecord(r, TODAY).status.status).toBe(RECORD_STATUS.OPEN);
  });
  it('groups all 19 records as current-per-source with caveats', () => {
    const g = listRecords(TRADE_TOOLKIT_RECORDS, TODAY);
    expect(g.current).toHaveLength(19);
    expect(g.closed).toHaveLength(0);
  });
});

describe('trade index and trade guide', () => {
  it('lists 18 trades in guideline order with their booklet status', () => {
    const idx = tradeIndex(TRADE_TOOLKIT_RECORDS, TODAY);
    expect(idx).toHaveLength(18);
    expect(idx[0]).toMatchObject({ trade: 'Carpenter (Suthar/Badhai)', toolkitStatus: 'booklet_found', booklets: 1 });
    expect(idx.filter((r) => r.toolkitStatus === 'booklet_not_found').map((r) => r.trade)).toEqual(['Hammer and Tool Kit Maker', 'Mason (Rajmistri)', 'Doll & Toy Maker (Traditional)']);
    expect(idx.find((r) => r.id === 'trade-toolkit-basket-mat-broom-coir').booklets).toBe(4);
  });
  it('gives a trade guide with tools, sources and caveats', () => {
    const g = toolkitForTrade(TRADE_TOOLKIT_RECORDS, 'goldsmith', TODAY);
    expect(g.booklets[0].chapterTools).toContain("Jeweller's Saw");
    expect(g.booklets[0].advancedTools).toHaveLength(11);
    expect(g.booklets[0].chapterToolsSource.sourceUrl).toMatch(/Goldsmith_ToolKit%20Booklet_English\.pdf$/);
    expect(g.description.locator).toBe('Para 2.3, Table 1, row 8');
    expect(g.caveats.map((c) => c.field)).toEqual(['makeMayVary', 'knowledgeCentre']);
    expect(g.applications.state).toBe('not_announced');
  });
  it('says plainly when a trade has no booklet and never borrows another trade\'s list', () => {
    const g = toolkitForTrade(TRADE_TOOLKIT_RECORDS, 'mason', TODAY);
    expect(g.toolkitStatus).toBe('booklet_not_found');
    expect(g.booklets).toEqual([]);
    expect(g.noBookletNote).toMatch(/No toolkit booklet was found/);
    expect(g.description.value).toMatch(/Rajmistri/);
  });
  it('withholds a tool list whose fact is stale instead of showing the structured list', () => {
    const recs = clone(TRADE_TOOLKIT_RECORDS);
    recs.find((r) => r.id === 'trade-toolkit-goldsmith').facts.tools.lastVerifiedOn = '2026-01-01';
    const g = toolkitForTrade(recs, 'goldsmith', TODAY);
    expect(g.booklets[0].chapterTools).toBeNull();
    expect(g.booklets[0].withheld).toBe(true);
    expect(g.booklets[0].advancedTools).toHaveLength(11);
    expect(tradeIndex(recs, TODAY).find((r) => r.id === 'trade-toolkit-goldsmith').toolkitStatus).toBe('withheld');
  });
  it('handles the combined row per booklet', () => {
    const g = toolkitForTrade(TRADE_TOOLKIT_RECORDS, 'basket-mat-broom-coir', TODAY);
    expect(g.booklets.map((b) => b.label)).toEqual(['Basket Maker', 'Mat Maker', 'Broom Maker', 'Coir Weaver']);
    expect(g.booklets[2].chapterTools).toContain('Broom Splinter');
    expect(g.booklets[3].advancedTools).toBeNull();
  });
  it('rejects an unknown trade', () => {
    expect(() => toolkitForTrade(TRADE_TOOLKIT_RECORDS, 'astronaut', TODAY)).toThrow(/Unknown trade/);
  });
});

describe('search by tool and where sources differ', () => {
  it('finds the trades whose booklets list a tool', () => {
    const r = findTradesByTool(TRADE_TOOLKIT_RECORDS, 'angle grinder', TODAY);
    expect(r.hits.map((h) => h.trade)).toEqual(expect.arrayContaining(['Armourer', 'Blacksmith (Lohar)']));
    expect(r.hits.every((h) => h.sourceUrl.startsWith('https://'))).toBe(true);
    expect(r.note).toMatch(/does not say that an e-voucher can or must be used/);
  });
  it('does not search a list whose fact is stale', () => {
    const recs = clone(TRADE_TOOLKIT_RECORDS);
    recs.find((r) => r.id === 'trade-toolkit-blacksmith').facts.tools.lastVerifiedOn = '2026-01-01';
    expect(findTradesByTool(recs, 'angle grinder', TODAY).hits.map((h) => h.trade)).not.toContain('Blacksmith (Lohar)');
  });
  it('rejects queries that are too short, too long or carry other characters', () => {
    expect(() => findTradesByTool(TRADE_TOOLKIT_RECORDS, 'a', TODAY)).toThrow(/query must be/);
    expect(() => findTradesByTool(TRADE_TOOLKIT_RECORDS, 'x'.repeat(41), TODAY)).toThrow(/query must be/);
    expect(() => findTradesByTool(TRADE_TOOLKIT_RECORDS, '123412341234@bank', TODAY)).toThrow(/query must be/);
  });
  it('reports the trade naming differences only while verified', () => {
    const d = tradeListDifferences(TRADE_TOOLKIT_RECORDS, TODAY);
    expect(d.facts.map((f) => f.field)).toEqual(['tradeNameDiffersPib', 'portalMetalNote', 'dashboardColumns']);
    const recs = clone(TRADE_TOOLKIT_RECORDS);
    recs.find((r) => r.id === COMMON_RECORD_ID).facts.dashboardColumns.lastVerifiedOn = '2026-01-01';
    expect(tradeListDifferences(recs, TODAY).facts).toHaveLength(2);
  });
});

describe('printable guide and version diff', () => {
  it('lists each fact with source and dates and the pending-review notice', () => {
    const text = printableGuide(TRADE_TOOLKIT_RECORDS, TODAY).join('\n');
    expect(text).toMatch(/2026-12-07/);
    expect(text).toMatch(/Awaiting maintainer review/);
    expect(text).toMatch(/published 2026-09-16/);
    expect(text).toMatch(/published not printed/);
    expect(text).not.toMatch(/open for applications/i);
  });
  it('reports what changed between versions', () => {
    const a = byId('trade-toolkit-potter');
    const b = clone(a);
    b.facts.tools.value = 'Changed.';
    b.version = 2;
    expect(JSON.stringify(diffRecords(a, b))).toMatch(/tools/);
  });
});
