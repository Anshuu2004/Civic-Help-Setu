/**
 * Evaluation harness for cross-channel duplicate suggestions (#2753).
 *
 * Takes a file of labelled complaint pairs and reports precision and recall overall, per
 * channel pair, per language, and for cross-language versus same-language pairs, using
 * the scorer in semanticDuplicateGrievanceService.js. It is the report format for the
 * evaluation on real, consented complaint pairs that is still required before
 * production; the repository contains no such data. The tests and the example below use
 * SYNTHETIC pairs only, which show the tooling works and say nothing about accuracy.
 *
 * Input:
 *   {
 *     "format": "dup-grievance-eval/1",
 *     "name": "ward pilot, March sample",
 *     "synthetic": false,
 *     "consentReference": "reference to the consent record, not the consent itself",
 *     "pairs": [
 *       { "a": <complaint>, "b": <complaint>, "label": true, "consented": true, "redacted": true }
 *     ]
 *   }
 * where <complaint> is { id, channel, text, ward, assetId, language, createdAt } as
 * accepted by validateComplaint. A pair is used only when `consented === true` and
 * `redacted === true` and neither text still looks like it holds a phone number,
 * e-mail address or PAN. Everything else is counted as excluded, never scored.
 */
import { evaluatePairs, tuneThreshold, MODEL_VERSION, RULE_VERSION, DEFAULT_CONFIG } from './semanticDuplicateGrievanceService.js';
import { findPersonalData } from './duplicateGrievanceWorkflow.js';

export const EVALUATION_FORMAT = 'dup-grievance-eval/1';
/** Groups smaller than this get a warning: the estimate is too noisy to act on. */
export const MIN_GROUP_PAIRS = 30;
const MAX_PAIRS = 20000;

export class GrievanceEvaluationError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'GrievanceEvaluationError';
    this.code = code;
  }
}

const channelPairKey = (p) => [p.a?.channel, p.b?.channel].map((c) => (typeof c === 'string' ? c : 'unknown')).sort().join('+');
const languageOf = (c) => (c && typeof c.language === 'string' && c.language ? c.language : 'unknown');
const languageKind = (p) => {
  const la = languageOf(p.a);
  const lb = languageOf(p.b);
  if (la === 'unknown' || lb === 'unknown') return 'unknown';
  return la === lb ? 'same_language' : 'cross_language';
};

function stillPersonal(pair) {
  return findPersonalData({ a: pair.a?.text, b: pair.b?.text }).length > 0;
}

function groupBy(pairs, keyOf, options) {
  const groups = {};
  const keys = [...new Set(pairs.map(keyOf))].sort();
  for (const key of keys) {
    const subset = pairs.filter((p) => keyOf(p) === key);
    groups[key] = evaluatePairs(subset, options).overall;
  }
  return groups;
}

/**
 * Evaluate a dataset. Options: threshold (default config suggestMin), config, embedder,
 * modelVersion (pass both when evaluating a replacement embedder), minPrecision for the
 * threshold sweep (default 0.95).
 */
export function evaluateGrievancePairs(dataset, options = {}) {
  if (!dataset || typeof dataset !== 'object' || dataset.format !== EVALUATION_FORMAT || !Array.isArray(dataset.pairs)) {
    throw new GrievanceEvaluationError('bad_format', `expected { format: "${EVALUATION_FORMAT}", pairs: [...] }`);
  }
  if (dataset.pairs.length > MAX_PAIRS) {
    throw new GrievanceEvaluationError('too_many_pairs', `at most ${MAX_PAIRS} pairs per run`);
  }
  const { minPrecision = 0.95, ...scoring } = options;
  const config = { ...DEFAULT_CONFIG, ...(scoring.config || {}) };
  const threshold = scoring.threshold ?? config.suggestMin;
  const excluded = { notConsented: 0, notRedacted: 0, personalDataFound: 0, invalid: 0 };
  const accepted = [];
  for (const pair of dataset.pairs) {
    if (!pair || typeof pair !== 'object' || pair.consented !== true) excluded.notConsented += 1;
    else if (pair.redacted !== true) excluded.notRedacted += 1;
    else if (stillPersonal(pair)) excluded.personalDataFound += 1;
    else accepted.push(pair);
  }
  const overall = evaluatePairs(accepted, { ...scoring, threshold });
  excluded.invalid = overall.skipped;
  const scored = accepted.length - overall.skipped;

  const report = {
    format: EVALUATION_FORMAT,
    dataset: {
      name: typeof dataset.name === 'string' ? dataset.name.slice(0, 120) : null,
      synthetic: dataset.synthetic !== false,
      consentReference: typeof dataset.consentReference === 'string' ? dataset.consentReference.slice(0, 200) : null,
      pairsInFile: dataset.pairs.length,
      pairsScored: scored,
      excluded,
    },
    modelVersion: overall.modelVersion,
    ruleVersion: RULE_VERSION,
    threshold,
    overall: overall.overall,
    byChannelPair: groupBy(accepted, channelPairKey, { ...scoring, threshold }),
    byLanguage: overall.byLanguage,
    byLanguageMix: groupBy(accepted, languageKind, { ...scoring, threshold }),
    lowQuality: overall.lowQuality,
    normalQuality: overall.normalQuality,
    tuning: scored > 0 ? (() => {
      const t = tuneThreshold(accepted, { ...scoring, minPrecision });
      return { minPrecision, chosen: t.chosen };
    })() : { minPrecision, chosen: null },
    warnings: [],
  };

  if (report.dataset.synthetic) report.warnings.push('The dataset is marked synthetic (or not marked real). These numbers say nothing about real-world accuracy.');
  if (!report.dataset.synthetic && !report.dataset.consentReference) report.warnings.push('No consent reference is recorded for a dataset marked real.');
  if (report.modelVersion === MODEL_VERSION) {
    report.warnings.push('The built-in embedder is lexical (word and character n-grams). It does not match the same issue written in different languages; cross-language recall is expected to be near zero.');
  }
  const small = [
    ...Object.entries(report.byChannelPair).map(([k, v]) => [`channel pair ${k}`, v]),
    ...Object.entries(report.byLanguageMix).map(([k, v]) => [k.replace('_', '-'), v]),
  ].filter(([, v]) => v.n < MIN_GROUP_PAIRS).map(([k]) => k);
  if (small.length) report.warnings.push(`Fewer than ${MIN_GROUP_PAIRS} pairs in: ${small.join(', ')}. Treat those rows as anecdotes.`);
  if (excluded.personalDataFound) report.warnings.push(`${excluded.personalDataFound} pair(s) were left out because the text still looks like it holds contact details. Redact them and run again.`);
  return report;
}

const pct = (v) => (v === null || v === undefined ? 'n/a' : `${(v * 100).toFixed(1)}%`);
const row = (label, c) => `| ${label} | ${c.n} | ${c.tp} | ${c.fp} | ${c.fn} | ${c.tn} | ${pct(c.precision)} | ${pct(c.recall)} |`;
const HEAD = ['| Group | Pairs | TP | FP | FN | TN | Precision | Recall |', '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |'];

/** Markdown report for a pull request, an issue or a decision record. */
export function formatEvaluationReport(report) {
  const d = report.dataset;
  const lines = [
    `# Duplicate suggestion evaluation${d.name ? `: ${d.name}` : ''}`,
    '',
    `- Data: ${d.synthetic ? 'SYNTHETIC' : 'real, consented'}${d.consentReference ? ` (consent reference: ${d.consentReference})` : ''}`,
    `- Pairs in file: ${d.pairsInFile}; scored: ${d.pairsScored}; left out: not consented ${d.excluded.notConsented}, not redacted ${d.excluded.notRedacted}, contact details found ${d.excluded.personalDataFound}, invalid ${d.excluded.invalid}`,
    `- Model: ${report.modelVersion}; rules: ${report.ruleVersion}; threshold: ${report.threshold}`,
    `- Lowest threshold with precision of at least ${pct(report.tuning.minPrecision)}: ${report.tuning.chosen ? `${report.tuning.chosen.threshold} (recall ${pct(report.tuning.chosen.recall)})` : 'none'}`,
    '',
    '## Overall and text quality',
    '',
    ...HEAD,
    row('All pairs', report.overall),
    row('Short text (fewer than 4 words)', report.lowQuality),
    row('Normal text', report.normalQuality),
    '',
    '## By channel pair',
    '',
    ...HEAD,
    ...Object.entries(report.byChannelPair).map(([k, v]) => row(k, v)),
    '',
    '## Same language and cross-language',
    '',
    ...HEAD,
    ...Object.entries(report.byLanguageMix).map(([k, v]) => row(k.replace('_', '-'), v)),
    '',
    '## By language (of the first complaint)',
    '',
    ...HEAD,
    ...Object.entries(report.byLanguage).map(([k, v]) => row(k, v)),
  ];
  if (report.warnings.length) lines.push('', '## Warnings', '', ...report.warnings.map((w) => `- ${w}`));
  return `${lines.join('\n')}\n`;
}
