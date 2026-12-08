import { describe, it, expect, beforeEach } from 'vitest';
import { ServiceInformationChangeHistoryService } from './serviceInformationChangeHistoryService.js';

describe('ServiceInformationChangeHistoryService (#1526)', () => {
  let historyService;

  beforeEach(() => {
    historyService = new ServiceInformationChangeHistoryService();
  });

  it('records and audits service revisions with mandatory circular references', () => {
    const rev = historyService.recordChange('srv-driving-licence', {
      changedField: 'statutoryFee',
      previousValue: '₹200',
      newValue: '₹350',
      officialCircularReference: 'MoRTH Gazette Notification G.S.R. 881(E)',
      changeReason: 'Central Motor Vehicles Amendment Rules'
    });

    expect(rev.revisionId).toMatch(/^REV-[A-F0-9]{12}$/);
    expect(rev.changedField).toBe('statutoryFee');

    const list = historyService.getServiceHistory('srv-driving-licence');
    expect(list.length).toBe(1);
    expect(list[0].officialCircularReference).toContain('MoRTH');
  });

  it('rejects changes without official gazette or circular citations', () => {
    expect(() => {
      historyService.recordChange('srv-driving-licence', {
        changedField: 'statutoryFee',
        newValue: '₹500'
      });
    }).toThrow('officialCircularReference is mandatory');
  });
});
