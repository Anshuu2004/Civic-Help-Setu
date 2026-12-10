import { describe, it, expect } from 'vitest';
import { PAD_UI_LOCALES, missingTranslations, padStatusText, padText, resolvePadLocale } from './publicAssetDamageI18n.js';
import { ASSET_CLASSES, DEFECT_CODES, describeStatus } from './publicAssetDamageService.js';
import { OWNER_BODIES, PROGRESS_STAGES, STAFF_ACTIONS } from './publicAssetDamageWorkflow.js';

const STATUSES = ['submitted', 'triage', 'validated', 'assigned', 'in_repair', 'resolved', 'closed', 'rejected', 'duplicate_merged', 'reopened'];

describe('public-asset damage text (#2749)', () => {
  it('has every English key in Hindi', () => {
    expect(missingTranslations()).toEqual({});
    expect(PAD_UI_LOCALES.map((l) => l.code)).toEqual(['en', 'hi']);
  });

  it('has a label for every asset type, defect, status, stage, owner and action', () => {
    const keys = [
      ...ASSET_CLASSES.map((c) => `class.${c}`),
      ...DEFECT_CODES.map((d) => `defect.${d}`),
      ...STATUSES.map((s) => `st.${s}`),
      ...PROGRESS_STAGES.map((s) => `stage.${s}`),
      ...OWNER_BODIES.map((o) => `owner.${o}`),
      ...STAFF_ACTIONS.map((a) => `action.${a}`),
    ];
    for (const lang of ['en', 'hi']) for (const key of keys) expect(padText(lang, key), `${lang}:${key}`).not.toBe(key);
  });

  it('registers a complete Hindi status catalog with the service', () => {
    for (const s of STATUSES) {
      expect(describeStatus(s, 'hi')).toMatchObject({ locale: 'hi', localeFallback: false });
      expect(padStatusText('hi', s)).not.toBe(padStatusText('en', s));
    }
    expect(padStatusText('en', 'resolved')).toMatch(/reopen/);
    expect(padStatusText('hi', 'unknown_status')).toBe('unknown_status');
  });

  it('falls back to English for languages without a catalog and fills placeholders', () => {
    expect(resolvePadLocale('bn')).toBe('en');
    expect(resolvePadLocale('hi-IN')).toBe('hi');
    expect(padText('ta', 'submit')).toBe('Send report');
    expect(padText('en', 'sent', { ref: 'PAD-1' })).toContain('PAD-1');
    expect(padText('en', 'located', {})).toContain('{m}');
    expect(padText('en', 'no.such.key')).toBe('no.such.key');
  });
});
