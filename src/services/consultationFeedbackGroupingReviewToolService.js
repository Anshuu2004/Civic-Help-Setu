/**
 * consultationFeedbackGroupingReviewToolService.js
 *
 * Consultation Feedback Grouping and Review Tool (#1706)
 * Collects, clusters, and synthesizes public comments on proposed civic policies, master plans, and draft bylaws:
 * - Keyword and thematic categorization (e.g., Environment & Green Spaces, Traffic & Parking, Pedestrian Safety, Commercial Zoning)
 * - Sentiment grouping (Supportive, Concerned, Objections, Constructive Amendments)
 * - Generates structured public consultation outcome summaries with transparency metrics
 */

export const FEEDBACK_SENTIMENT = {
  SUPPORT: 'SUPPORT',
  OBJECTION: 'OBJECTION',
  CONCERN: 'CONCERN',
  AMENDMENT_SUGGESTION: 'AMENDMENT_SUGGESTION'
};

export class ConsultationFeedbackGroupingReviewToolService {
  constructor() {
    this.consultations = new Map();
  }

  /**
   * Initializes a public consultation subject.
   */
  createConsultation({ consultationId, title, draftDocumentUrl, closingDate }) {
    if (!consultationId || !title) {
      throw new Error('consultationId and title are required.');
    }

    const consultation = {
      consultationId,
      title,
      draftDocumentUrl: draftDocumentUrl || 'N/A',
      closingDate,
      feedbackSubmissions: [],
      createdAt: new Date().toISOString()
    };

    this.consultations.set(consultationId, consultation);
    return consultation;
  }

  /**
   * Submits a citizen comment/feedback entry.
   */
  submitFeedback(consultationId, { feedbackId, citizenHash = 'anon', theme, sentiment = FEEDBACK_SENTIMENT.CONCERN, commentText, clauseReference }) {
    const consultation = this.consultations.get(consultationId);
    if (!consultation) {
      throw new Error(`Consultation '${consultationId}' not found.`);
    }

    if (!commentText) {
      throw new Error('commentText is required.');
    }

    const submission = {
      feedbackId: feedbackId || `fb_${Date.now()}_${Math.random().toString(36).substring(2, 5)}`,
      citizenHash,
      theme: (theme || 'general_governance').toLowerCase().trim(),
      sentiment,
      commentText,
      clauseReference: clauseReference || 'General',
      submittedAt: new Date().toISOString()
    };

    consultation.feedbackSubmissions.push(submission);
    return submission;
  }

  /**
   * Generates a clustered review report grouped by theme and sentiment.
   */
  generateConsultationReport(consultationId) {
    const consultation = this.consultations.get(consultationId);
    if (!consultation) {
      throw new Error(`Consultation '${consultationId}' not found.`);
    }

    const submissions = consultation.feedbackSubmissions;
    const totalSubmissions = submissions.length;

    const sentimentCounts = {
      [FEEDBACK_SENTIMENT.SUPPORT]: 0,
      [FEEDBACK_SENTIMENT.OBJECTION]: 0,
      [FEEDBACK_SENTIMENT.CONCERN]: 0,
      [FEEDBACK_SENTIMENT.AMENDMENT_SUGGESTION]: 0
    };

    const thematicClusters = {};

    for (const sub of submissions) {
      if (sentimentCounts[sub.sentiment] !== undefined) {
        sentimentCounts[sub.sentiment] += 1;
      }

      if (!thematicClusters[sub.theme]) {
        thematicClusters[sub.theme] = {
          theme: sub.theme,
          totalComments: 0,
          sampleExcerpts: []
        };
      }

      thematicClusters[sub.theme].totalComments += 1;
      if (thematicClusters[sub.theme].sampleExcerpts.length < 3) {
        thematicClusters[sub.theme].sampleExcerpts.push(sub.commentText);
      }
    }

    return {
      consultationId: consultation.consultationId,
      title: consultation.title,
      totalFeedbackCount: totalSubmissions,
      sentimentSummary: sentimentCounts,
      thematicBreakdown: Object.values(thematicClusters),
      generatedAt: new Date().toISOString()
    };
  }
}

export const consultationFeedbackGroupingReviewToolService = new ConsultationFeedbackGroupingReviewToolService();
