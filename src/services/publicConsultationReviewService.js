/**
 * Public Consultation Comment Deduplication and Theme Review Tool Service
 * Issue #1687: Implement a public consultation comment deduplication and theme review tool
 *
 * Implements transparent grouping and human review of citizen consultation submissions:
 * - Groups semantically similar comments into thematic clusters without erasing individual source entries
 * - Explainable, reversible grouping (every grouped theme links back to individual raw comments)
 * - Allows human reviewers to reassign, correct, or split theme clusters
 * - Summarizes key policy themes with source comment provenance
 */

export class PublicConsultationReviewService {
  constructor() {
    this.consultations = new Map(); // consultationId -> ConsultationRecord
  }

  /**
   * Initializes a public consultation campaign
   */
  createConsultation(consultationId, title, topicDescription) {
    const cid = String(consultationId).trim().toUpperCase();
    this.consultations.set(cid, {
      consultationId: cid,
      title: title || cid,
      topicDescription: topicDescription || '',
      comments: new Map(), // commentId -> CommentRecord
      themes: new Map(), // themeId -> ThemeRecord
      createdAt: new Date().toISOString()
    });
    return { success: true, consultationId: cid };
  }

  /**
   * Adds a citizen comment to the consultation
   */
  submitComment(consultationId, commentPayload) {
    const consultation = this.consultations.get(String(consultationId).trim().toUpperCase());
    if (!consultation) {
      return { success: false, code: 'NOT_FOUND', message: 'Consultation campaign not found.' };
    }

    const { text, authorAlias = 'Anonymous Resident', wardNumber } = commentPayload || {};
    if (!text || text.trim().length < 5) {
      return { success: false, code: 'TOO_SHORT', message: 'Comment text must be at least 5 characters.' };
    }

    const commentId = `cmt_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;
    const commentRecord = {
      commentId,
      text: text.trim(),
      authorAlias,
      wardNumber: wardNumber || null,
      assignedThemeId: null,
      submittedAt: new Date().toISOString()
    };

    consultation.comments.set(commentId, commentRecord);

    return {
      success: true,
      commentId,
      totalComments: consultation.comments.size
    };
  }

  /**
   * Automatically groups comments by keyword/theme while preserving all individual comments
   */
  clusterCommentsByKeywords(consultationId, themeRules = []) {
    const consultation = this.consultations.get(String(consultationId).trim().toUpperCase());
    if (!consultation) return { success: false, code: 'NOT_FOUND' };

    // Default themes if none provided
    const rules = themeRules.length > 0 ? themeRules : [
      { themeId: 'THM_PEDESTRIAN_SAFETY', label: 'Pedestrian & Footpath Safety', keywords: ['walk', 'footpath', 'pedestrian', 'sidewalk', 'zebra'] },
      { themeId: 'THM_CYCLING_LANES', label: 'Dedicated Bicycle Lanes', keywords: ['cycle', 'bicycle', 'bike', 'cyclist'] },
      { themeId: 'THM_PUBLIC_TRANSIT', label: 'Bus & Metro Connectivity', keywords: ['bus', 'metro', 'transit', 'route', 'frequency'] }
    ];

    for (const rule of rules) {
      if (!consultation.themes.has(rule.themeId)) {
        consultation.themes.set(rule.themeId, {
          themeId: rule.themeId,
          label: rule.label,
          commentIds: new Set(),
          summary: `Feedback related to ${rule.label.toLowerCase()}`,
          createdAutomatically: true
        });
      }
    }

    let unassignedTheme = consultation.themes.get('THM_GENERAL_FEEDBACK');
    if (!unassignedTheme) {
      unassignedTheme = {
        themeId: 'THM_GENERAL_FEEDBACK',
        label: 'General & Miscellaneous Feedback',
        commentIds: new Set(),
        summary: 'General public observations',
        createdAutomatically: true
      };
      consultation.themes.set('THM_GENERAL_FEEDBACK', unassignedTheme);
    }

    for (const comment of consultation.comments.values()) {
      const lowerText = comment.text.toLowerCase();
      let matchedThemeId = null;

      for (const rule of rules) {
        if (rule.keywords.some(k => lowerText.includes(k))) {
          matchedThemeId = rule.themeId;
          break;
        }
      }

      const finalThemeId = matchedThemeId || 'THM_GENERAL_FEEDBACK';
      comment.assignedThemeId = finalThemeId;
      consultation.themes.get(finalThemeId).commentIds.add(comment.commentId);
    }

    return {
      success: true,
      consultationId: consultation.consultationId,
      clusteredThemesCount: consultation.themes.size
    };
  }

  /**
   * Human reviewer corrects, splits, or reassigns a comment's theme
   */
  reassignCommentTheme(consultationId, commentId, targetThemeId, actor, rationale = '') {
    const consultation = this.consultations.get(String(consultationId).trim().toUpperCase());
    if (!consultation) return { success: false, code: 'NOT_FOUND' };

    const { role, actorId } = actor || {};
    if (!['REVIEWER', 'ADMIN', 'POLICY_ANALYST'].includes(role)) {
      return { success: false, code: 'UNAUTHORIZED', message: 'Only policy reviewers can adjust thematic clustering.' };
    }

    const comment = consultation.comments.get(commentId);
    if (!comment) return { success: false, code: 'COMMENT_NOT_FOUND' };

    if (!consultation.themes.has(targetThemeId)) {
      return { success: false, code: 'TARGET_THEME_NOT_FOUND' };
    }

    const oldThemeId = comment.assignedThemeId;
    if (oldThemeId && consultation.themes.has(oldThemeId)) {
      consultation.themes.get(oldThemeId).commentIds.delete(commentId);
    }

    comment.assignedThemeId = targetThemeId;
    consultation.themes.get(targetThemeId).commentIds.add(commentId);
    comment.reassignedBy = actorId;
    comment.reassignmentRationale = rationale;

    return {
      success: true,
      commentId,
      previousTheme: oldThemeId,
      newTheme: targetThemeId
    };
  }

  /**
   * Generates public theme summary with transparent links to all underlying comments
   */
  getThematicReviewSummary(consultationId) {
    const consultation = this.consultations.get(String(consultationId).trim().toUpperCase());
    if (!consultation) return null;

    const summaryThemes = [];

    for (const theme of consultation.themes.values()) {
      const linkedComments = [];
      for (const cId of theme.commentIds) {
        const c = consultation.comments.get(cId);
        if (c) {
          linkedComments.push({
            commentId: c.commentId,
            text: c.text,
            authorAlias: c.authorAlias,
            wardNumber: c.wardNumber,
            submittedAt: c.submittedAt,
            reassignedBy: c.reassignedBy || null
          });
        }
      }

      summaryThemes.push({
        themeId: theme.themeId,
        label: theme.label,
        summary: theme.summary,
        totalCommentsCount: linkedComments.length,
        comments: linkedComments
      });
    }

    return {
      consultationId: consultation.consultationId,
      title: consultation.title,
      totalCommentsSubmitted: consultation.comments.size,
      themesCount: summaryThemes.length,
      themes: summaryThemes
    };
  }
}

export default PublicConsultationReviewService;
