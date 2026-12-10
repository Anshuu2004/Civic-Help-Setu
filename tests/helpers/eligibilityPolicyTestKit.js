/**
 * Shared test set-up for the eligibility policy workflow (#2754). All people, answers
 * and the State-level variant below are SYNTHETIC. The variant copies an official
 * package and only changes its service id and jurisdiction, to test area rules.
 */
import { OFFICIAL_POLICY_PACKAGES } from '../../src/data/eligibilityPolicyOfficialRuleSets.js';

export const NOW = Date.parse('2026-12-09T10:00:00Z');

export const ACTORS = Object.freeze({
  author: { ref: 'act-author-a', role: 'author', scope: '*' },
  authorKa: { ref: 'act-author-ka', role: 'author', scope: 'Karnataka' },
  approver: { ref: 'act-approver-a', role: 'approver', scope: '*' },
  approverKa: { ref: 'act-approver-ka', role: 'approver', scope: 'Karnataka' },
  officerKa: { ref: 'act-officer-ka1', role: 'officer', scope: 'Karnataka' },
  officerKa2: { ref: 'act-officer-ka2', role: 'officer', scope: 'Karnataka' },
  officerMh: { ref: 'act-officer-mh', role: 'officer', scope: 'Maharashtra' },
  citizen: { ref: 'act-citizen-1', role: 'citizen', scope: '' },
  citizen2: { ref: 'act-citizen-2', role: 'citizen', scope: '' },
});

export const clonePackage = (service) => JSON.parse(JSON.stringify(OFFICIAL_POLICY_PACKAGES.find((p) => p.ruleSet.service === service)));

/** A one-State copy of the PM-KUSUM package, for area tests. */
export function stateVariant(state = 'Karnataka', service = 'demo-state-pump') {
  const pkg = clonePackage('pm-kusum-component-b');
  pkg.ruleSet.service = service;
  pkg.ruleSet.id = `${service}-rules`;
  pkg.provenance.jurisdiction = { level: 'state', states: [state], districts: [], localBody: '' };
  return pkg;
}

export const VISHWAKARMA_OK = Object.freeze({
  age: 34,
  trade: 'carpenter',
  selfEmployedUnorganised: true,
  similarCreditLoan: 'none',
  familyMemberRegistered: false,
  governmentServiceInFamily: false,
});

export const KUSUM_OK = Object.freeze({
  applicantType: 'individual_farmer',
  forIrrigation: true,
  gridPumpOnLand: false,
  systemAlreadyInstalled: false,
  pumpPlan: 'replace_diesel',
  inDarkZone: false,
});

/** Import, review, approve and publish every official package. */
export async function publishAllOfficial(workflow, { author = ACTORS.author, approver = ACTORS.approver } = {}) {
  const { created } = await workflow.importOfficialPackages(author);
  for (const { service, version } of created) {
    await workflow.submitForReview(author, service, version);
    await workflow.reviewVersion(approver, service, version, { decision: 'approve', reason: 'Every condition checked against its source.', sourcesChecked: true });
    await workflow.publishVersion(approver, service, version);
  }
  return created;
}

export async function publishPackage(workflow, pkg, { author = ACTORS.author, approver = ACTORS.approver } = {}) {
  const draft = await workflow.createDraft(author, { package: pkg });
  await workflow.submitForReview(author, draft.service, draft.version);
  await workflow.reviewVersion(approver, draft.service, draft.version, { decision: 'approve', reason: 'Every condition checked against its source.', sourcesChecked: true });
  return workflow.publishVersion(approver, draft.service, draft.version);
}
