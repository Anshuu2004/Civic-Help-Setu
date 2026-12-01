import { describe, it, expect, beforeEach } from 'vitest';
import {
  WorkerWelfareSchemePathwayNavigatorService,
  WORKER_OCCUPATION_SECTOR
} from './workerWelfareSchemePathwayNavigatorService';

describe('WorkerWelfareSchemePathwayNavigatorService', () => {
  let service;

  beforeEach(() => {
    service = new WorkerWelfareSchemePathwayNavigatorService();
  });

  it('matches construction worker with BoCW fund and e-Shram with official links', () => {
    const result = service.evaluateWorkerPathways({
      sector: WORKER_OCCUPATION_SECTOR.CONSTRUCTION_BOCW,
      age: 32,
      workedDaysInLastYear: 110,
      asOfDate: '2026-11-01'
    });

    expect(result.totalMatchedPathways).toBeGreaterThanOrEqual(2);
    const bocw = result.pathways.find(p => p.schemeId === 'bocw-welfare-board');
    expect(bocw).toBeDefined();
    expect(bocw.officialPortalUrl).toBe('https://bocw.gov.in');
    expect(bocw.requiredDocuments).toContain('Employer / Contractor 90-day work certificate');
    expect(result.statutoryDisclaimer).toContain('Potential fit does not guarantee official sanction');
  });

  it('flags stale rules when scheme verification is older than 1 year', () => {
    const customService = new WorkerWelfareSchemePathwayNavigatorService([
      {
        schemeId: 'old-artisan-pension',
        name: 'State Traditional Artisan Pension',
        targetSectors: [WORKER_OCCUPATION_SECTOR.DOMESTIC_WORKER],
        minAge: 18,
        officialPortalUrl: 'https://oldartisan.nic.in',
        administeringBoard: 'Craft Council',
        lastVerifiedDate: '2023-01-01',
        requiredDocuments: ['Artisan ID']
      }
    ]);

    const result = customService.evaluateWorkerPathways({
      sector: WORKER_OCCUPATION_SECTOR.DOMESTIC_WORKER,
      age: 40,
      asOfDate: '2026-11-01'
    });

    expect(result.pathways[0].isRuleStale).toBe(true);
    expect(result.pathways[0].ruleStaleWarning).toContain('not been re-verified in over 12 months');
  });
});
