/**
 * Civic service accessibility conformance test runner (#2836).
 *
 * Static, deterministic accessibility checks over page HTML and translation bundles,
 * plus a regression gate and a human-approved waiver workflow. No browser, no network
 * and no dependency: it parses HTML text with a small tolerant parser, so a CI job can
 * hand it the rendered HTML of each citizen workflow.
 *
 * What it covers (a SUBSET of WCAG 2.2, see RULES): names, labels, alt text, language,
 * headings and landmarks, ARIA reference and role validity, keyboard reachability
 * (tabindex, click handlers on non-interactive elements, removed focus outlines),
 * inline-style colour contrast, zoom blocking, table headers, and multilingual checks
 * (language codes, text direction, translation key parity, placeholders, script).
 *
 * What it does NOT do: execute scripts, evaluate external CSS, drive a real keyboard or
 * screen reader, or judge content quality. Those stay on the manual checklist returned
 * with every report. A pass means "no automatic finding", never "conformant". A page
 * that could not be fetched is `not_tested`, never a pass.
 *
 * Output is advisory input for people; the gate decides only whether CI fails.
 */

export const SCHEMA_VERSION = 'a11y-report/1';
export const RULESET_VERSION = '2026.12.08';

export class ConformanceError extends Error {
  constructor(message, code = 'invalid_input') {
    super(message);
    this.name = 'ConformanceError';
    this.code = code;
  }
}

const IMPACT_ORDER = { minor: 1, moderate: 2, serious: 3, critical: 4 };

/** Rule registry. `auto` means a finding is certain; `review` means a person must confirm. */
export const RULES = Object.freeze({
  'lang-missing': { wcag: '3.1.1', impact: 'serious', auto: true, help: 'Add a lang attribute to the html element.' },
  'lang-invalid': { wcag: '3.1.1', impact: 'serious', auto: true, help: 'Use a valid language tag such as en, hi or pa-IN.' },
  'dir-missing': { wcag: '1.3.2', impact: 'moderate', auto: true, help: 'Set dir="rtl" for right-to-left languages.' },
  'title-missing': { wcag: '2.4.2', impact: 'serious', auto: true, help: 'Give the page a descriptive title.' },
  'img-alt': { wcag: '1.1.1', impact: 'critical', auto: true, help: 'Add alt text, or alt="" for decorative images.' },
  'input-label': { wcag: '1.3.1', impact: 'critical', auto: true, help: 'Associate a visible label or an aria-label with the field.' },
  'button-name': { wcag: '4.1.2', impact: 'critical', auto: true, help: 'Give the button text or an aria-label.' },
  'link-name': { wcag: '2.4.4', impact: 'serious', auto: true, help: 'Give the link descriptive text.' },
  'iframe-title': { wcag: '4.1.2', impact: 'serious', auto: true, help: 'Add a title to the iframe.' },
  'heading-order': { wcag: '1.3.1', impact: 'moderate', auto: true, help: 'Do not skip heading levels.' },
  'h1-count': { wcag: '2.4.6', impact: 'moderate', auto: true, help: 'Use exactly one h1 per page.' },
  'landmark-main': { wcag: '1.3.1', impact: 'moderate', auto: true, help: 'Wrap the main content in one main element.' },
  'duplicate-id': { wcag: '4.1.2', impact: 'moderate', auto: true, help: 'Make ids unique.' },
  'aria-role-invalid': { wcag: '4.1.2', impact: 'serious', auto: true, help: 'Use a valid ARIA role.' },
  'aria-ref-missing': { wcag: '1.3.1', impact: 'serious', auto: true, help: 'The referenced id does not exist.' },
  'aria-hidden-focusable': { wcag: '4.1.2', impact: 'serious', auto: true, help: 'Do not hide focusable elements from assistive technology.' },
  'tabindex-positive': { wcag: '2.4.3', impact: 'serious', auto: true, help: 'Use tabindex 0 or -1 only.' },
  'click-no-keyboard': { wcag: '2.1.1', impact: 'serious', auto: true, help: 'Use a button or link, or add role, tabindex and key handling.' },
  'focus-outline-removed': { wcag: '2.4.7', impact: 'serious', auto: false, help: 'Keep a visible focus indicator; confirm by keyboard.' },
  'color-contrast': { wcag: '1.4.3', impact: 'serious', auto: true, help: 'Raise the contrast ratio to at least 4.5:1 (3:1 for large text).' },
  'viewport-zoom': { wcag: '1.4.4', impact: 'serious', auto: true, help: 'Do not disable zoom in the viewport meta tag.' },
  'table-headers': { wcag: '1.3.1', impact: 'serious', auto: true, help: 'Use th cells for data table headers.' },
  'autoplay-media': { wcag: '1.4.2', impact: 'moderate', auto: true, help: 'Do not autoplay audio, or give a visible control.' },
  'i18n-missing-key': { wcag: '3.1.1', impact: 'serious', auto: true, help: 'Add the missing translation.' },
  'i18n-extra-key': { wcag: '3.1.1', impact: 'minor', auto: true, help: 'Remove the key or add it to the source locale.' },
  'i18n-empty': { wcag: '3.1.1', impact: 'serious', auto: true, help: 'Fill in the empty translation.' },
  'i18n-placeholder': { wcag: '3.1.1', impact: 'serious', auto: true, help: 'Keep the same {placeholders} as the source text.' },
  'i18n-untranslated': { wcag: '3.1.1', impact: 'minor', auto: false, help: 'The text equals the source text; confirm it is meant to be the same.' },
  'i18n-script': { wcag: '3.1.1', impact: 'moderate', auto: false, help: 'The text does not look like the locale script; a person should check it.' },
  'page-not-tested': { wcag: null, impact: 'serious', auto: true, help: 'The page could not be loaded. Fix the fetch and re-run; it is not a pass.' },
});

export const MANUAL_CHECKLIST = Object.freeze([
  'Operate every workflow with the keyboard only: order, traps, visible focus.',
  'Run a screen reader on each key workflow and confirm names, roles and error messages are announced.',
  'Check at 200 percent zoom and 320 px width for loss of content or function.',
  'Check colour contrast for text over images and for styles set in external CSS.',
  'Have a fluent reader review each translated workflow for meaning, not only for presence.',
  'Check time limits, motion and error recovery in forms.',
]);

/* -------------------------------------------------------------- html parse */

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const RAW = new Set(['script', 'style']);
const MAX_HTML = 2_000_000;
const MAX_NODES = 50_000;

function parseAttrs(src) {
  const attrs = {};
  const re = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m = re.exec(src);
  while (m) {
    const name = m[1].toLowerCase();
    if (!(name in attrs)) attrs[name] = m[2] ?? m[3] ?? m[4] ?? '';
    m = re.exec(src);
  }
  return attrs;
}

/** Tolerant HTML parser. Returns { root, truncated }. Elements: { tag, attrs, children, parent, text }. */
export function parseHtml(html) {
  const src = String(html ?? '');
  const truncated = src.length > MAX_HTML;
  const s = truncated ? src.slice(0, MAX_HTML) : src;
  const root = { tag: '#root', attrs: {}, children: [], parent: null, text: '' };
  let cur = root;
  let count = 0;
  const re = /<!--[\s\S]*?-->|<!doctype[^>]*>|<\/([a-zA-Z][^\s>]*)\s*>|<([a-zA-Z][^\s/>]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>|([^<]+|<)/gi;
  let m = re.exec(s);
  while (m && count < MAX_NODES) {
    if (m[1]) {
      const tag = m[1].toLowerCase();
      let n = cur;
      while (n && n.tag !== tag) n = n.parent;
      if (n && n.parent) cur = n.parent;
    } else if (m[2]) {
      const tag = m[2].toLowerCase();
      const selfClose = /\/\s*$/.test(m[3]);
      const node = { tag, attrs: parseAttrs(m[3].replace(/\/\s*$/, '')), children: [], parent: cur, text: '' };
      cur.children.push(node);
      count += 1;
      if (RAW.has(tag) && !selfClose) {
        const end = s.toLowerCase().indexOf(`</${tag}`, re.lastIndex);
        const stop = end === -1 ? s.length : end;
        node.text = s.slice(re.lastIndex, stop);
        re.lastIndex = stop;
      } else if (!VOID.has(tag) && !selfClose) cur = node;
    } else if (m[4] !== undefined && m[4] !== '<') {
      cur.children.push({ tag: '#text', text: decode(m[4]), parent: cur, attrs: {}, children: [] });
    }
    m = re.exec(s);
  }
  return { root, truncated: truncated || count >= MAX_NODES };
}

function decode(t) {
  return t.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
}

function walk(node, fn) {
  for (const c of node.children) {
    if (c.tag !== '#text') {
      fn(c);
      walk(c, fn);
    }
  }
}

function textOf(node) {
  if (node.tag === '#text') return node.text;
  if (RAW.has(node.tag)) return '';
  return node.children.map(textOf).join('');
}

const norm = (t) => String(t ?? '').replace(/\s+/g, ' ').trim();

function pathOf(node) {
  const parts = [];
  for (let n = node; n && n.parent; n = n.parent) {
    if (n.attrs.id && /^[A-Za-z][\w-]*$/.test(n.attrs.id)) {
      parts.unshift(`${n.tag}#${n.attrs.id}`);
      break;
    }
    const same = n.parent.children.filter((c) => c.tag === n.tag);
    parts.unshift(same.length > 1 ? `${n.tag}:nth-of-type(${same.indexOf(n) + 1})` : n.tag);
  }
  return parts.join(' > ');
}

/* -------------------------------------------------------------- helpers */

const VALID_ROLES = new Set((
  'alert alertdialog application article banner button cell checkbox columnheader combobox complementary contentinfo definition dialog directory document feed figure form grid gridcell group heading img link list listbox listitem log main marquee math menu menubar menuitem menuitemcheckbox menuitemradio navigation none note option presentation progressbar radio radiogroup region row rowgroup rowheader scrollbar search searchbox separator slider spinbutton status switch tab table tablist tabpanel term textbox timer toolbar tooltip tree treegrid treeitem'
).split(' '));
const RTL = new Set(['ar', 'he', 'fa', 'ur', 'ps', 'sd', 'yi', 'dv']);
const LANG_RE = /^[a-zA-Z]{2,3}(?:-[a-zA-Z0-9]{2,8}){0,3}$/;

const styleOf = (n) => {
  const out = {};
  for (const decl of String(n.attrs.style ?? '').split(';')) {
    const i = decl.indexOf(':');
    if (i > 0) out[decl.slice(0, i).trim().toLowerCase()] = decl.slice(i + 1).trim().toLowerCase();
  }
  return out;
};
const hiddenByStyle = (n) => {
  for (let x = n; x && x.parent; x = x.parent) {
    const st = styleOf(x);
    if (st.display === 'none' || st.visibility === 'hidden' || 'hidden' in x.attrs) return true;
  }
  return false;
};
const isDisabled = (n) => 'disabled' in n.attrs;

function isFocusable(n) {
  if (isDisabled(n) || hiddenByStyle(n)) return false;
  const ti = n.attrs.tabindex;
  if (ti !== undefined && /^-?\d+$/.test(ti.trim())) return Number(ti) >= 0;
  if (n.tag === 'a' || n.tag === 'area') return 'href' in n.attrs;
  if (n.tag === 'input') return (n.attrs.type ?? 'text').toLowerCase() !== 'hidden';
  return ['button', 'select', 'textarea', 'summary'].includes(n.tag) || (['audio', 'video'].includes(n.tag) && 'controls' in n.attrs) || n.attrs.contenteditable === 'true' || n.attrs.contenteditable === '';
}

function byId(root) {
  const map = new Map();
  walk(root, (n) => {
    if (n.attrs.id && !map.has(n.attrs.id)) map.set(n.attrs.id, n);
  });
  return map;
}

/** Simplified accessible name computation. */
export function accessibleName(n, ids, root) {
  const lb = n.attrs['aria-labelledby'];
  if (lb) {
    const t = norm(lb.split(/\s+/).map((id) => (ids.get(id) ? textOf(ids.get(id)) : '')).join(' '));
    if (t) return t;
  }
  if (norm(n.attrs['aria-label'])) return norm(n.attrs['aria-label']);
  if (n.tag === 'img' || (n.tag === 'input' && (n.attrs.type ?? '').toLowerCase() === 'image')) {
    if (norm(n.attrs.alt)) return norm(n.attrs.alt);
  }
  if (n.tag === 'input') {
    const type = (n.attrs.type ?? 'text').toLowerCase();
    if (['submit', 'button', 'reset'].includes(type)) {
      if (norm(n.attrs.value)) return norm(n.attrs.value);
      if (type === 'submit') return 'Submit';
      if (type === 'reset') return 'Reset';
    }
  }
  if (['input', 'select', 'textarea'].includes(n.tag)) {
    if (n.attrs.id) {
      let found = '';
      walk(root, (x) => {
        if (x.tag === 'label' && x.attrs.for === n.attrs.id && !found) found = norm(textOf(x));
      });
      if (found) return found;
    }
    for (let p = n.parent; p && p.parent; p = p.parent) if (p.tag === 'label' && norm(textOf(p))) return norm(textOf(p));
  }
  if (['button', 'a', 'summary'].includes(n.tag) || ['button', 'link'].includes(n.attrs.role)) {
    const inner = norm(textOf(n));
    if (inner) return inner;
    let alt = '';
    walk(n, (x) => {
      if (x.tag === 'img' && norm(x.attrs.alt) && !alt) alt = norm(x.attrs.alt);
      if (norm(x.attrs['aria-label']) && !alt) alt = norm(x.attrs['aria-label']);
    });
    if (alt) return alt;
  }
  if (norm(n.attrs.title)) return norm(n.attrs.title);
  return '';
}

/* ---------------------------------------------------------------- colour */

export function parseColor(v) {
  const s = String(v ?? '').trim().toLowerCase();
  let m = /^#([0-9a-f]{3})$/.exec(s);
  if (m) return [...m[1]].map((c) => parseInt(c + c, 16));
  m = /^#([0-9a-f]{6})$/.exec(s);
  if (m) return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16));
  m = /^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/.exec(s);
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3])].map((x) => Math.min(255, x));
  const named = { black: [0, 0, 0], white: [255, 255, 255], red: [255, 0, 0], gray: [128, 128, 128], grey: [128, 128, 128], yellow: [255, 255, 0], blue: [0, 0, 255] };
  return named[s] ?? null;
}

const lum = ([r, g, b]) => {
  const f = (c) => { const v = c / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};

export function contrastRatio(a, b) {
  const la = lum(a);
  const lb = lum(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/* --------------------------------------------------------------- hashing */

function fnv(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  return h >>> 0;
}

/** Tamper-evident (not cryptographic) digest. */
export function chainDigest(text) {
  return fnv(text).toString(16).padStart(8, '0') + fnv(`x${text}`).toString(16).padStart(8, '0');
}

const PII = [/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi, /\b\d{5}[\s-]?\d{5}\b/g, /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/g];
function safeSnippet(node) {
  let t = `<${node.tag}`;
  for (const k of ['id', 'type', 'role', 'name', 'href']) {
    if (node.attrs[k] !== undefined) t += ` ${k}="${String(node.attrs[k]).slice(0, 40)}"`;
  }
  t += '>';
  const inner = norm(textOf(node)).slice(0, 40);
  if (inner) t += inner;
  for (const re of PII) t = t.replace(re, '[redacted]');
  return t.slice(0, 120);
}

/* ------------------------------------------------------------- page audit */

function makeIssue(ruleId, pageId, node, detail, extra = {}) {
  const r = RULES[ruleId];
  const path = node ? pathOf(node) : '(page)';
  return {
    fingerprint: fnv(`${ruleId}|${pageId}|${path}|${extra.key ?? ''}`).toString(16).padStart(8, '0'),
    ruleId, wcag: r.wcag, impact: r.impact, confidence: r.auto ? 'automatic' : 'needs_review',
    pageId, path, snippet: node ? safeSnippet(node) : '', message: detail, help: r.help,
  };
}

/** Checks one page's HTML. Returns { issues, announcements, tabOrder, stats }. */
export function auditHtml(html, { pageId = 'page', locale } = {}) {
  const { root, truncated } = parseHtml(html);
  const issues = [];
  const add = (ruleId, node, detail, extra) => issues.push(makeIssue(ruleId, pageId, node, detail, extra));
  const ids = byId(root);
  const all = [];
  walk(root, (n) => all.push(n));
  const htmlEl = all.find((n) => n.tag === 'html');

  const lang = htmlEl?.attrs.lang;
  if (!lang || !lang.trim()) add('lang-missing', htmlEl ?? null, 'The page has no language.');
  else if (!LANG_RE.test(lang.trim())) add('lang-invalid', htmlEl, `"${lang.slice(0, 20)}" is not a valid language tag.`);
  else {
    const primary = lang.trim().split('-')[0].toLowerCase();
    if (RTL.has(primary) && (htmlEl.attrs.dir ?? '').toLowerCase() !== 'rtl') add('dir-missing', htmlEl, 'A right-to-left language needs dir="rtl".');
    if (locale && primary !== String(locale).split('-')[0].toLowerCase()) add('lang-invalid', htmlEl, `The page is meant to be "${locale}" but declares "${lang.slice(0, 20)}".`, { key: 'mismatch' });
  }
  for (const n of all) {
    const l = n.attrs.lang;
    if (n !== htmlEl && l !== undefined && !LANG_RE.test(l.trim())) add('lang-invalid', n, `"${l.slice(0, 20)}" is not a valid language tag.`);
  }

  const title = all.find((n) => n.tag === 'title');
  if (!title || !norm(textOf(title))) add('title-missing', title ?? null, 'The page has no title text.');

  const seenIds = new Map();
  for (const n of all) if (n.attrs.id) seenIds.set(n.attrs.id, (seenIds.get(n.attrs.id) ?? 0) + 1);
  for (const [id, c] of seenIds) if (c > 1) add('duplicate-id', ids.get(id), `The id "${id.slice(0, 30)}" is used ${c} times.`, { key: id });

  const viewport = all.find((n) => n.tag === 'meta' && (n.attrs.name ?? '').toLowerCase() === 'viewport');
  if (viewport && /user-scalable\s*=\s*(no|0)|maximum-scale\s*=\s*1(\.0)?\b/i.test(viewport.attrs.content ?? '')) add('viewport-zoom', viewport, 'The viewport tag blocks zooming.');

  let lastLevel = 0;
  const h1s = [];
  const announcements = [];
  const tabOrder = [];
  for (const n of all) {
    if (hiddenByStyle(n)) continue;
    const role = (n.attrs.role ?? '').trim().toLowerCase();
    if (n.attrs.role !== undefined) {
      for (const r of role.split(/\s+/).filter(Boolean)) if (!VALID_ROLES.has(r)) add('aria-role-invalid', n, `"${r.slice(0, 20)}" is not a valid role.`, { key: r });
    }
    for (const attr of ['aria-labelledby', 'aria-describedby', 'aria-controls']) {
      if (n.attrs[attr]) for (const ref of n.attrs[attr].split(/\s+/)) if (ref && !ids.has(ref)) add('aria-ref-missing', n, `${attr} points to "${ref.slice(0, 30)}", which does not exist.`, { key: `${attr}:${ref}` });
    }
    if (n.attrs['aria-hidden'] === 'true' && (isFocusable(n) || n.children.some((c) => c.tag !== '#text' && (isFocusable(c))))) add('aria-hidden-focusable', n, 'A focusable element is hidden from assistive technology.');
    if (n.attrs.tabindex !== undefined && /^\d+$/.test(n.attrs.tabindex.trim()) && Number(n.attrs.tabindex) > 0) add('tabindex-positive', n, `tabindex ${Number(n.attrs.tabindex)} changes the natural order.`);

    if (/^h[1-6]$/.test(n.tag)) {
      const level = Number(n.tag[1]);
      if (level === 1) h1s.push(n);
      if (lastLevel && level > lastLevel + 1) add('heading-order', n, `Heading level jumps from h${lastLevel} to h${level}.`);
      lastLevel = level;
    }
    if (n.tag === 'img' && n.attrs.alt === undefined && role !== 'presentation' && role !== 'none') add('img-alt', n, 'The image has no alt attribute.');
    if (n.tag === 'iframe' && !norm(n.attrs.title) && !norm(n.attrs['aria-label'])) add('iframe-title', n, 'The iframe has no title.');
    if (n.tag === 'table' && role !== 'presentation' && role !== 'none') {
      const rows = [];
      walk(n, (x) => { if (x.tag === 'tr') rows.push(x); });
      const hasTh = all.some((x) => x.tag === 'th' && (() => { for (let p = x.parent; p; p = p.parent) if (p === n) return true; return false; })());
      if (rows.length > 1 && !hasTh) add('table-headers', n, 'The data table has no th header cells.');
    }
    if (['audio', 'video'].includes(n.tag) && 'autoplay' in n.attrs && !('muted' in n.attrs && n.tag === 'video') ) add('autoplay-media', n, 'Media starts playing automatically.');

    const interactive = ['input', 'select', 'textarea', 'button'].includes(n.tag) || (n.tag === 'a' && 'href' in n.attrs)
      || ['button', 'link', 'checkbox', 'textbox', 'tab', 'menuitem', 'switch', 'radio', 'combobox'].includes(role) || isFocusable(n);
    if (interactive) {
      if (n.tag === 'input' && (n.attrs.type ?? 'text').toLowerCase() === 'hidden') continue;
      const name = accessibleName(n, ids, root);
      const kind = role || (n.tag === 'a' ? 'link' : n.tag);
      announcements.push({ path: pathOf(n), role: kind, name: name.slice(0, 80) });
      if (!name) {
        if (['input', 'select', 'textarea'].includes(n.tag)) add('input-label', n, 'The form field has no accessible name.');
        else if (n.tag === 'a' || role === 'link') add('link-name', n, 'The link has no accessible name.');
        else add('button-name', n, 'The control has no accessible name.');
      }
      if (isFocusable(n)) tabOrder.push({ path: pathOf(n), tabindex: n.attrs.tabindex === undefined ? 0 : Number(n.attrs.tabindex) });
    }

    const st = styleOf(n);
    if (n.attrs.onclick !== undefined && !['a', 'button', 'input', 'select', 'textarea', 'summary'].includes(n.tag)) {
      const keyboard = (n.attrs.onkeydown ?? n.attrs.onkeyup ?? n.attrs.onkeypress) !== undefined;
      if (!isFocusable(n) || !(['button', 'link', 'menuitem', 'tab', 'checkbox', 'switch', 'radio'].includes(role)) || !keyboard) {
        add('click-no-keyboard', n, 'A click handler is on an element a keyboard user cannot operate.');
      }
    }
    if (/outline\s*:\s*(none|0)/.test(String(n.attrs.style ?? '').toLowerCase()) && isFocusable(n)) add('focus-outline-removed', n, 'The focus outline is removed inline.');
    if (st.color && st['background-color']) {
      const fg = parseColor(st.color);
      const bg = parseColor(st['background-color']);
      if (fg && bg && norm(textOf(n))) {
        const px = parseFloat(st['font-size'] ?? '16');
        const large = px >= 24 || (px >= 18.66 && /bold|[6-9]00/.test(st['font-weight'] ?? ''));
        const need = large ? 3 : 4.5;
        const ratio = contrastRatio(fg, bg);
        if (ratio < need) add('color-contrast', n, `Contrast ratio is ${ratio.toFixed(2)}:1; at least ${need}:1 is needed.`, { key: ratio.toFixed(1) });
      }
    }
  }
  if (h1s.length !== 1) add('h1-count', h1s[1] ?? null, `The page has ${h1s.length} h1 elements.`);
  if (all.filter((n) => n.tag === 'main' || n.attrs.role === 'main').length !== 1) add('landmark-main', null, 'The page needs exactly one main landmark.');

  issues.sort((a, b) => IMPACT_ORDER[b.impact] - IMPACT_ORDER[a.impact] || (a.fingerprint < b.fingerprint ? -1 : 1));
  return { pageId, issues, announcements, tabOrder, stats: { elements: all.length, truncated } };
}

/* ------------------------------------------------------------ locale checks */

const SCRIPTS = {
  hi: /[ऀ-ॿ]/g, mr: /[ऀ-ॿ]/g, ne: /[ऀ-ॿ]/g, bn: /[ঀ-৿]/g, pa: /[਀-੿]/g,
  gu: /[઀-૿]/g, ta: /[஀-௿]/g, te: /[ఀ-౿]/g, kn: /[ಀ-೿]/g, ml: /[ഀ-ൿ]/g,
  ar: /[؀-ۿ]/g, ur: /[؀-ۿ]/g, ru: /[Ѐ-ӿ]/g, el: /[Ͱ-Ͽ]/g,
};
const placeholders = (t) => [...String(t).matchAll(/\{[A-Za-z0-9_]+\}/g)].map((m) => m[0]).sort().join(',');

/** Compares translation bundles with the source locale. Bundles: { en: { key: text }, hi: {...} }. */
export function checkLocaleBundles(bundles, sourceLocale = 'en') {
  const src = bundles?.[sourceLocale];
  if (!src || typeof src !== 'object') throw new ConformanceError('The source locale bundle is required.');
  const issues = [];
  const add = (ruleId, locale, key, detail) => issues.push(makeIssue(ruleId, `locale:${locale}`, null, detail, { key }));
  const srcKeys = Object.keys(src);
  for (const [locale, bundle] of Object.entries(bundles)) {
    if (locale === sourceLocale) continue;
    const primary = locale.split('-')[0].toLowerCase();
    for (const k of srcKeys) {
      if (!(k in bundle)) { add('i18n-missing-key', locale, k, `"${locale}" is missing the key "${k.slice(0, 60)}".`); continue; }
      const v = bundle[k];
      if (typeof v !== 'string' || !v.trim()) { add('i18n-empty', locale, k, `"${locale}" has an empty value for "${k.slice(0, 60)}".`); continue; }
      if (placeholders(v) !== placeholders(src[k])) add('i18n-placeholder', locale, k, `The placeholders of "${k.slice(0, 60)}" differ from the source.`);
      const letters = v.replace(/\{[A-Za-z0-9_]+\}/g, '').match(/\p{L}/gu) ?? [];
      if (v === src[k] && letters.length >= 4) add('i18n-untranslated', locale, k, `"${k.slice(0, 60)}" is identical to the source text.`);
      else if (SCRIPTS[primary] && letters.length >= 4) {
        const inScript = (v.match(SCRIPTS[primary]) ?? []).length;
        if (inScript / letters.length < 0.3) add('i18n-script', locale, k, `Little of "${k.slice(0, 60)}" is in the expected script.`);
      }
    }
    for (const k of Object.keys(bundle)) if (!(k in src)) add('i18n-extra-key', locale, k, `"${locale}" has the key "${k.slice(0, 60)}" which the source does not.`);
  }
  issues.sort((a, b) => IMPACT_ORDER[b.impact] - IMPACT_ORDER[a.impact] || (a.fingerprint < b.fingerprint ? -1 : 1));
  return issues;
}

/* ----------------------------------------------------------------- suites */

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function withTimeout(promise, ms) {
  let timer;
  return Promise.race([promise, new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('timeout')), ms); })]).finally(() => clearTimeout(timer));
}

export const ROLE_PERMISSIONS = Object.freeze({
  ci: ['run', 'gate'],
  developer: ['request_waiver', 'view'],
  a11y_lead: ['decide_waiver', 'view'],
  auditor: ['export'],
});
const can = (actor, perm) => Boolean(actor && ROLE_PERMISSIONS[actor.role]?.includes(perm));

export function createConformanceRunner(options = {}) {
  const now = options.now ?? (() => new Date().toISOString());
  const maxWaiverDays = options.maxWaiverDays ?? 90;
  const events = [];
  const waivers = new Map();
  let seq = 0;
  let runSeq = 0;

  function log(type, actor, detail = {}) {
    const prev = events.length ? events[events.length - 1].digest : 'genesis';
    const body = { seq: (seq += 1), at: now(), type, actorId: actor?.id ?? 'system', actorRole: actor?.role ?? 'system', detail };
    events.push({ ...body, prev, digest: chainDigest(prev + JSON.stringify(body)) });
  }
  const need = (actor, perm) => {
    if (!can(actor, perm)) {
      log('access_denied', actor, { action: perm });
      throw new ConformanceError('Not permitted.', 'forbidden');
    }
  };

  return {
    /**
     * Runs a suite. `pages`: [{ id, locale, load: () => Promise<string> }]. A page that
     * fails to load after `retries` attempts is `not_tested` and adds a `page-not-tested`
     * issue; it is never counted as a pass. `bundles` adds locale parity checks.
     */
    async runSuite(actor, { pages, bundles, sourceLocale = 'en', retries = 1, timeoutMs = 5000, retryDelayMs = 0 }) {
      need(actor, 'run');
      if (!Array.isArray(pages) || pages.length === 0 || pages.length > 500) throw new ConformanceError('pages must be a list of 1 to 500 pages.');
      const ids = new Set();
      for (const p of pages) {
        if (!p || typeof p.id !== 'string' || !/^[A-Za-z0-9_.:/-]{1,80}$/.test(p.id) || p.id.includes('..') || typeof p.load !== 'function') throw new ConformanceError('Each page needs a safe id and a load function.');
        if (ids.has(p.id)) throw new ConformanceError('Page ids must be unique.');
        ids.add(p.id);
      }
      const results = [];
      for (const page of pages) {
        let html = null;
        let attempts = 0;
        let lastErr = '';
        for (let i = 0; i <= retries && html === null; i += 1) {
          attempts += 1;
          try {
            const out = await withTimeout(Promise.resolve(page.load()), timeoutMs);
            if (typeof out !== 'string' || out.trim() === '') throw new Error('empty page');
            html = out;
          } catch (err) {
            lastErr = String(err?.message ?? 'error').slice(0, 80);
            if (i < retries && retryDelayMs) await sleep(retryDelayMs);
          }
        }
        if (html === null) {
          results.push({ pageId: page.id, status: 'not_tested', attempts, issues: [makeIssue('page-not-tested', page.id, null, `Could not load the page after ${attempts} attempt(s): ${lastErr}.`)], announcements: [], tabOrder: [] });
        } else {
          const a = auditHtml(html, { pageId: page.id, locale: page.locale });
          results.push({ pageId: page.id, status: a.issues.length ? 'issues' : 'no_automatic_findings', attempts, ...a });
        }
      }
      let localeIssues = [];
      if (bundles) localeIssues = checkLocaleBundles(bundles, sourceLocale);
      const issues = [...results.flatMap((r) => r.issues), ...localeIssues];
      const byImpact = { critical: 0, serious: 0, moderate: 0, minor: 0 };
      for (const i of issues) byImpact[i.impact] += 1;
      const run = {
        schemaVersion: SCHEMA_VERSION, rulesetVersion: RULESET_VERSION, runId: `run-${String((runSeq += 1)).padStart(4, '0')}`, at: now(),
        pages: results.map((r) => ({ pageId: r.pageId, status: r.status, attempts: r.attempts, issueCount: r.issues.length })),
        issues, summary: { pages: results.length, notTested: results.filter((r) => r.status === 'not_tested').length, issues: issues.length, byImpact },
        announcements: Object.fromEntries(results.map((r) => [r.pageId, r.announcements])),
        tabOrder: Object.fromEntries(results.map((r) => [r.pageId, r.tabOrder])),
        manualChecklist: [...MANUAL_CHECKLIST],
        limitations: 'Automatic checks cover a subset of WCAG. No finding does not mean conformant.',
        advisory: true,
      };
      log('suite_run', actor, { runId: run.runId, pages: run.summary.pages, issues: issues.length, notTested: run.summary.notTested });
      return run;
    },

    /** A developer asks for an issue to be waived (accepted risk) or marked a false positive. */
    requestWaiver(actor, fingerprint, kind, rationale, days) {
      need(actor, 'request_waiver');
      if (typeof fingerprint !== 'string' || !/^[0-9a-f]{8}$/.test(fingerprint)) throw new ConformanceError('Invalid fingerprint.');
      if (!['false_positive', 'accepted_risk'].includes(kind)) throw new ConformanceError('kind must be false_positive or accepted_risk.');
      if (typeof rationale !== 'string' || rationale.trim().length < 15) throw new ConformanceError('A rationale of at least 15 characters is required.');
      if (!Number.isInteger(days) || days < 1 || days > maxWaiverDays) throw new ConformanceError(`days must be 1 to ${maxWaiverDays}.`);
      const id = `wv-${String(waivers.size + 1).padStart(4, '0')}`;
      waivers.set(id, { id, fingerprint, kind, rationale: rationale.slice(0, 400), days, requestedBy: actor.id, status: 'pending', expiresAt: null });
      log('waiver_requested', actor, { id, fingerprint, kind });
      return { id, status: 'pending' };
    },

    decideWaiver(actor, id, approve, rationale) {
      need(actor, 'decide_waiver');
      const w = waivers.get(id);
      if (!w) throw new ConformanceError('Waiver not found.', 'not_found');
      if (w.status !== 'pending') throw new ConformanceError('Waiver already decided.', 'bad_state');
      if (w.requestedBy === actor.id) {
        log('access_denied', actor, { action: 'decide_own_waiver' });
        throw new ConformanceError('Not permitted.', 'forbidden');
      }
      if (typeof rationale !== 'string' || rationale.trim().length < 10) throw new ConformanceError('A rationale of at least 10 characters is required.');
      w.status = approve ? 'approved' : 'rejected';
      w.decidedBy = actor.id;
      w.decisionNote = rationale.slice(0, 400);
      if (approve) w.expiresAt = new Date(Date.parse(now()) + w.days * 86400000).toISOString();
      log('waiver_decided', actor, { id, approve: Boolean(approve) });
      return { ...w };
    },

    /**
     * Regression gate for CI. Fails on any non-waived issue at or above `failOn`, on any
     * `not_tested` page (unless `allowNotTested`), and on any increase of issues over the
     * recorded `baselineCount` when `ratchet` is on. Waivers expire.
     */
    gate(actor, run, policy = {}) {
      need(actor, 'gate');
      if (!run || run.schemaVersion !== SCHEMA_VERSION) throw new ConformanceError('A run report is required.');
      const failOn = policy.failOn ?? 'serious';
      if (!IMPACT_ORDER[failOn]) throw new ConformanceError('Unknown failOn level.');
      const t = Date.parse(now());
      const active = new Set();
      const expired = [];
      for (const w of waivers.values()) {
        if (w.status !== 'approved') continue;
        if (Date.parse(w.expiresAt) > t) active.add(w.fingerprint);
        else expired.push(w.id);
      }
      const blocking = [];
      const waived = [];
      for (const i of run.issues) {
        if (active.has(i.fingerprint)) { waived.push(i.fingerprint); continue; }
        if (IMPACT_ORDER[i.impact] >= IMPACT_ORDER[failOn]) blocking.push(i);
      }
      const reasons = [];
      if (blocking.length) reasons.push(`${blocking.length} issue(s) at ${failOn} or above are not waived.`);
      if (run.summary.notTested && !policy.allowNotTested) reasons.push(`${run.summary.notTested} page(s) could not be tested.`);
      const known = new Set(policy.baselineFingerprints ?? []);
      const fresh = policy.baselineFingerprints ? run.issues.filter((i) => !known.has(i.fingerprint) && !active.has(i.fingerprint)) : [];
      if (policy.ratchet && fresh.length) reasons.push(`${fresh.length} issue(s) are new compared with the baseline.`);
      const result = {
        pass: reasons.length === 0, reasons, blocking: blocking.map((i) => ({ fingerprint: i.fingerprint, ruleId: i.ruleId, impact: i.impact, pageId: i.pageId, path: i.path })),
        newIssues: fresh.map((i) => i.fingerprint), waived, expiredWaivers: expired, failOn, advisory: false,
        note: 'The gate controls CI only. A pass is not a statement of WCAG conformance.',
      };
      log('gate_evaluated', actor, { runId: run.runId, pass: result.pass, blocking: result.blocking.length });
      return result;
    },

    exportAudit(actor) {
      need(actor, 'export');
      log('audit_exported', actor, { count: events.length });
      return events.map((e) => JSON.parse(JSON.stringify(e)));
    },

    verifyChain() {
      let prev = 'genesis';
      for (const e of events) {
        const { prev: p, digest, ...body } = e;
        if (p !== prev || chainDigest(prev + JSON.stringify(body)) !== digest) return { ok: false, brokenAt: e.seq };
        prev = digest;
      }
      return { ok: true, length: events.length };
    },

    /** Drops decided waivers older than their expiry. Pending requests are kept. */
    purgeExpiredWaivers(actor) {
      need(actor, 'decide_waiver');
      const t = Date.parse(now());
      let removed = 0;
      for (const [id, w] of waivers) {
        if ((w.status === 'rejected') || (w.status === 'approved' && Date.parse(w.expiresAt) <= t)) {
          waivers.delete(id);
          removed += 1;
        }
      }
      log('waivers_purged', actor, { removed });
      return { removed };
    },
  };
}

/** Markdown for a maintainer-ready issue report. Contains no page text beyond the safe snippet. */
export function formatIssueReport(issue) {
  if (!issue || !RULES[issue.ruleId]) throw new ConformanceError('A conformance issue is required.');
  const lines = [
    `### ${issue.ruleId} (${issue.impact})`,
    `- Page: ${issue.pageId}`,
    `- Location: ${issue.path}`,
    issue.wcag ? `- WCAG: ${issue.wcag}` : null,
    `- Found by: ${issue.confidence === 'automatic' ? 'automatic check' : 'automatic hint, needs a person to confirm'}`,
    `- What: ${issue.message}`,
    `- Fix: ${issue.help}`,
    issue.snippet ? `- Element: \`${issue.snippet.replace(/`/g, "'")}\`` : null,
    `- Fingerprint: ${issue.fingerprint}`,
  ];
  return lines.filter(Boolean).join('\n');
}
