import { describe, it, expect, beforeEach } from 'vitest';
import {
  DocumentChecklistTemplateLibraryService,
  CHECKLIST_DOMAINS
} from './documentChecklistTemplateLibraryService';

describe('DocumentChecklistTemplateLibraryService', () => {
  let service;

  beforeEach(() => {
    service = new DocumentChecklistTemplateLibraryService();
  });

  it('retrieves pre-vetted checklist templates filtered by domain', () => {
    const list = service.getTemplates({ domain: CHECKLIST_DOMAINS.IDENTITY_ISSUANCE });
    expect(list.length).toBeGreaterThan(0);
    expect(list[0].templateId).toBe('TMPL-PASSPORT-FRESH');
    expect(list[0].officialSource).toBeDefined();
    expect(list[0].lastVerifiedDate).toBeDefined();
  });

  it('instantiates a checklist template with initial incomplete states and counters', () => {
    const res = service.instantiateChecklist('TMPL-PASSPORT-FRESH', { label: 'My Passport App' });
    expect(res.success).toBe(true);
    expect(res.instance.instanceId).toBeDefined();
    expect(res.instance.serviceTitle).toBe('Fresh Passport (Normal Application)');
    expect(res.instance.items.every(i => i.completed === false)).toBe(true);
    expect(res.instance.mandatoryItemsCount).toBe(2);
  });

  it('returns TEMPLATE_NOT_FOUND when non-existent template ID is requested', () => {
    const res = service.instantiateChecklist('TMPL-NON-EXISTENT');
    expect(res.success).toBe(false);
    expect(res.code).toBe('TEMPLATE_NOT_FOUND');
  });

  it('permits authorized admins to publish templates while blocking regular users', () => {
    const newTemplate = {
      templateId: 'TMPL-CUSTOM-DL',
      domain: CHECKLIST_DOMAINS.IDENTITY_ISSUANCE,
      serviceTitle: 'Learner Driving License',
      items: [{ itemId: 'DOC-1', title: 'Age Proof', mandatory: true }]
    };

    const blocked = service.registerCustomTemplate(newTemplate, 'CITIZEN');
    expect(blocked.success).toBe(false);
    expect(blocked.code).toBe('UNAUTHORIZED');

    const allowed = service.registerCustomTemplate(newTemplate, 'ADMIN');
    expect(allowed.success).toBe(true);
    expect(service.getTemplateById('TMPL-CUSTOM-DL')).toBeDefined();
  });
});
