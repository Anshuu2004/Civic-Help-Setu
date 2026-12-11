// @vitest-environment jsdom
/**
 * Page tests for the consent, review, correction, deletion and recovery controls added to the
 * evidence bundle workspace (#2766). All data is SYNTHETIC.
 */
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ auth: { user: null } }));
vi.mock('../context/AuthContext', () => ({ useAuth: () => mocks.auth, useOptionalAuth: () => mocks.auth }));

import VerifiableEvidenceBundleWorkspace from './VerifiableEvidenceBundleWorkspace.jsx';
import { createNewBundle, addEvidenceEntry, getBundle } from '../services/verifiableEvidenceBundleService.js';
import { clearAllEvidenceData } from '../services/verifiableEvidenceBundleStorage.js';
import {
  CUSTODY_EVENT_TYPES,
  CONSENT_PURPOSES,
  REVIEW_DECISIONS,
  clearCustodyLedgers,
  getCustodyLedger,
  getCustodyDeletionRecords,
  recordCustodyEvent,
  grantEvidenceConsent,
  recordReviewDecision,
  fileEvidenceAppeal,
  recordAppealOutcome,
} from '../services/evidenceCustodyLedgerExtension.js';
import { EVIDENCE_SOURCE_TYPES, PROVENANCE_TIERS } from '../data/verifiableEvidenceBundleContract.js';

vi.setConfig({ testTimeout: 30000 });

const OWNER = 'citizen-ui-1';
const REVIEWER = 'reviewer-ui-a';

let container;
let root;

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.clear();
  clearAllEvidenceData();
  clearCustodyLedgers();
  mocks.auth = { user: { id: OWNER } };
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete URL.createObjectURL;
  delete URL.revokeObjectURL;
});

const tick = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
// Time-based, not tick-based: hashing is async and slower when other test files run in parallel.
async function waitFor(check, label = 'condition', timeoutMs = 15000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (check()) return;
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });
  }
  if (check()) return;
  throw new Error(`timed out waiting for ${label}; page text: ${container.textContent.slice(0, 800)}`);
}
const text = () => container.textContent;
const byId = (id) => {
  const el = container.querySelector(`#${id}`);
  if (!el) throw new Error(`no element #${id}`);
  return el;
};
const button = (label, exact = false) => {
  const found = [...container.querySelectorAll('button')].find((b) =>
    exact ? b.textContent.trim() === label : b.textContent.includes(label)
  );
  if (!found) throw new Error(`button not found: ${label}`);
  return found;
};
const click = async (el) => {
  await act(async () => {
    el.click();
  });
  await tick();
};
const setValue = async (el, value) => {
  const proto =
    el.tagName === 'SELECT' ? HTMLSelectElement.prototype : el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
    el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  });
};
const alertText = () => [...container.querySelectorAll('[role="alert"]')].map((n) => n.textContent).join(' ');

/** A bundle stored for `storageUser`, captured by OWNER (a reviewer holds an imported copy). */
async function seedBundle(storageUser = OWNER) {
  const bundle = createNewBundle({ id: 'GRV-UI-2766', title: 'Synthetic water leak complaint' }, storageUser);
  const { addedEntry } = await addEvidenceEntry(
    bundle.bundleId,
    {
      title: 'Leak photo',
      source: EVIDENCE_SOURCE_TYPES.CITIZEN_PHOTO,
      provenanceTier: PROVENANCE_TIERS.CITIZEN_ASSERTION,
      userAnnotation: 'Pipe leaking near the school gate',
    },
    storageUser,
    'synthetic-leak-bytes'
  );
  await recordCustodyEvent({
    bundleId: bundle.bundleId,
    entryId: addedEntry.entryId,
    eventType: CUSTODY_EVENT_TYPES.CAPTURED,
    actorId: OWNER,
    rationale: 'Captured leak photo',
    originalHash: addedEntry.entryHash,
    resultingHash: addedEntry.entryHash,
  });
  return { bundleId: bundle.bundleId, entry: addedEntry };
}

async function render(expectedEvents) {
  await act(async () => root.render(<VerifiableEvidenceBundleWorkspace />));
  await waitFor(() => text().includes(`Chain-of-Custody Ledger (${expectedEvents} events)`), 'custody ledger load');
}

describe('VerifiableEvidenceBundleWorkspace governance controls (#2766)', () => {
  it('loads the custody ledger on open and records versioned consent with its history', async () => {
    const { bundleId } = await seedBundle();
    await render(1);
    expect(container.querySelector('#custody-governance-title').textContent).toBe('Consent, review and custody rules');
    expect(text()).toContain('It does not show who recorded it');
    expect(text()).toContain('No active consent for this purpose.');
    expect(button('Export for this purpose').disabled).toBe(true);
    for (const id of ['custody-consent-purpose', 'custody-review-action', 'custody-correction-reason', 'custody-paper-ref']) {
      expect(container.querySelector(`label[for="${id}"]`)).not.toBeNull();
    }

    await click(button('Give consent'));
    await waitFor(() => text().includes('Chain-of-Custody Ledger (2 events)'), 'consent event');
    expect(text()).toContain('Review by a civic reviewer, version 1: Active');

    await setValue(byId('custody-withdraw-reason'), 'Changed my mind');
    await click(button('Withdraw consent'));
    await waitFor(() => text().includes('Chain-of-Custody Ledger (3 events)'), 'withdrawal event');
    expect(text()).toContain('version 1: Withdrawn');
    expect(text()).toContain('Changed my mind');
    expect(getCustodyLedger(bundleId).map((e) => e.eventType)).toEqual(['CAPTURED', 'CONSENT_GRANTED', 'CONSENT_WITHDRAWN']);
  });

  it('lets a signed-in reviewer record a decision and shows the owner why they cannot review their own evidence', async () => {
    const { bundleId, entry } = await seedBundle(REVIEWER);
    await grantEvidenceConsent({ bundleId, ownerId: OWNER, scopeUserId: REVIEWER, purpose: CONSENT_PURPOSES.REVIEWER_VERIFICATION });
    mocks.auth = { user: { id: REVIEWER } };
    await render(2);

    await setValue(byId('custody-review-decision'), REVIEW_DECISIONS.CORRECTION_REQUESTED);
    await click(button('Record step'));
    expect(alertText()).toMatch(/needs a reason/);

    await setValue(byId('custody-review-reason'), 'Please add the nearest landmark');
    await click(button('Record step'));
    await waitFor(() => text().includes('Reviewed: correction requested'), 'review badge');
    expect(text()).toContain(`#1 Leak photo: Correction requested by ${REVIEWER} (not signed)`);
    expect(getCustodyLedger(bundleId).at(-1)).toMatchObject({ eventType: 'REVIEW_DECISION', actorId: REVIEWER, entryId: entry.entryId });
    expect(text()).toContain(`By ${REVIEWER} as reviewer | Not signed`);
  });

  it('refuses self-review and asks signed-out users to sign in before deciding', async () => {
    const { bundleId } = await seedBundle();
    await grantEvidenceConsent({ bundleId, ownerId: OWNER, purpose: CONSENT_PURPOSES.REVIEWER_VERIFICATION });
    await render(2);
    await click(button('Record step'));
    expect(alertText()).toMatch(/captured or owns this evidence and cannot review it/);
    expect(getCustodyLedger(bundleId)).toHaveLength(2);

    await act(async () => root.unmount());
    root = createRoot(container);
    mocks.auth = { user: null };
    const anon = await seedBundle('anonymous_local');
    expect(anon.bundleId).toBeTruthy();
    await act(async () => root.render(<VerifiableEvidenceBundleWorkspace />));
    await waitFor(() => text().includes('Consent, review and custody rules'), 'panel');
    expect(text()).toContain('Sign in to record review or appeal decisions');
  });

  it('adds a corrected version that keeps the original and credits the reviewer who asked', async () => {
    const { bundleId, entry } = await seedBundle();
    await grantEvidenceConsent({ bundleId, ownerId: OWNER, purpose: CONSENT_PURPOSES.REVIEWER_VERIFICATION });
    await recordReviewDecision({
      bundleId,
      entryId: entry.entryId,
      scopeUserId: OWNER,
      reviewerId: REVIEWER,
      decision: REVIEW_DECISIONS.CORRECTION_REQUESTED,
      reason: 'Please add the nearest landmark',
    });
    await render(3);

    await setValue(byId('custody-correction-note'), 'Pipe leaking near the school gate, opposite the bus stop');
    await setValue(byId('custody-correction-reason'), 'Added the landmark as asked');
    await click(button('Add corrected version'));
    await waitFor(() => text().includes('Replaced by correction #2 (kept for the record)'), 'supersession badge');

    expect(text()).toContain('Correction, version 2');
    expect(text()).toContain(`asked for by ${REVIEWER}`);
    expect(text()).toContain('Version 2: entry #2 Leak photo (current)');
    const stored = getBundle(bundleId, OWNER);
    expect(stored.entries).toHaveLength(2);
    expect(stored.entries[0].entryHash).toBe(entry.entryHash);
    expect(getCustodyLedger(bundleId).at(-1)).toMatchObject({ eventType: 'SUPERSEDED', entryId: entry.entryId });
    expect(text()).toContain('Rules check: all recorded steps follow the rules.');
  });

  it('deletes a bundle with its ledger and a deletion record, but not while an appeal is pending', async () => {
    const { bundleId, entry } = await seedBundle();
    await grantEvidenceConsent({ bundleId, ownerId: OWNER, purpose: CONSENT_PURPOSES.REVIEWER_VERIFICATION });
    await recordReviewDecision({ bundleId, entryId: entry.entryId, scopeUserId: OWNER, reviewerId: REVIEWER, decision: REVIEW_DECISIONS.REJECTED, reason: 'Wrong location' });
    await fileEvidenceAppeal({ bundleId, entryId: entry.entryId, appellantId: OWNER, reason: 'Location is correct' });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    await render(4);
    expect(text()).toContain('Reviewed: rejected, appeal pending');

    await click(button('Delete', true));
    expect(alertText()).toMatch(/appeal is pending/);
    expect(getBundle(bundleId, OWNER)).not.toBeNull();

    await recordAppealOutcome({
      bundleId,
      entryId: entry.entryId,
      scopeUserId: OWNER,
      officerId: 'appeal-officer-ui',
      outcome: 'DECISION_REVERSED',
      reason: 'Location confirmed on the map',
    });
    await click(button('Delete', true));
    await waitFor(() => text().includes('No Evidence Bundles Created Yet'), 'bundle removed');
    expect(getBundle(bundleId, OWNER)).toBeNull();
    expect(getCustodyDeletionRecords()).toEqual([expect.objectContaining({ bundleId, deletedBy: OWNER })]);
  });

  it('copies a paper custody record, downloads a backup and checks on the server', async () => {
    const { bundleId } = await seedBundle();
    const created = [];
    URL.createObjectURL = vi.fn((blob) => {
      created.push(blob);
      return 'blob:custody';
    });
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const fetchMock = vi.fn().mockResolvedValue({
      status: 200,
      headers: { get: () => null },
      json: async () => ({ verified: true, governanceVerification: { isValid: true } }),
    });
    vi.stubGlobal('fetch', fetchMock);
    await render(1);

    await setValue(byId('custody-paper-ref'), 'CF/2026/0042');
    await setValue(byId('custody-paper-time'), '2026-12-01T09:30');
    await setValue(byId('custody-paper-note'), 'Handed printed photo to the ward clerk');
    await click(button('Copy into the ledger'));
    await waitFor(() => text().includes('Copied from paper form CF/2026/0042'), 'paper event');
    expect(getCustodyLedger(bundleId).at(-1).metadata.manualFallback.paperReference).toBe('CF/2026/0042');

    await click(button('Download custody backup'));
    expect(created).toHaveLength(1);
    expect(JSON.parse(await created[0].text())).toMatchObject({ backupType: 'CIVIC_EVIDENCE_CUSTODY_LEDGER_BACKUP', bundleId, eventCount: 2 });

    await click(button('Check on the server'));
    await waitFor(() => text().includes('Server result: integrity verified; rules followed.'), 'server check');
    expect(fetchMock).toHaveBeenCalledWith('/api/verifiable-evidence-bundles', expect.objectContaining({ method: 'POST' }));
  });
});
