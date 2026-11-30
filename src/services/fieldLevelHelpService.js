/**
 * Field-Level Help Content Service for Civic Application Forms
 * Issue #1569: Add field-level help content to civic application forms
 *
 * Provides contextual tooltips, statutory guidelines, exemplar formats,
 * common mistake warnings, and vernacular help translations for complex
 * input fields across civic application forms.
 */

export class FieldLevelHelpService {
  constructor(initialHelpCatalog = {}) {
    this.helpCatalog = new Map(Object.entries(initialHelpCatalog));
  }

  /**
   * Registers help content for a form field
   */
  registerFieldHelp(fieldKey, helpData) {
    if (!fieldKey || !helpData) {
      return { success: false, code: 'INVALID_INPUT' };
    }

    const key = String(fieldKey).trim().toLowerCase();
    const record = {
      fieldKey: key,
      fieldLabel: helpData.fieldLabel || key,
      shortHint: helpData.shortHint || '',
      statutoryReference: helpData.statutoryReference || null,
      officialSource: helpData.officialSource || null,
      examples: helpData.examples || [],
      commonMistakes: helpData.commonMistakes || [],
      vernacularHelp: helpData.vernacularHelp || {},
      updatedAt: new Date().toISOString()
    };

    this.helpCatalog.set(key, record);
    return { success: true, fieldKey: key, record };
  }

  /**
   * Retrieves localized help content for a form field
   */
  getFieldHelp(fieldKey, language = 'en') {
    if (!fieldKey) return null;
    const key = String(fieldKey).trim().toLowerCase();
    const entry = this.helpCatalog.get(key);
    if (!entry) return null;

    let localizedHint = entry.shortHint;
    if (language !== 'en' && entry.vernacularHelp && entry.vernacularHelp[language]) {
      localizedHint = entry.vernacularHelp[language];
    }

    return {
      fieldKey: entry.fieldKey,
      fieldLabel: entry.fieldLabel,
      hint: localizedHint,
      statutoryReference: entry.statutoryReference,
      officialSource: entry.officialSource,
      examples: entry.examples,
      commonMistakes: entry.commonMistakes
    };
  }
}

export default FieldLevelHelpService;
