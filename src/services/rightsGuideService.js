// Shared engine for the constitutional-rights guides (NSoC'26 level-3 issues #2957 to #2971).
//
// A guide is plain data in src/data/rightsGuides/<slug>.js: a small decision graph of plain-language
// questions that ends in "results". A result says which provisions MAY be relevant (never that a right
// was violated), what is still unknown, the practical steps and who to approach, how to keep evidence
// safely, and how sure the guide is. The engine validates guides, walks the graph and builds a brief the
// person can take to a lawyer or a legal services authority. Nothing typed by the player is stored or sent:
// the questions are multiple choice, so no sensitive account of events is ever collected.

export const NOT_LEGAL_ADVICE =
  'This guide gives general information to help you ask better questions. It is not legal advice, it does not say whether any right has been violated, and it cannot predict an outcome. A lawyer or your District Legal Services Authority can advise on your own case.';

export const RIGHTS_KINDS = ['fundamental', 'constitutional', 'directive', 'statutory', 'policy'];
export const KIND_LABEL = {
  fundamental: 'Fundamental Right (enforceable in court)',
  constitutional: 'Constitutional power or remedy (not itself a Fundamental Right)',
  directive: 'Directive Principle (guides the State; not directly enforceable)',
  statutory: 'Right under an Act of Parliament or a State law',
  policy: 'Scheme or policy benefit (set by the government, can change)',
};

const OFFICIAL_HOST = /(^|\.)(gov\.in|nic\.in)$/i;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

// Wording a rights guide must never use: it would amount to a legal conclusion, a promise, or a made-up deadline.
const FORBIDDEN = [
  /your rights? (has|have) been violated/i,
  /you (will|would) (win|succeed|get)/i,
  /(?<!\b(?:not|no|cannot|never|n't) )\bguarantee[sd]?\b/i,
  /you (are|were) (definitely|clearly) (entitled|discriminated)/i,
  /\bwill be (admitted|released|granted|approved)\b/i,
  /\blimitation\b[^.]{0,50}\b\d+\b/i,
  /\bdeadline of \d+/i,
];

const text = (v) => (typeof v === 'string' ? v.trim() : '');
const plain = (v) => text(v).length > 0 && !/[<>]/.test(text(v));
const list = (v) => (Array.isArray(v) ? v : []);

function official(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && OFFICIAL_HOST.test(u.hostname);
  } catch {
    return false;
  }
}

function checkResult(id, node, problems) {
  const add = (m) => problems.push(`result "${id}": ${m}`);
  if (!plain(node.title)) add('needs a title');
  if (!plain(node.summary)) add('needs a summary');
  if (!plain(node.uncertainty)) add('needs an uncertainty note saying what this cannot tell you');

  const provisions = list(node.provisions);
  provisions.forEach((p, i) => {
    if (!plain(p?.ref)) add(`provision ${i + 1} needs a reference such as "Article 21"`);
    if (!plain(p?.why)) add(`provision ${i + 1} needs a line on why it MAY be relevant`);
    if (!plain(p?.limits)) add(`provision ${i + 1} needs its limits or exceptions`);
    if (!RIGHTS_KINDS.includes(p?.kind)) add(`provision ${i + 1} kind must be one of ${RIGHTS_KINDS.join(', ')}`);
  });

  const unknowns = list(node.unknowns);
  if (unknowns.length === 0 || !unknowns.every(plain)) add('needs a list of facts that are still unknown');

  const steps = list(node.steps);
  if (steps.length === 0) add('needs at least one step');
  steps.forEach((s, i) => {
    if (!plain(s?.who)) add(`step ${i + 1} needs who to approach`);
    if (!plain(s?.what)) add(`step ${i + 1} needs what to do`);
    list(s?.documents).forEach((d) => {
      if (!plain(d)) add(`step ${i + 1} has an empty document line`);
    });
  });

  if (list(node.evidence).length === 0 || !list(node.evidence).every(plain)) add('needs safe evidence practices');
  if (list(node.escalation).length === 0 || !list(node.escalation).every(plain)) add('needs an escalation order');

  if (node.letter !== undefined) {
    if (!plain(node.letter?.title)) add('letter needs a title');
    const paras = list(node.letter?.paragraphs);
    if (paras.length === 0 || !paras.every(plain)) add('letter needs plain paragraphs');
  }
}

// Returns a list of problems. An empty list means the guide is fit to publish.
export function validateGuide(guide) {
  const problems = [];
  if (!guide || typeof guide !== 'object') return ['guide is missing'];
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(text(guide.slug))) problems.push('slug must be lowercase words joined by hyphens');
  if (!Number.isInteger(guide.issue) || guide.issue <= 0) problems.push('issue must be the GitHub issue number');
  ['title', 'summary', 'jurisdiction', 'urgentNote', 'reviewNote'].forEach((k) => {
    if (!plain(guide[k])) problems.push(`needs ${k}`);
  });
  if (!/112/.test(text(guide.urgentNote)) && !/emergency/i.test(text(guide.urgentNote))) {
    problems.push('urgentNote must point to emergency help first');
  }
  if (!/review/i.test(text(guide.reviewNote))) problems.push('reviewNote must say the legal content needs review before it is relied on');

  const sources = list(guide.sources);
  if (sources.length === 0) problems.push('needs at least one official source');
  sources.forEach((s, i) => {
    if (!plain(s?.label)) problems.push(`source ${i + 1} needs a label`);
    if (!official(s?.url)) problems.push(`source ${i + 1} must be an https link on a gov.in or nic.in site`);
    if (!ISO_DAY.test(text(s?.checkedOn)) || Number.isNaN(Date.parse(s.checkedOn))) {
      problems.push(`source ${i + 1} needs a last-verified date as YYYY-MM-DD`);
    }
  });

  const nodes = guide.nodes && typeof guide.nodes === 'object' ? guide.nodes : {};
  const ids = Object.keys(nodes);
  if (!nodes[guide.start]) problems.push('start must name a node');
  const results = ids.filter((id) => nodes[id]?.type === 'result');
  if (results.length < 2) problems.push('needs at least 2 results, otherwise there is nothing to navigate');

  ids.forEach((id) => {
    const node = nodes[id];
    if (node?.type === 'question') {
      if (!plain(node.prompt)) problems.push(`question "${id}" needs a prompt`);
      const options = list(node.options);
      if (options.length < 2 || options.length > 8) problems.push(`question "${id}" needs 2 to 8 options`);
      const seen = new Set();
      options.forEach((o, i) => {
        if (!text(o?.id) || seen.has(o.id)) problems.push(`question "${id}" option ${i + 1} needs a unique id`);
        seen.add(o?.id);
        if (!plain(o?.label)) problems.push(`question "${id}" option ${i + 1} needs a label`);
        if (!nodes[o?.next]) problems.push(`question "${id}" option ${i + 1} leads to a node that does not exist`);
      });
      if (!list(options).some((o) => o?.id === 'unsure')) {
        problems.push(`question "${id}" needs an option with id "unsure", so nobody is forced to guess`);
      }
    } else if (node?.type === 'result') {
      checkResult(id, node, problems);
    } else {
      problems.push(`node "${id}" must have type question or result`);
    }
  });

  // Every node must be reachable from the start, and there must be no loops.
  const reached = new Set();
  const onPath = new Set();
  const visit = (id) => {
    if (onPath.has(id)) {
      problems.push(`node "${id}" is part of a loop`);
      return;
    }
    if (reached.has(id) || !nodes[id]) return;
    reached.add(id);
    onPath.add(id);
    list(nodes[id].options).forEach((o) => visit(o.next));
    onPath.delete(id);
  };
  visit(guide.start);
  ids.filter((id) => !reached.has(id)).forEach((id) => problems.push(`node "${id}" cannot be reached from the start`));

  const everything = JSON.stringify(guide);
  FORBIDDEN.forEach((re) => {
    if (re.test(everything)) problems.push(`contains wording a rights guide must avoid (${re})`);
  });
  return problems;
}

export function latestVerified(guide) {
  return list(guide.sources).map((s) => s.checkedOn).sort().pop() || null;
}

// Follows one answer. Returns the next node id, or null when the answer does not exist.
export function advance(guide, nodeId, optionId) {
  const node = guide.nodes[nodeId];
  if (node?.type !== 'question') return null;
  return node.options.find((o) => o.id === optionId)?.next ?? null;
}

// answers: [{ node, option }] in order. Returns { path, current } where current is the node the player is on.
export function walk(guide, answers = []) {
  const path = [];
  let current = guide.start;
  for (const a of answers) {
    if (a.node !== current) break;
    const next = advance(guide, current, a.option);
    if (!next) break;
    const node = guide.nodes[current];
    path.push({ node: current, prompt: node.prompt, option: a.option, label: node.options.find((o) => o.id === a.option).label });
    current = next;
  }
  return { path, current, node: guide.nodes[current], done: guide.nodes[current]?.type === 'result' };
}

// How many answers the longest route needs, so the page can say "about N questions".
export function longestPath(guide, id = guide.start) {
  const node = guide.nodes[id];
  if (node?.type !== 'question') return 0;
  return 1 + Math.max(...node.options.map((o) => longestPath(guide, o.next)));
}

// The text people can copy or download. It holds only the multiple-choice answers, never free text.
export function buildBrief(guide, answers) {
  const { path, node, done } = walk(guide, answers);
  if (!done) return '';
  const lines = [];
  lines.push(`${guide.title}`);
  lines.push(`Preparation notes from a learning guide. Not a petition, not a filed document and not a legal opinion.`);
  lines.push(`Jurisdiction: ${guide.jurisdiction}`);
  lines.push(`Sources last verified: ${latestVerified(guide)}`);
  lines.push('');
  lines.push('Answers given');
  path.forEach((p, i) => lines.push(`${i + 1}. ${p.prompt} ${p.label}`));
  lines.push('');
  lines.push(node.title);
  lines.push(node.summary);
  lines.push('');
  lines.push('Provisions that may be relevant (this is not a finding that any right was violated)');
  node.provisions.forEach((p) => lines.push(`- ${p.ref} [${KIND_LABEL[p.kind]}]: ${p.why} Limits: ${p.limits}`));
  lines.push('');
  lines.push('Still unknown');
  node.unknowns.forEach((u) => lines.push(`- ${u}`));
  lines.push('');
  lines.push('Steps');
  node.steps.forEach((s, i) => {
    lines.push(`${i + 1}. ${s.who}: ${s.what}`);
    list(s.documents).forEach((d) => lines.push(`   - Have ready: ${d}`));
  });
  lines.push('');
  lines.push('Keeping evidence safely');
  node.evidence.forEach((e) => lines.push(`- ${e}`));
  lines.push('');
  lines.push('If this does not resolve it');
  node.escalation.forEach((e, i) => lines.push(`${i + 1}. ${e}`));
  lines.push('');
  lines.push(`How sure this guide is: ${node.uncertainty}`);
  lines.push('');
  lines.push(NOT_LEGAL_ADVICE);
  return lines.join('\n');
}

// Loads every guide in src/data/rightsGuides. Vite and Vitest both support import.meta.glob.
export function loadGuides() {
  const modules = import.meta.glob('../data/rightsGuides/*.js', { eager: true });
  return Object.values(modules)
    .map((m) => m.default)
    .filter(Boolean)
    .sort((a, b) => a.issue - b.issue);
}

export function findGuide(slug, guides = loadGuides()) {
  return guides.find((g) => g.slug === slug) || null;
}
