/**
 * Evaluate duplicate suggestions on a file of labelled complaint pairs (#2753).
 *
 *   node scripts/evaluateDuplicateGrievancePairs.mjs <pairs.json> [--json] [--threshold 0.8] [--min-precision 0.95]
 *
 * Prints a Markdown report (or JSON with --json) to standard output. It writes no files
 * and sends nothing anywhere. The file format is described in
 * src/services/duplicateGrievanceEvaluation.js and docs/duplicate-grievance-workflow.md.
 */
import { readFileSync } from 'node:fs';
import { evaluateGrievancePairs, formatEvaluationReport } from '../src/services/duplicateGrievanceEvaluation.js';

function parseArgs(argv) {
  const args = { file: null, json: false, threshold: undefined, minPrecision: undefined };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--json') args.json = true;
    else if (a === '--threshold') args.threshold = Number(argv[(i += 1)]);
    else if (a === '--min-precision') args.minPrecision = Number(argv[(i += 1)]);
    else if (!args.file) args.file = a;
    else throw new Error(`unexpected argument: ${a}`);
  }
  if (!args.file) throw new Error('usage: node scripts/evaluateDuplicateGrievancePairs.mjs <pairs.json> [--json] [--threshold 0.8] [--min-precision 0.95]');
  for (const [name, v] of [['threshold', args.threshold], ['min-precision', args.minPrecision]]) {
    if (v !== undefined && !(v >= 0 && v <= 1)) throw new Error(`--${name} must be between 0 and 1`);
  }
  return args;
}

try {
  const args = parseArgs(process.argv.slice(2));
  const dataset = JSON.parse(readFileSync(args.file, 'utf8'));
  const options = {};
  if (args.threshold !== undefined) options.threshold = args.threshold;
  if (args.minPrecision !== undefined) options.minPrecision = args.minPrecision;
  const report = evaluateGrievancePairs(dataset, options);
  process.stdout.write(args.json ? `${JSON.stringify(report, null, 2)}\n` : formatEvaluationReport(report));
} catch (error) {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
}
