import { describe, it, expect } from 'vitest';
import { OFFICIAL_POLICY_PACKAGES, PM_VISHWAKARMA_TRADES, citeFact, getOfficialPackage } from './eligibilityPolicyOfficialRuleSets.js';
import { PM_VISHWAKARMA_RECORDS } from './issue2490PmVishwakarmaEligibilityData.js';
import { ELIGIBILITY_RECORDS as KUSUM } from './issue2499PmKusumEligibilityData.js';
import { SBMU_RECORDS } from './issue2540SbmuIhhlData.js';
import { validatePolicyPackage, OFFICIAL_HOST_SUFFIXES } from '../services/eligibilityPolicyWorkflowService.js';
import { requiredFields, simulate, validateRuleSet } from '../services/versionedEligibilityPolicyService.js';

const leaves = (node, out = []) => {
  if (node.all) node.all.forEach((n) => leaves(n, out));
  else if (node.any) node.any.forEach((n) => leaves(n, out));
  else if (node.not) leaves(node.not, out);
  else out.push(node);
  return out;
};

const allFacts = [...PM_VISHWAKARMA_RECORDS, ...KUSUM, ...SBMU_RECORDS].flatMap((r) => Object.values(r.facts || {}));

describe('official eligibility rule sets converted from the repo records (#2754)', () => {
  it('has three packages that pass the engine and the workflow validation', () => {
    expect(OFFICIAL_POLICY_PACKAGES.map((p) => p.ruleSet.service)).toEqual(['pm-vishwakarma', 'pm-kusum-component-b', 'sbm-urban-household-toilet']);
    for (const pkg of OFFICIAL_POLICY_PACKAGES) {
      expect(validateRuleSet(pkg.ruleSet).ok).toBe(true);
      const v = validatePolicyPackage(JSON.parse(JSON.stringify(pkg)));
      expect(v.errors).toEqual([]);
      expect(v.value.provenance.verificationStatus).toBe('needs_verification');
    }
  });

  it('cites an official https source, locator, quote and verification date for every condition and document', () => {
    for (const pkg of OFFICIAL_POLICY_PACKAGES) {
      const extra = Object.keys(pkg.provenance.extraOfficialHosts || {});
      const cites = [...leaves(pkg.ruleSet.rule).map((l) => pkg.provenance.criteria[l.id]), ...pkg.provenance.documents.map((d) => d.citation)];
      for (const c of cites) {
        expect(c).toBeTruthy();
        const host = new URL(c.sourceUrl).hostname;
        expect(new URL(c.sourceUrl).protocol).toBe('https:');
        expect(OFFICIAL_HOST_SUFFIXES.some((s) => host === s || host.endsWith(`.${s}`)) || extra.includes(host)).toBe(true);
        expect(c.locator.length).toBeGreaterThan(3);
        expect(c.quote.split(/\s+/).length).toBeLessThanOrEqual(40);
        expect(c.lastVerifiedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(c.factRef).toMatch(/^#\d+:[\w-]+:\w+$/);
      }
    }
  });

  it('copies each citation from an existing fact object, so nothing is invented here', () => {
    for (const pkg of OFFICIAL_POLICY_PACKAGES) {
      for (const c of Object.values(pkg.provenance.criteria)) {
        expect(allFacts.some((f) => f.sourceUrl === c.sourceUrl && f.quote === c.quote && f.locator === c.locator)).toBe(true);
      }
    }
    expect(citeFact('#2490', 'pmv-eligibility-and-registration', 'noSuchFact')).toBeNull();
    expect(citeFact('#9999', 'x', 'y')).toBeNull();
  });

  it('lists the 18 trades of Para 2.3, Table 1 from the #2514 records', () => {
    expect(PM_VISHWAKARMA_TRADES).toHaveLength(18);
    expect(PM_VISHWAKARMA_TRADES.every((t) => /^[a-z0-9_]+$/.test(t.value) && t.citation && t.citation.locator.startsWith('Para 2.3, Table 1'))).toBe(true);
    const leaf = leaves(getOfficialPackage('pm-vishwakarma').ruleSet.rule).find((l) => l.id === 'listed-trade');
    expect(leaf.value).toEqual(PM_VISHWAKARMA_TRADES.map((t) => t.value));
  });

  it('keeps jurisdiction, effective-date basis and last-verified date with each package', () => {
    for (const pkg of OFFICIAL_POLICY_PACKAGES) {
      expect(pkg.provenance.jurisdiction.level).toBe('national');
      expect(pkg.provenance.effectiveFromBasis).toMatch(/last read/);
      expect(pkg.provenance.lastVerifiedOn).toBe('2026-12-07');
      expect(pkg.ruleSet.effectiveFrom).toBe('2026-12-07');
    }
    // Only PM-KUSUM has a printed end date (Lok Sabha answer: extended till 31.03.2027).
    expect(getOfficialPackage('pm-kusum-component-b').ruleSet.effectiveTo).toBe('2027-04-01');
    expect(getOfficialPackage('pm-vishwakarma').ruleSet.effectiveTo).toBeUndefined();
    expect(getOfficialPackage('sbm-urban-household-toilet').provenance.effectiveToBasis).toMatch(/no extension order/);
  });

  it('defines a question for every field and translations only for known items', () => {
    for (const pkg of OFFICIAL_POLICY_PACKAGES) {
      expect(Object.keys(pkg.provenance.questions).sort()).toEqual(requiredFields(validateRuleSet(pkg.ruleSet).value));
      const hi = pkg.provenance.translations.hi;
      expect(Object.keys(hi.criteria).sort()).toEqual(leaves(pkg.ruleSet.rule).map((l) => l.id).sort());
    }
  });

  it('passes its own synthetic fixtures, including missing answers giving needs_information', () => {
    for (const pkg of OFFICIAL_POLICY_PACKAGES) {
      const rs = validateRuleSet(pkg.ruleSet).value;
      const sim = simulate(rs, pkg.provenance.fixtures, { asOf: '2026-12-09' });
      expect(sim.mismatches).toEqual([]);
      expect(sim.counts.needs_information).toBeGreaterThan(0);
      expect(pkg.provenance.fixtures.every((f) => f.name.startsWith('synthetic-'))).toBe(true);
    }
  });

  it('never reads Aadhaar or other identity numbers as a rule field', () => {
    for (const pkg of OFFICIAL_POLICY_PACKAGES) {
      expect(leaves(pkg.ruleSet.rule).some((l) => /aadhaar|pan|phone|name/i.test(l.field))).toBe(false);
    }
  });
});
