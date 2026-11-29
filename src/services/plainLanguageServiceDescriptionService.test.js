import { describe, it, expect, beforeEach } from 'vitest';
import { PlainLanguageServiceDescriptionService } from './plainLanguageServiceDescriptionService.js';

describe('PlainLanguageServiceDescriptionService (#1537)', () => {
  let service;

  beforeEach(() => {
    service = new PlainLanguageServiceDescriptionService();
  });

  it('provides accessible plain-language translation of dense statutory descriptions', () => {
    const plain = service.getDescription('srv-encumbrance', 'plain');
    expect(plain.content).toContain('proving that your house or land has no unpaid home loans');
    expect(plain.keyTakeaway).toBeDefined();

    const legal = service.getDescription('srv-encumbrance', 'legal');
    expect(legal.content).toContain('Section 57 of the Registration Act');
  });

  it('translates property mutation into everyday terms', () => {
    const mut = service.getDescription('srv-mutation', 'plain');
    expect(mut.content).toContain('Updating the municipal property tax records');
  });
});
