import { describe, it, expect, beforeEach } from 'vitest';
import { TrustedContactAccessSavedDraftsService, ACCESS_REQUEST_STATUS } from './trustedContactAccessSavedDraftsService';

describe('TrustedContactAccessSavedDraftsService', () => {
  let service;

  beforeEach(() => {
    service = new TrustedContactAccessSavedDraftsService(48);
  });

  it('allows owner to block unauthorized surrogate access during grace period', () => {
    service.saveDraft('draft_pension_1', 'cit_owner_1', { scheme: 'IGNOAPS', step: 3 });

    service.designateTrustedContact({
      citizenId: 'cit_owner_1',
      nomineeId: 'nominee_relative',
      relationship: 'Son',
      draftId: 'draft_pension_1'
    });

    const req = service.requestAccess({
      nomineeId: 'nominee_relative',
      citizenId: 'cit_owner_1',
      draftId: 'draft_pension_1'
    });

    expect(req.status).toBe(ACCESS_REQUEST_STATUS.PENDING_GRACE_PERIOD);

    // Owner cancels
    service.cancelRequestByOwner(req.requestId, 'cit_owner_1');

    expect(() => {
      service.accessDraft(req.requestId, 'nominee_relative');
    }).toThrow(/Request was rejected by the account owner/);
  });

  it('rejects un-designated nominee requests immediately', () => {
    expect(() => {
      service.requestAccess({
        nomineeId: 'stranger_bob',
        citizenId: 'cit_owner_2',
        draftId: 'draft_xyz'
      });
    }).toThrow(/Nominee is not designated for this draft/);
  });
});
