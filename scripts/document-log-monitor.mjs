/* global process */
/**
 * Independent monitor for the document transparency log (#2757).
 *
 *   node scripts/document-log-monitor.mjs --primary <url> --mirror <url> [--mirror <url>]
 *        [--keyring <file.json>] [--max-age-hours 24] [--max-lag 1000]
 *
 * <url> is a deployment's API base, e.g. https://example.org/api/document-verification.
 * For each mirror it fetches both signed heads, the consistency proof between their sizes,
 * and compares them with compareTreeHeads (src/services/documentLogMonitor.js), which uses
 * the core's signature and consistency checks. Prints one JSON report.
 *
 * Use --keyring with the PUBLISHED keyring (a JSON array of keyring entries) so the monitor
 * does not trust the keys the primary itself serves. Without it the primary's /keys is used
 * and the report says so.
 *
 * Exit codes: 0 consistent or lagging, 1 inconsistent (possible fork), 2 stale, unreachable
 * or unverifiable. Run it from a machine and account that the log operator does not control.
 */
import { readFile } from 'node:fs/promises';
import { createKeyring } from '../src/services/documentTransparencyLogService.js';
import { checkViewConsistency } from '../src/services/documentLogMonitor.js';
import { createHttpDocumentLogClient } from '../src/services/documentVerificationClient.js';

function parseArgs(argv) {
  const out = { mirrors: [], maxAgeHours: 24, maxLag: 1000 };
  for (let i = 0; i < argv.length; i += 1) {
    const [flag, value] = [argv[i], argv[i + 1]];
    if (flag === '--primary') out.primary = value;
    else if (flag === '--mirror') out.mirrors.push(value);
    else if (flag === '--keyring') out.keyring = value;
    else if (flag === '--max-age-hours') out.maxAgeHours = Number(value);
    else if (flag === '--max-lag') out.maxLag = Number(value);
    else continue;
    i += 1;
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const httpsUrl = (u) => typeof u === 'string' && /^https?:\/\/\S+$/.test(u);
if (!httpsUrl(args.primary) || !args.mirrors.length || !args.mirrors.every(httpsUrl)) {
  console.error('Usage: node scripts/document-log-monitor.mjs --primary <url> --mirror <url> [--keyring file.json]');
  process.exit(64);
}

const primaryClient = createHttpDocumentLogClient({ baseUrl: args.primary.replace(/\/+$/, '') });
let keys;
let keySource;
if (args.keyring) {
  keys = JSON.parse(await readFile(args.keyring, 'utf8'));
  keySource = 'published_keyring_file';
} else {
  const served = await primaryClient.keys();
  keys = served.ok ? served.keys : [];
  keySource = 'primary_served_keys';
}
const keyring = createKeyring(keys);
const options = { maxHeadAgeMs: args.maxAgeHours * 3600 * 1000, maxLagEntries: args.maxLag };

const reports = [];
for (const url of args.mirrors) {
  const mirrorClient = createHttpDocumentLogClient({ baseUrl: url.replace(/\/+$/, '') });
  const result = await checkViewConsistency({ primaryClient, mirrorClient, keyring, now: Date.now(), options });
  reports.push({ mirror: url, ...result });
}

const worst = reports.some((r) => r.status === 'inconsistent') ? 1 : reports.some((r) => !['consistent', 'lagging'].includes(r.status)) ? 2 : 0;
console.log(JSON.stringify({ checkedAt: new Date().toISOString(), primary: args.primary, keySource, reports }, null, 2));
process.exit(worst);
