// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import EligibilityExplanationRecordPanel from './EligibilityExplanationRecordPanel.jsx';
import { evaluateAllSchemes } from '../../services/assessmentStorage.js';
import { applyCriteria } from '../../services/eligibilityCriteria.js';
import { TRAIL_STORAGE_KEY, listExplanationRecords } from '../../services/eligibilityExplanationTrailService.js';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const PROFILE = { age: 30, annualIncome: 200000, employment: 'salaried', category: 'OBC', hasAadhaar: true, hasPan: true };
const evaluations = evaluateAllSchemes(PROFILE).map((item) => applyCriteria(item, PROFILE));
let root;
let host;

const render = (props = {}) => {
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  act(() =>
    root.render(
      <MemoryRouter>
        <EligibilityExplanationRecordPanel evaluations={evaluations} profile={PROFILE} applicantId="prof_self" {...props} />
      </MemoryRouter>
    )
  );
};
const button = () => host.querySelector('button');

describe('EligibilityExplanationRecordPanel', () => {
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('shows the rule version and answers behind each result before anything is stored', () => {
    render();
    expect(host.querySelector('details').textContent).toContain('PM Kisan Samman Nidhi: rule set v1');
    expect(host.textContent).toContain('Annual family income (Answered (value not stored))');
    expect(host.textContent).not.toContain('200000');
    expect(localStorage.getItem(TRAIL_STORAGE_KEY)).toBeNull();
    expect(host.querySelector('a').getAttribute('href')).toBe('/eligibility/explanation-trail');
  });

  it('keeps one record per run and announces it', () => {
    render();
    act(() => button().click());
    act(() => button().click());
    expect(host.querySelector('[role="status"]').textContent).toBe('Explanation record kept on this device.');
    expect(button().textContent).toBe('Record kept');
    expect(button().getAttribute('aria-disabled')).toBe('true');
    expect(listExplanationRecords('prof_self')).toHaveLength(1);
  });

  it('reports a storage failure instead of claiming the record was kept', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    render();
    act(() => button().click());
    expect(host.querySelector('[role="alert"]').textContent).toContain('not letting the app store data');
    expect(host.querySelector('[role="status"]').textContent).toBe('');
    expect(button().textContent).toBe('Keep explanation record');
  });
});
