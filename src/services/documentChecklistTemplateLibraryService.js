/**
 * Civic Document Checklist Template Library Service
 * Issue #1552: Build a civic document checklist template library
 *
 * Provides pre-vetted, official-source-linked checklist templates
 * across standard civic categories (Identity, Property, Certificates, Welfare)
 * with provenance citations and jurisdiction adaptations.
 */

export const CHECKLIST_DOMAINS = {
  IDENTITY_ISSUANCE: 'IDENTITY_ISSUANCE',
  REVENUE_PROPERTY: 'REVENUE_PROPERTY',
  WELFARE_SCHEME: 'WELFARE_SCHEME',
  MUNICIPAL_SERVICES: 'MUNICIPAL_SERVICES'
};

const DEFAULT_TEMPLATES = [
  {
    templateId: 'TMPL-PASSPORT-FRESH',
    domain: CHECKLIST_DOMAINS.IDENTITY_ISSUANCE,
    serviceTitle: 'Fresh Passport (Normal Application)',
    jurisdiction: 'CENTRAL',
    officialSource: 'https://passportindia.gov.in',
    lastVerifiedDate: '2026-10-15',
    items: [
      {
        itemId: 'DOC-DOB-01',
        title: 'Proof of Date of Birth',
        mandatory: true,
        acceptedOptions: ['Birth Certificate issued by Registrar/MC', 'Matriculation Certificate', 'PAN Card'],
        instructions: 'Must clearly show applicant name and exact date of birth.'
      },
      {
        itemId: 'DOC-ADDR-01',
        title: 'Proof of Present Address',
        mandatory: true,
        acceptedOptions: ['Electricity bill (last 2 months)', 'Water bill', 'Bank passbook with photo'],
        instructions: 'Address must exactly match current residing address.'
      },
      {
        itemId: 'DOC-NON-ECR',
        title: 'Document for Non-ECR Category (Optional)',
        mandatory: false,
        acceptedOptions: ['10th Standard passing certificate or higher degree', 'Income Tax assessment order'],
        instructions: 'Exempts applicant from Emigration Check Required stamp.'
      }
    ]
  },
  {
    templateId: 'TMPL-INCOME-CERT',
    domain: CHECKLIST_DOMAINS.REVENUE_PROPERTY,
    serviceTitle: 'Income Certificate Issuance',
    jurisdiction: 'STATE',
    officialSource: 'https://edistrict.gov.in',
    lastVerifiedDate: '2026-11-01',
    items: [
      {
        itemId: 'DOC-INC-SAL',
        title: 'Salary Slip / Form 16 / ITR or Gram Pradhan Affidavit',
        mandatory: true,
        acceptedOptions: ['Form 16 from employer', 'Notarized self-declaration of annual income'],
        instructions: 'Must state total gross family income for the preceding financial year.'
      },
      {
        itemId: 'DOC-DOMICILE-RES',
        title: 'Proof of Domicile / Residence',
        mandatory: true,
        acceptedOptions: ['Ration card copy', 'Voter Identity Card', 'Domicile Certificate'],
        instructions: 'Establishes continuous residence within the respective tehsil/district.'
      }
    ]
  }
];

export class DocumentChecklistTemplateLibraryService {
  constructor(initialTemplates = DEFAULT_TEMPLATES) {
    this.templateStore = new Map();
    for (const t of initialTemplates) {
      this.templateStore.set(t.templateId, t);
    }
  }

  getTemplates(filter = {}) {
    let list = Array.from(this.templateStore.values());
    if (filter.domain) {
      list = list.filter(t => t.domain === filter.domain);
    }
    if (filter.jurisdiction) {
      list = list.filter(t => t.jurisdiction === filter.jurisdiction);
    }
    return list;
  }

  getTemplateById(templateId) {
    return this.templateStore.get(templateId) || null;
  }

  /**
   * Instantiates a template into a customized citizen task instance
   */
  instantiateChecklist(templateId, citizenContext = {}) {
    const template = this.templateStore.get(templateId);
    if (!template) {
      return { success: false, code: 'TEMPLATE_NOT_FOUND', message: 'Requested checklist template not found.' };
    }

    const instanceId = `inst_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;
    const items = template.items.map(item => ({
      ...item,
      completed: false,
      selectedOption: null,
      notes: ''
    }));

    return {
      success: true,
      instance: {
        instanceId,
        templateId: template.templateId,
        serviceTitle: template.serviceTitle,
        officialSource: template.officialSource,
        lastVerifiedDate: template.lastVerifiedDate,
        citizenLabel: citizenContext.label || 'My Application Checklist',
        items,
        totalItems: items.length,
        mandatoryItemsCount: items.filter(i => i.mandatory).length,
        createdAt: new Date().toISOString()
      }
    };
  }

  registerCustomTemplate(templatePayload, userRole) {
    if (userRole !== 'ADMIN' && userRole !== 'OFFICIAL_CONTRIBUTOR') {
      return {
        success: false,
        code: 'UNAUTHORIZED',
        message: 'Only authorized curators or officials can publish checklist templates.'
      };
    }

    if (!templatePayload.templateId || !templatePayload.serviceTitle || !templatePayload.items) {
      return { success: false, code: 'INVALID_PAYLOAD', message: 'Missing required template fields.' };
    }

    this.templateStore.set(templatePayload.templateId, {
      ...templatePayload,
      registeredAt: new Date().toISOString()
    });

    return { success: true, templateId: templatePayload.templateId };
  }
}

export default DocumentChecklistTemplateLibraryService;
