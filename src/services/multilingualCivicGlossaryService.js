export const CIVIC_GLOSSARY_ITEMS = [
  {
    termId: 'domicile-certificate',
    englishTerm: 'Domicile / Residence Certificate',
    hindiTerm: 'मूल निवास प्रमाण पत्र (Mool Niwas Praman Patra)',
    definition: 'An official state document certifying that a citizen has permanently resided in a specific state or Union Territory for a statutory period.',
    contextualExample: 'Required when claiming state-quota government college seats or applying for state civil service exams in Uttar Pradesh or Maharashtra.',
    officialSource: 'Ministry of Home Affairs / State Revenue Departments',
    lastVerifiedDate: '2026-11-15'
  },
  {
    termId: 'encumbrance-certificate',
    englishTerm: 'Encumbrance Certificate (EC)',
    hindiTerm: 'भारमुक्त प्रमाण पत्र (Bhārmukt Pramān Patra)',
    definition: 'A document issued by the sub-registrar certifying that a property is free from legal or financial liabilities such as mortgages or liens.',
    contextualExample: 'Mandatory when selling agricultural land or applying for a housing loan against property.',
    officialSource: 'Registration and Stamps Department',
    lastVerifiedDate: '2026-11-10'
  },
  {
    termId: 'tatkal-service',
    englishTerm: 'Tatkal Processing',
    hindiTerm: 'तत्काल सेवा (Tatkal Seva)',
    definition: 'An expedited statutory service track providing faster document issuance upon payment of an additional emergency government fee.',
    contextualExample: 'Available for urgent passport renewals or driving licence duplicate reissues.',
    officialSource: 'Passport Seva / MoRTH',
    lastVerifiedDate: '2026-11-20'
  }
];

export class MultilingualCivicGlossaryService {
  constructor() {
    this.terms = new Map(CIVIC_GLOSSARY_ITEMS.map(t => [t.termId, t]));
  }

  searchTerm(query = '', language = 'all') {
    const q = query.trim().toLowerCase();
    if (!q) return Array.from(this.terms.values());

    return Array.from(this.terms.values()).filter((item) => {
      const matchEnglish = item.englishTerm.toLowerCase().includes(q) || item.definition.toLowerCase().includes(q);
      const matchHindi = item.hindiTerm.toLowerCase().includes(q);
      const matchExample = item.contextualExample.toLowerCase().includes(q);

      if (language === 'hi') return matchHindi;
      if (language === 'en') return matchEnglish;
      return matchEnglish || matchHindi || matchExample;
    });
  }

  getTermById(termId) {
    return this.terms.get(termId) || null;
  }
}
