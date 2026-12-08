// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import EligibilityExplanationTrailPage from './EligibilityExplanationTrailPage.jsx';
import { ELIGIBILITY_RULE_VERSIONS } from '../data/eligibilityRuleVersions.js';
import { evaluateAllSchemes } from '../services/assessmentStorage.js';
import { applyCriteria } from '../services/eligibilityCriteria.js';
import { createApplicantProfile, setActiveProfileId } from '../services/applicantProfileService.js';
import {
  buildExplanationRecord,
  listExplanationRecords,
  saveExplanationRecord,
} from '../services/eligibilityExplanationTrailService.js';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const PROFILE = { age: 40, annualIncome: 90000, employment: 'farmer', category: 'ST', ownsAgriculturalLand: true, hasAadhaar: true };
const keep = (applicantId) => {
  const evaluations = evaluateAllSchemes(PROFILE).map((item) => applyCriteria(item, PROFILE));
  saveExplanationRecord(buildExplanationRecord({ evaluations, profile: PROFILE, applicantId }).record);
};
const V2 = {
  ...ELIGIBILITY_RULE_VERSIONS,
  'pm-kisan': {
    ...ELIGIBILITY_RULE_VERSIONS['pm-kisan'],
    current: '2',
    history: [...ELIGIBILITY_RULE_VERSIONS['pm-kisan'].history, { version: '2', date: '2027-01-15', note: 'Income limit changed.' }],
  },
};

let root;
let host;
const render = (props = {}) => {
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  act(() =>
    root.render(
      <MemoryRouter>
        <EligibilityExplanationTrailPage {...props} />
      </MemoryRouter>
    )
  );
};
const status = () => host.querySelector('p[role="status"]');
const buttonNamed = (name) => [...host.querySelectorAll('button')].find((button) => button.textContent === name);

describe('EligibilityExplanationTrailPage', () => {
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    localStorage.clear();
  });

  it('explains the empty state and disables export and delete', () => {
    render();
    expect(status().textContent).toBe('No records for Primary Applicant (Self).');
    expect(host.querySelector('a[href="/eligibility"]')).not.toBeNull();
    expect(buttonNamed('Export as JSON').disabled).toBe(true);
    expect(buttonNamed('Delete all records').disabled).toBe(true);
  });

  it('shows rule changes, sources and answers for the active applicant only', () => {
    const parent = createApplicantProfile({ name: 'Parent', relationship: 'parent' });
    setActiveProfileId('prof_self');
    keep('prof_self');
    keep(parent.id);
    render({ versions: V2 });

    expect(host.querySelectorAll('article')).toHaveLength(1);
    expect(host.querySelector('[role="note"]:not(aside)').textContent).toContain('for 1 scheme: PM Kisan Samman Nidhi');
    const summaries = [...host.querySelectorAll('summary')].map((summary) => summary.textContent);
    expect(summaries[0]).toContain('PM Kisan Samman Nidhi');
    expect(summaries[0]).toContain('rule set v1, now v2');
    expect(host.textContent).toContain('v2 (2027-01-15): Income limit changed.');
    expect(host.textContent).toContain('No official source is listed in this app for this scheme.');
    expect(host.textContent).toContain('Owns agricultural land: Yes');
    expect(host.textContent).not.toContain('90000');

    const select = host.querySelector('#trail-applicant');
    act(() => {
      select.value = parent.id;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(status().textContent).toBe('1 record for Parent.');
  });

  it('deletes one record and moves focus to the status line', () => {
    keep('prof_self');
    keep('prof_self');
    render();
    act(() => host.querySelector('article button').click());
    expect(status().textContent).toMatch(/^Deleted the record from .+ 1 record for Primary Applicant \(Self\)\.$/);
    expect(document.activeElement).toBe(status());
    expect(listExplanationRecords('prof_self')).toHaveLength(1);
  });

  it('asks before deleting every record', () => {
    keep('prof_self');
    keep('prof_self');
    render();
    act(() => buttonNamed('Delete all records').click());
    expect(host.querySelector('#trail-confirm-clear').textContent).toContain('Delete all 2 records');
    act(() => buttonNamed('Cancel').click());
    expect(listExplanationRecords('prof_self')).toHaveLength(2);

    act(() => buttonNamed('Delete all records').click());
    act(() => buttonNamed('Yes, delete all').click());
    expect(status().textContent).toBe('Deleted 2 records. No records for Primary Applicant (Self).');
    expect(listExplanationRecords('prof_self')).toEqual([]);
  });
});
