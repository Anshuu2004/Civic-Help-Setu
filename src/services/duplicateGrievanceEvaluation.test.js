import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import {
  EVALUATION_FORMAT,
  GrievanceEvaluationError,
  evaluateGrievancePairs,
  formatEvaluationReport,
} from './duplicateGrievanceEvaluation.js';

// SYNTHETIC labelled pairs written for this test. They exercise the report; they are not
// evidence of accuracy on real complaints.
const T0 = Date.parse('2026-12-01T09:00:00Z');
const HOUR = 3600000;
let seq = 0;
const complaint = (channel, text, extra = {}) => {
  seq += 1;
  return { id: `syn-${seq}`, channel, text, ward: 'w1', assetId: null, language: 'en', createdAt: T0 + seq * HOUR, ...extra };
};
const pair = (a, b, label, extra = {}) => ({ a, b, label, consented: true, redacted: true, ...extra });

function dataset(overrides = {}) {
  return {
    format: EVALUATION_FORMAT,
    name: 'synthetic unit-test set',
    synthetic: true,
    pairs: [
      pair(complaint('web', 'Streetlight at the market gate is not working at night', { assetId: 'SL-1' }),
        complaint('call_centre', 'Caller says the streetlight at the market gate is not working at night', { assetId: 'SL-1' }), true),
      pair(complaint('mobile', 'Water tap near the ghat is leaking all day'),
        complaint('email_import', 'Leaking water tap near the ghat all day long'), true),
      pair(complaint('web', 'Garbage not collected near the station exit'),
        complaint('mobile', 'Pothole on the river road near the school'), false),
      pair(complaint('call_centre', 'Drain overflowing in the fish market lane'),
        complaint('web', 'Streetlight flickering by the temple'), false),
      // Same issue in two languages: the lexical embedder is expected to miss it.
      pair(complaint('web', 'Streetlight at the bus stop is broken', { language: 'en', assetId: 'SL-2' }),
        complaint('call_centre', 'बस स्टॉप की स्ट्रीटलाइट खराब है', { language: 'hi', assetId: 'SL-2' }), true),
      ...(overrides.extraPairs || []),
    ],
    ...overrides.top,
  };
}

describe('evaluateGrievancePairs', () => {
  it('reports overall, per channel pair and cross-language groups, and labels synthetic data', () => {
    const report = evaluateGrievancePairs(dataset());
    expect(report.dataset).toMatchObject({ pairsInFile: 5, pairsScored: 5, synthetic: true });
    expect(report.overall.n).toBe(5);
    expect(Object.keys(report.byChannelPair)).toEqual(['call_centre+web', 'email_import+mobile', 'mobile+web']);
    expect(report.byChannelPair['call_centre+web'].n).toBe(3);
    expect(report.byLanguageMix.cross_language).toMatchObject({ n: 1, tp: 0, fn: 1 });
    expect(report.byLanguageMix.same_language.n).toBe(4);
    expect(report.overall.tp).toBeGreaterThanOrEqual(1);
    expect(report.overall.fp).toBe(0);
    expect(report.warnings.join(' ')).toMatch(/synthetic/);
    expect(report.warnings.join(' ')).toMatch(/lexical/);
    expect(report.warnings.join(' ')).toMatch(/Fewer than 30 pairs/);
  });

  it('never scores pairs without consent, without redaction, or with contact details left in', () => {
    const report = evaluateGrievancePairs(dataset({
      extraPairs: [
        pair(complaint('web', 'Broken bench in the park'), complaint('web', 'Bench broken in park'), true, { consented: false }),
        pair(complaint('web', 'Broken bench in the park'), complaint('web', 'Bench broken in park'), true, { redacted: 'yes' }),
        pair(complaint('web', 'Broken bench, call 98765 43210'), complaint('web', 'Bench broken in park'), true),
        pair(complaint('fax', 'Broken bench in the park'), complaint('web', 'Bench broken in park'), true),
      ],
    }));
    expect(report.dataset.excluded).toEqual({ notConsented: 1, notRedacted: 1, personalDataFound: 1, invalid: 1 });
    expect(report.dataset.pairsScored).toBe(5);
    expect(report.overall.n).toBe(5);
    expect(report.warnings.join(' ')).toMatch(/contact details/);
  });

  it('accepts a replacement embedder and threshold, and asks for a consent reference on real data', () => {
    const report = evaluateGrievancePairs(dataset({ top: { synthetic: false } }), {
      threshold: 0.5,
      embedder: () => [1, 0],
      modelVersion: 'test-constant-embedder',
    });
    expect(report.modelVersion).toBe('test-constant-embedder');
    expect(report.threshold).toBe(0.5);
    expect(report.overall).toMatchObject({ tp: 3, fp: 2 });
    expect(report.warnings.join(' ')).toMatch(/No consent reference/);
    expect(report.warnings.join(' ')).not.toMatch(/lexical/);
  });

  it('rejects files that are not in the format', () => {
    expect(() => evaluateGrievancePairs({ pairs: [] })).toThrow(GrievanceEvaluationError);
    expect(() => evaluateGrievancePairs({ format: EVALUATION_FORMAT, pairs: new Array(20001).fill(null) })).toThrow(/at most/);
  });

  it('formats a Markdown report with every group', () => {
    const md = formatEvaluationReport(evaluateGrievancePairs(dataset()));
    expect(md).toContain('# Duplicate suggestion evaluation: synthetic unit-test set');
    expect(md).toContain('- Data: SYNTHETIC');
    expect(md).toContain('| call_centre+web | 3 |');
    expect(md).toContain('| cross-language | 1 | 0 | 0 | 1 | 0 | n/a | 0.0% |');
    expect(md).toContain('## Warnings');
  });

  it('runs from the command line', () => {
    const dir = mkdtempSync(join(tmpdir(), 'dup-eval-'));
    try {
      const file = join(dir, 'pairs.json');
      writeFileSync(file, JSON.stringify(dataset()));
      const md = execFileSync(process.execPath, ['scripts/evaluateDuplicateGrievancePairs.mjs', file], { encoding: 'utf8' });
      expect(md).toContain('## By channel pair');
      const json = JSON.parse(execFileSync(process.execPath, ['scripts/evaluateDuplicateGrievancePairs.mjs', file, '--json', '--threshold', '0.7'], { encoding: 'utf8' }));
      expect(json.threshold).toBe(0.7);
      expect(() => execFileSync(process.execPath, ['scripts/evaluateDuplicateGrievancePairs.mjs', file, '--threshold', '2'], { stdio: 'pipe' })).toThrow();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
