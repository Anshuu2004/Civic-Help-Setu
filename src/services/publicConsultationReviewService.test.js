import { describe, it, expect, beforeEach } from 'vitest';
import { PublicConsultationReviewService } from './publicConsultationReviewService';

describe('PublicConsultationReviewService', () => {
  let service;

  beforeEach(() => {
    service = new PublicConsultationReviewService();
  });

  const reviewerActor = { actorId: 'rev_policy_01', role: 'REVIEWER' };

  it('clusters comments into thematic groups while preserving full access to individual comments', () => {
    service.createConsultation('CONS-MOBILITY-2026', 'Ward 14 Mobility Masterplan', 'Draft urban transport policy');

    const c1 = service.submitComment('CONS-MOBILITY-2026', {
      text: 'We desperately need wider pedestrian footpaths near the market.',
      authorAlias: 'Local Trader'
    });

    const c2 = service.submitComment('CONS-MOBILITY-2026', {
      text: 'Please install dedicated bicycle lanes along the arterial avenue.',
      authorAlias: 'Student Cyclist'
    });

    const clusterRes = service.clusterCommentsByKeywords('CONS-MOBILITY-2026');
    expect(clusterRes.success).toBe(true);

    const summary = service.getThematicReviewSummary('CONS-MOBILITY-2026');
    expect(summary.totalCommentsSubmitted).toBe(2);

    const pedTheme = summary.themes.find(t => t.themeId === 'THM_PEDESTRIAN_SAFETY');
    expect(pedTheme.totalCommentsCount).toBe(1);
    expect(pedTheme.comments[0].text).toContain('pedestrian footpaths');

    const cycleTheme = summary.themes.find(t => t.themeId === 'THM_CYCLING_LANES');
    expect(cycleTheme.totalCommentsCount).toBe(1);
    expect(cycleTheme.comments[0].text).toContain('bicycle lanes');
  });

  it('allows human reviewers to reassign comments with an attributable rationale', () => {
    service.createConsultation('CONS-WASTE', 'Solid Waste Rules', 'Segregation policy');
    const c1 = service.submitComment('CONS-WASTE', { text: 'Truck noise wakes residents early in the morning.' });

    service.clusterCommentsByKeywords('CONS-WASTE');

    // Reviewer reassigns to general theme with rationale
    const reassign = service.reassignCommentTheme(
      'CONS-WASTE',
      c1.commentId,
      'THM_GENERAL_FEEDBACK',
      reviewerActor,
      'Operational timing issue rather than segregation policy.'
    );

    expect(reassign.success).toBe(true);
    expect(reassign.newTheme).toBe('THM_GENERAL_FEEDBACK');

    const commentRecord = service.consultations.get('CONS-WASTE').comments.get(c1.commentId);
    expect(commentRecord.reassignedBy).toBe('rev_policy_01');
    expect(commentRecord.reassignmentRationale).toContain('Operational timing issue');
  });

  it('blocks unauthorized users from reassigning consultation themes', () => {
    service.createConsultation('CONS-TEST', 'Title', 'Desc');
    const c = service.submitComment('CONS-TEST', { text: 'Some comment text.' });
    service.clusterCommentsByKeywords('CONS-TEST');

    const attack = service.reassignCommentTheme('CONS-TEST', c.commentId, 'THM_GENERAL_FEEDBACK', { role: 'CITIZEN' });
    expect(attack.success).toBe(false);
    expect(attack.code).toBe('UNAUTHORIZED');
  });
});
