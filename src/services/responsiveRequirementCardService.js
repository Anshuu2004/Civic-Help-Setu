/**
 * Responsive Card View Transformer for Service Requirement Tables
 * Issue #1562: Create responsive card views for service requirement tables
 *
 * Converts wide, multi-column civic requirement tables (document proofs,
 * eligibility criteria, statutory fees, SLAs) into responsive, accessible
 * mobile-friendly cards without truncating statutory provenance notes.
 */

export class ResponsiveRequirementCardService {
  /**
   * Transforms tabular rows into structured responsive cards
   */
  transformTableToCards(tableData, viewMode = 'AUTO') {
    if (!tableData || !Array.isArray(tableData.rows)) {
      return { success: false, code: 'INVALID_DATA', message: 'Table data must include a rows array.' };
    }

    const headers = tableData.headers || ['Requirement', 'Mandatory', 'Accepted Options', 'Source'];
    const cards = [];

    for (let index = 0; index < tableData.rows.length; index++) {
      const row = tableData.rows[index];
      const card = {
        cardId: row.id || `card_${index + 1}`,
        title: row.requirement || row.title || `Requirement #${index + 1}`,
        mandatory: Boolean(row.mandatory),
        acceptedOptions: Array.isArray(row.acceptedOptions) ? row.acceptedOptions : [row.acceptedOptions || 'N/A'],
        officialSource: row.officialSource || tableData.defaultSource || 'Official Gazette / Portal',
        lastVerified: row.lastVerified || tableData.lastVerified || new Date().toISOString().split('T')[0],
        notes: row.notes || null,
        statutoryFee: row.fee !== undefined ? row.fee : null,
        badgeType: row.mandatory ? 'REQUIRED' : 'OPTIONAL'
      };

      cards.push(card);
    }

    return {
      success: true,
      viewMode,
      totalRequirements: cards.length,
      mandatoryCount: cards.filter(c => c.mandatory).length,
      cards
    };
  }

  /**
   * Filters responsive cards by mandatory status or search keyword
   */
  filterCards(cardList, query = '', onlyMandatory = false) {
    if (!Array.isArray(cardList)) return [];

    const q = query.trim().toLowerCase();
    return cardList.filter(card => {
      if (onlyMandatory && !card.mandatory) return false;
      if (!q) return true;

      const titleMatch = card.title.toLowerCase().includes(q);
      const optionsMatch = card.acceptedOptions.some(opt => opt.toLowerCase().includes(q));
      return titleMatch || optionsMatch;
    });
  }
}

export default ResponsiveRequirementCardService;
