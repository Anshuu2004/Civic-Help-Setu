import { describe, it, expect } from 'vitest';
import { SCHOLARSHIP_DIRECTORY } from '../data/scholarshipDirectoryData.js';
import {
  COURSE_MODE_SCHOLARSHIP_RULES as RULES,
  COURSE_MODE_RULES_VERIFIED_ON,
} from '../data/courseModeScholarshipRules.js';
import {
  COURSE_MODES,
  ENTRY_POINTS,
  PUBLISHED_ON_BASIS,
  RESEARCHED_RULES,
  RULE_STATUS,
  buildResearchedGuide,
  evaluateRecord,
  findSensitiveIdentifiers,
  isOfficialHttpsUrl,
  parseDay,
  printableGuide,
} from './issue2340CourseModeScholarshipGuide.js';

const at = (day) => new Date(`${day}T12:00:00+05:30`);
const TODAY = at('2026-12-05');
const clone = (o) => JSON.parse(JSON.stringify(o));
const find = (schemeId, courseMode, entryPoint) => {
  const hits = RULES.filter((r) => r.schemeId === schemeId && r.courseMode === courseMode && (!entryPoint || r.entryPoint === entryPoint));
  expect(hits.length, `${schemeId}/${courseMode}/${entryPoint}`).toBeGreaterThan(0);
  return hits;
};
const ask = (courseMode, entryPoint, durationYears, yearOfStudy) => buildResearchedGuide({ courseMode, entryPoint, durationYears, yearOfStudy }, TODAY);

describe('researched dataset: provenance on every record', () => {
  it('is wired into the service and not empty', () => {
    expect(RESEARCHED_RULES).toBe(RULES);
    expect(RULES.length).toBeGreaterThanOrEqual(25);
    expect(new Set(RULES.map((r) => r.id)).size).toBe(RULES.length);
  });

  it.each(RULES.map((r) => [r.id, r]))('%s carries an official https source and complete dates', (_id, r) => {
    const p = r.provenance;
    expect(isOfficialHttpsUrl(p.sourceUrl)).toBe(true);
    expect(p.documentTitle).toBeTruthy();
    expect(p.clause).toBeTruthy();
    expect(parseDay(p.lastVerifiedOn)).toBe(COURSE_MODE_RULES_VERIFIED_ON);
    expect(PUBLISHED_ON_BASIS).toContain(p.publishedOnBasis);
    if (p.publishedOnBasis === 'not-printed') {
      // The document prints no date: say so, and rely on the academic year the document itself names.
      expect(p.publishedOn).toBeUndefined();
    } else {
      expect(parseDay(p.publishedOn)).not.toBeNull();
      expect(p.publishedOn <= p.lastVerifiedOn).toBe(true);
    }
    expect(r.academicYear).toMatch(/\d{4}/);
    expect(COURSE_MODES).toContain(r.courseMode);
    expect(ENTRY_POINTS.concat('any')).toContain(r.entryPoint);
    expect(Object.values(RULE_STATUS)).toContain(r.ruleStatus);
    expect(p.status).toBe('official-verified');
    expect(findSensitiveIdentifiers(r.statement)).toEqual([]);
    expect(findSensitiveIdentifiers(r.continuationNote)).toEqual([]);
    for (const c of r.corroboration || []) {
      expect(isOfficialHttpsUrl(c.sourceUrl)).toBe(true);
      expect(c.clause).toBeTruthy();
    }
  });

  it('a stated rule always quotes the clause, a not-stated one never claims a rule', () => {
    for (const r of RULES) {
      if (r.ruleStatus === 'stated') expect(r.quote, r.id).toBeTruthy();
      else expect(r.statement, r.id).toMatch(/not (mention|address|stated|part)|do(es)? not|never use/i);
    }
  });

  it('is shown as current on the verification day and as stale once 90 days have passed', () => {
    for (const r of RULES) expect(evaluateRecord(r, TODAY), r.id).toMatchObject({ status: 'current', showAsCurrent: true });
    for (const r of RULES) expect(evaluateRecord(r, at('2027-03-06')), r.id).toMatchObject({ status: 'stale', showAsCurrent: false });
    expect(evaluateRecord(RULES[0], at('2027-03-05')).status).toBe('current'); // day 90
  });

  it('only links to schemes that exist in the repository directory when it reuses a directory id', () => {
    const dirIds = new Set(SCHOLARSHIP_DIRECTORY.map((s) => s.id));
    const reused = new Set(RULES.map((r) => r.schemeId).filter((id) => id.startsWith('sch_')));
    expect(reused.size).toBeGreaterThanOrEqual(3);
    for (const id of reused) expect(dirIds.has(id), id).toBe(true);
  });
});

describe('unverified or incomplete researched records are never shown as current', () => {
  it('withholds a record whose status is not verified', () => {
    const r = clone(RULES[0]); r.provenance.status = 'unverified';
    expect(evaluateRecord(r, TODAY)).toMatchObject({ status: 'unverified', showAsCurrent: false });
  });
  it('withholds a record with no publication date unless it says the document prints none', () => {
    const noDate = clone(RULES.find((r) => r.provenance.publishedOn));
    delete noDate.provenance.publishedOn;
    expect(evaluateRecord(noDate, TODAY).reasons).toContain('missing_or_bad_published_date');
    const claimed = clone(RULES.find((r) => r.provenance.publishedOnBasis === 'not-printed'));
    claimed.provenance.publishedOn = 'not-a-date';
    expect(evaluateRecord(claimed, TODAY).reasons).toContain('missing_or_bad_published_date');
  });
  it('rejects unknown basis and rule status values, and non-official sources', () => {
    const a = clone(RULES[0]); a.provenance.publishedOnBasis = 'guessed';
    expect(evaluateRecord(a, TODAY).reasons).toContain('unknown_published_on_basis');
    const b = clone(RULES[0]); b.ruleStatus = 'probably';
    expect(evaluateRecord(b, TODAY).reasons).toContain('unknown_rule_status');
    const c = clone(RULES[0]); c.provenance.sourceUrl = 'http://www.aicte.gov.in/x.pdf';
    expect(evaluateRecord(c, TODAY).reasons).toContain('source_not_official_https');
  });
  it('shows a stale researched record only under history', () => {
    const g = buildResearchedGuide({ courseMode: 'diploma', entryPoint: 'first_year', durationYears: 3, yearOfStudy: 1 }, at('2027-06-01'));
    expect(g.shown).toEqual([]);
    expect(g.history.length).toBeGreaterThan(0);
    expect(g.notAnnounced).not.toBeNull();
    expect(printableGuide(g)).toContain('[STALE - re-check]');
    expect(printableGuide(g)).not.toContain('[current]');
  });
});

describe('known-answer records (checked against the official text)', () => {
  it('Pragati: lateral entrants get 3 years at degree level and 2 years at diploma level, first-year diploma admits 3', () => {
    const deg = find('aicte_pragati', 'lateral_entry', 'lateral_second_year').find((r) => r.provenance.documentTitle.includes('(Degree)'));
    const dip = find('aicte_pragati', 'lateral_entry', 'lateral_second_year').find((r) => r.provenance.documentTitle.includes('(Diploma)'));
    expect(deg.statement).toMatch(/maximum of 3 years for second-year lateral entrants \(4 years for first-year admits\)/);
    expect(dip.statement).toMatch(/maximum of 2 years for second-year lateral entrants \(3 years for first-year admits\)/);
    expect(find('aicte_pragati', 'diploma', 'first_year')[0].statement).toMatch(/maximum of 3 years/);
    expect(deg.provenance.sourceUrl).toContain('Pragati%20Scheme%20Guidelines_Degree.pdf');
    expect(deg.provenance.publishedOn).toBe('2021-06-01');
    expect(deg.provenance.publishedOnBasis).toBe('printed-month-only');
  });

  it('Pragati: a student already in the 3rd year is not eligible (FAQ Q.3)', () => {
    const r = find('aicte_pragati', 'diploma', 'later_year')[0];
    expect(r.statement).toMatch(/not eligible/);
    expect(r.provenance.clause).toContain('Q.3');
  });

  it('Saksham: diploma lateral entrants 2 years, degree lateral entrants 3 years', () => {
    const rows = find('aicte_saksham', 'lateral_entry', 'lateral_second_year');
    expect(rows.find((r) => r.provenance.documentTitle.includes('(Diploma)')).statement).toMatch(/maximum of 2 years/);
    expect(rows.find((r) => r.provenance.documentTitle.includes('(Degree)')).statement).toMatch(/maximum of 3 years/);
    expect(rows[0].statement).toMatch(/not less than 40%/);
  });

  it('Swanath: duration is cut to 2 or 1 year for diploma students already in year 2 or 3', () => {
    const r = find('aicte_swanath', 'diploma', 'later_year')[0];
    expect(r.statement).toMatch(/reduced to 2 or 1 year respectively/);
    expect(r.provenance.publishedOn).toBe('2025-05-01');
  });

  it('Swanath: lateral entry and integrated are explicitly not stated', () => {
    expect(find('aicte_swanath', 'lateral_entry')[0].ruleStatus).toBe('not-stated');
    expect(find('aicte_swanath', 'integrated')[0].ruleStatus).toBe('not-stated');
  });

  it('PM-USP CSSS: diploma students are not eligible; integrated 5-year courses get the 4th and 5th year rate', () => {
    expect(find('pmusp_csss', 'diploma')[0].statement).toMatch(/Diploma courses are not eligible/);
    expect(find('pmusp_csss', 'integrated')[0].statement).toMatch(/4th and 5th year/);
    expect(find('pmusp_csss', 'lateral_entry')[0].ruleStatus).toBe('not-stated');
  });

  it('PMSS: lateral entry after a diploma is eligible; integrated ME/M.Tech/M.Pharma get three or four years; diploma not leading to a degree is excluded', () => {
    expect(find('pmss_capf', 'lateral_entry')[0].statement).toMatch(/lateral entry after completing a Diploma/);
    expect(find('pmss_capf', 'integrated')[0].statement).toMatch(/initial three or four years/);
    expect(find('pmss_capf', 'integrated')[0].statement).toMatch(/B\.Ed but not to BA\+B\.Ed/);
    expect(find('pmss_capf', 'diploma')[0].statement).toMatch(/not lead to a degree are not eligible/);
  });

  it('Post Matric SC: diploma and Integrated LL.B are named; lateral entry is not stated', () => {
    expect(find('sch_post_matric_sc_st', 'diploma')[0].provenance.clause).toContain('4.2');
    expect(find('sch_post_matric_sc_st', 'integrated')[0].quote).toBe('L.L.B, Integrated L.L.B, L.L.M');
    expect(find('sch_post_matric_sc_st', 'lateral_entry')[0].ruleStatus).toBe('not-stated');
  });

  it('INSPIRE SHE: integrated M.Sc. runs on without the 3-year B.Sc. break; diploma and lateral entry not stated', () => {
    const r = find('sch_inspire_dst', 'integrated')[0];
    expect(r.quote).toMatch(/^Except Integrated M\.Sc\. or Integrated M\.S\. course/);
    expect(r.statement).toMatch(/maximum tenure is five years/);
    expect(find('sch_inspire_dst', 'diploma')[0].ruleStatus).toBe('not-stated');
    expect(find('sch_inspire_dst', 'lateral_entry')[0].ruleStatus).toBe('not-stated');
  });

  it('Merit-cum-Means: nothing is stated for diploma, integrated or lateral entry in the PDF read', () => {
    for (const mode of COURSE_MODES) expect(find('sch_merit_cum_means_minorities', mode).every((r) => r.ruleStatus === 'not-stated')).toBe(true);
  });
});

describe('guide built from the researched records', () => {
  it('a lateral entrant at year 2 sees the lateral rules as current and silent schemes under notStated', () => {
    const g = ask('lateral_entry', 'lateral_second_year', 3, 2);
    const shownSchemes = new Set(g.shown.map((i) => i.schemeName));
    expect(shownSchemes.has('AICTE Pragati Scholarship Scheme (girl students)')).toBe(true);
    expect(shownSchemes.has('AICTE Saksham Scholarship Scheme (specially-abled students)')).toBe(true);
    expect([...shownSchemes].some((n) => n.startsWith("Prime Minister's Scholarship Scheme"))).toBe(true);
    expect(g.notAnnounced).toBeNull();
    expect(g.notStated.map((i) => i.schemeName)).toEqual(expect.arrayContaining([
      'AICTE Swanath Scholarship Scheme', 'PM-USP Central Sector Scheme of Scholarship for College and University Students',
    ]));
    // A "not stated" record is never listed as a rule.
    expect(g.shown.every((i) => i.ruleStatus === 'stated')).toBe(true);
    expect(g.entry.likelyStage).toBe('entry_year_check_fresh_vs_renewal');
  });

  it('a first-year diploma student sees Pragati, Saksham, Swanath, CSSS exclusion and the SC post-matric entry', () => {
    const g = ask('diploma', 'first_year', 3, 1);
    const names = g.shown.map((i) => i.schemeName).join('|');
    for (const part of ['Pragati', 'Saksham', 'Swanath', 'PM-USP', 'Scheduled Castes']) expect(names).toContain(part);
    const csss = g.shown.find((i) => i.schemeName.startsWith('PM-USP'));
    expect(csss.statement).toMatch(/not eligible/);
    expect(csss.publishedOnBasis).toBe('not-printed');
    // Records limited to later years are filtered out for a first-year student.
    expect(g.shown.some((i) => i.statement.includes('reduced to 2 or 1 year'))).toBe(false);
  });

  it('a later-year diploma student sees the Swanath reduction and the Pragati FAQ answer, not first-year rules', () => {
    const g = ask('diploma', 'later_year', 3, 3);
    expect(g.shown.some((i) => i.statement.includes('reduced to 2 or 1 year'))).toBe(true);
    expect(g.shown.some((i) => i.statement.includes('not eligible') && i.clause.startsWith('FAQ Q.3'))).toBe(true);
    expect(g.shown.some((i) => i.clause && i.clause.startsWith('Cl. 2.0(1), 4.0(1), 7.0(1)'))).toBe(false);
  });

  it('an integrated student sees CSSS, PMSS, SC and INSPIRE rules plus not-stated notes for AICTE schemes', () => {
    const g = ask('integrated', 'first_year', 5, 1);
    const names = g.shown.map((i) => i.schemeName).join('|');
    for (const part of ['PM-USP', 'Prime Minister', 'Scheduled Castes', 'INSPIRE']) expect(names).toContain(part);
    expect(g.notStated.map((i) => i.schemeName).join('|')).toContain('Pragati');
    for (const i of [...g.shown, ...g.notStated]) {
      expect(isOfficialHttpsUrl(i.source)).toBe(true);
      expect(i.clause).toBeTruthy();
      expect(i.lastVerifiedOn).toBe('2026-12-05');
    }
  });

  it('prints source, clause, date basis and the not-stated label', () => {
    const text = printableGuide(ask('integrated', 'first_year', 5, 1));
    expect(text).toContain('[current]');
    expect(text).toContain('[not stated in source]');
    expect(text).toContain('no publication date printed');
    expect(text).toContain('verified 2026-12-05');
    expect(text).toMatch(/\(Cl\. 7, PDF p\. 3; FAQ Q\.5\)/);
  });

  it('still refuses answers that carry identifiers', () => {
    expect(() => buildResearchedGuide({ courseMode: 'diploma', entryPoint: 'first_year', durationYears: 3, yearOfStudy: 1, aadhaar: '123412341234' }, TODAY)).toThrow();
  });
});
