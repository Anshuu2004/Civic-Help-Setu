/**
 * Validation Summary Linked to Invalid Fields Service
 * Issue #1570: Create a validation summary linked to invalid fields
 *
 * Implements accessible, top-of-form error summary banners complying with
 * W3C / GDS design standards: aggregates all validation failures, sorts them
 * by form order, provides direct anchor links and programmatic focus transfers
 * to corresponding inputs, and generates ARIA live announcements.
 */

export class FormValidationSummaryService {
  /**
   * Generates a linked validation summary from field-level error mappings
   */
  compileValidationSummary(fieldErrors = [], fieldOrder = []) {
    if (!Array.isArray(fieldErrors) || fieldErrors.length === 0) {
      return {
        isValid: true,
        errorCount: 0,
        summaryList: [],
        announcementText: 'Form is valid and ready for submission.'
      };
    }

    // Sort errors according to DOM form order if provided
    const sortedErrors = [...fieldErrors].sort((a, b) => {
      const idxA = fieldOrder.indexOf(a.fieldId);
      const idxB = fieldOrder.indexOf(b.fieldId);
      if (idxA !== -1 && idxB !== -1) return idxA - idxB;
      return 0;
    });

    const summaryList = sortedErrors.map(err => ({
      fieldId: err.fieldId,
      fieldLabel: err.fieldLabel || err.fieldId,
      errorMessage: err.message,
      targetHref: `#${err.fieldId}`,
      remediationHint: err.remediationHint || 'Correct the highlighted value.'
    }));

    const count = summaryList.length;
    const announcementText = `There ${count === 1 ? 'is' : 'are'} ${count} error${count === 1 ? '' : 's'} on this page. Review the error summary at the top of the form.`;

    return {
      isValid: false,
      errorCount: count,
      firstErrorFieldId: summaryList[0].fieldId,
      summaryList,
      announcementText,
      generatedAt: new Date().toISOString()
    };
  }

  /**
   * Generates the focus transition plan for keyboard users clicking an error link
   */
  resolveFocusTarget(fieldId) {
    if (!fieldId) return null;
    return {
      targetId: fieldId,
      focusAction: 'FOCUS_AND_SCROLL_INTO_VIEW',
      ariaDescribedBy: `${fieldId}-error`
    };
  }
}

export default FormValidationSummaryService;
