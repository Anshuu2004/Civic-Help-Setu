/**
 * Review-Before-Submit Application Screen Service
 * Issue #1571: Add a review-before-submit screen for applications
 *
 * Compiles a structured, read-only pre-submission dossier allowing applicants
 * to inspect all entered personal, financial, and residential declarations
 * alongside attached documents and statutory disclaimers before final submission.
 */

export class ReviewBeforeSubmitService {
  /**
   * Generates a pre-submission review package
   */
  compileReviewDossier(applicationData, serviceSchema) {
    if (!applicationData || !serviceSchema) {
      return { success: false, code: 'INVALID_INPUT', message: 'Application data and schema are required.' };
    }

    const { serviceCode, serviceTitle, sections } = serviceSchema;
    const compiledSections = [];
    let totalFields = 0;
    let completedFields = 0;

    for (const section of sections || []) {
      const sectionFields = [];
      for (const field of section.fields || []) {
        totalFields++;
        const rawValue = applicationData[field.key];
        const hasValue = rawValue !== undefined && rawValue !== null && String(rawValue).trim().length > 0;

        if (hasValue) completedFields++;

        sectionFields.push({
          key: field.key,
          label: field.label,
          value: hasValue ? rawValue : '— Not Provided —',
          isMissing: field.mandatory && !hasValue,
          editAnchor: `#edit-section-${section.sectionId}`
        });
      }

      compiledSections.push({
        sectionId: section.sectionId,
        sectionTitle: section.title,
        fields: sectionFields
      });
    }

    const missingMandatoryFields = compiledSections
      .flatMap(s => s.fields)
      .filter(f => f.isMissing);

    const statutoryDeclaration =
      'I hereby declare that all particulars furnished by me in this application are true and correct to the best of my knowledge and belief. I understand that submitting false declarations is punishable under applicable statutes.';

    return {
      success: true,
      serviceCode,
      serviceTitle,
      canSubmit: missingMandatoryFields.length === 0,
      missingCount: missingMandatoryFields.length,
      completionPercentage: totalFields > 0 ? Math.round((completedFields / totalFields) * 100) : 100,
      compiledSections,
      statutoryDeclaration,
      generatedAt: new Date().toISOString()
    };
  }

  /**
   * Validates explicit user consent checkbox before executing final submission
   */
  validateSubmissionConsent(consentChecked) {
    if (!consentChecked) {
      return {
        allowed: false,
        code: 'DECLARATION_NOT_ACCEPTED',
        message: 'You must check the statutory declaration box before submitting your application.'
      };
    }
    return { allowed: true };
  }
}

export default ReviewBeforeSubmitService;
