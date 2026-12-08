import { describe, it, expect, beforeEach } from 'vitest';
import { ConsultationFeedbackGroupingReviewToolService, FEEDBACK_SENTIMENT } from './consultationFeedbackGroupingReviewToolService';

describe('ConsultationFeedbackGroupingReviewToolService', () => {
  let service;

  beforeEach(() => {
    service = new ConsultationFeedbackGroupingReviewToolService();
  });

  it('aggregates and groups public consultation comments by sentiment and themes', () => {
    service.createConsultation({
      consultationId: 'master-plan-2035',
      title: 'Revised Comprehensive Master Plan 2035 (Draft)',
      closingDate: '2026-12-31'
    });

    service.submitFeedback('master-plan-2035', {
      theme: 'green_spaces',
      sentiment: FEEDBACK_SENTIMENT.OBJECTION,
      commentText: 'Do not rezone park buffer zones into commercial transit corridors.'
    });

    service.submitFeedback('master-plan-2035', {
      theme: 'green_spaces',
      sentiment: FEEDBACK_SENTIMENT.AMENDMENT_SUGGESTION,
      commentText: 'Increase mandatory tree canopy ratio for commercial developments.'
    });

    service.submitFeedback('master-plan-2035', {
      theme: 'transit',
      sentiment: FEEDBACK_SENTIMENT.SUPPORT,
      commentText: 'Support dedicated bus rapid lanes on outer ring roads.'
    });

    const report = service.generateConsultationReport('master-plan-2035');
    expect(report.totalFeedbackCount).toBe(3);
    expect(report.sentimentSummary[FEEDBACK_SENTIMENT.OBJECTION]).toBe(1);
    expect(report.sentimentSummary[FEEDBACK_SENTIMENT.SUPPORT]).toBe(1);

    const greenCluster = report.thematicBreakdown.find(t => t.theme === 'green_spaces');
    expect(greenCluster.totalComments).toBe(2);
  });
});
