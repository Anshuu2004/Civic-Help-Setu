import { describe, expect, it } from 'vitest';
import {
  ConformanceError,
  MANUAL_CHECKLIST,
  RULES,
  accessibleName,
  auditHtml,
  chainDigest,
  checkLocaleBundles,
  contrastRatio,
  createConformanceRunner,
  formatIssueReport,
  parseColor,
  parseHtml,
} from './accessibilityConformanceRunnerService';

// All pages and strings below are SYNTHETIC fixtures, not real civic pages.
const GOOD = `<!doctype html><html lang="en"><head><title>Report a pothole</title>
<meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body><header><a href="/">Home</a></header>
<main><h1>Report a pothole</h1>
<form><label for="loc">Location</label><input id="loc" type="text">
<label>Details <textarea name="d"></textarea></label>
<button type="submit">Send report</button></form>
<img src="map.png" alt="Map of the ward"><h2>Status</h2>
<table><tr><th>Case</th><th>State</th></tr><tr><td>1</td><td>Open</td></tr></table>
</main></body></html>`;

const rules = (html, opts) => auditHtml(html, opts).issues.map((i) => i.ruleId);
const has = (html, rule, opts) => rules(html, opts).includes(rule);
const page = (body, head = '<title>T</title>', lang = 'en') => `<html lang="${lang}"><head>${head}</head><body><main><h1>Title</h1>${body}</main></body></html>`;

describe('parser and helpers', () => {
  it('parses nested tags, void tags, comments, raw text and attributes', () => {
    const { root } = parseHtml('<!-- c --><div id=a class="x y"><img alt=\'q\' src=1><script>if (a<b) {}</script><p>hi &amp; bye</div>');
    const div = root.children[0];
    expect(div.attrs).toMatchObject({ id: 'a', class: 'x y' });
    expect(div.children.map((c) => c.tag)).toEqual(['img', 'script', 'p']);
    expect(div.children[1].text).toBe('if (a<b) {}');
    expect(div.children[2].children[0].text).toBe('hi & bye');
  });

  it('survives garbage, unclosed tags and a huge input', () => {
    expect(() => parseHtml('<<<>>><div <a href="x>text')).not.toThrow();
    expect(parseHtml(null).root.children).toEqual([]);
    expect(parseHtml('<p>'.repeat(60000)).truncated).toBe(true);
    expect(parseHtml('x'.repeat(2100000)).truncated).toBe(true);
  });

  it('computes colours and contrast', () => {
    expect(parseColor('#fff')).toEqual([255, 255, 255]);
    expect(parseColor('rgb(0, 0, 0)')).toEqual([0, 0, 0]);
    expect(parseColor('banana')).toBeNull();
    expect(contrastRatio([0, 0, 0], [255, 255, 255])).toBeCloseTo(21, 5);
    expect(contrastRatio([119, 119, 119], [255, 255, 255])).toBeGreaterThan(4.4);
    expect(contrastRatio([119, 119, 119], [255, 255, 255])).toBeLessThan(4.6);
  });

  it('accessible name order: labelledby, aria-label, label, text, title', () => {
    const { root } = parseHtml('<span id="s">From span</span><input id="a" aria-labelledby="s" aria-label="x"><input id="b" aria-label="Aria"><label for="c">Lbl</label><input id="c"><button title="T"></button><button><img alt="Alt inside"></button>');
    const els = [];
    const walkAll = (n) => n.children.forEach((c) => { els.push(c); walkAll(c); });
    walkAll(root);
    const ids = new Map(els.filter((e) => e.attrs.id).map((e) => [e.attrs.id, e]));
    expect(accessibleName(ids.get('a'), ids, root)).toBe('From span');
    expect(accessibleName(ids.get('b'), ids, root)).toBe('Aria');
    expect(accessibleName(ids.get('c'), ids, root)).toBe('Lbl');
    const buttons = els.filter((e) => e.tag === 'button');
    expect(accessibleName(buttons[0], ids, root)).toBe('T');
    expect(accessibleName(buttons[1], ids, root)).toBe('Alt inside');
  });
});

describe('page rules', () => {
  it('a well formed page has no automatic findings and reports announcements and tab order', () => {
    const r = auditHtml(GOOD, { pageId: 'report' });
    expect(r.issues).toEqual([]);
    expect(r.announcements.map((a) => a.name)).toEqual(['Home', 'Location', 'Details', 'Send report']);
    expect(r.tabOrder).toHaveLength(4);
  });

  it('language: missing, invalid, mismatch and rtl direction', () => {
    expect(has('<html><head><title>T</title></head><body><main><h1>a</h1></main></body></html>', 'lang-missing')).toBe(true);
    expect(has(page('', '<title>T</title>', 'english_us'), 'lang-invalid')).toBe(true);
    expect(has(page('<p lang="x!">a</p>'), 'lang-invalid')).toBe(true);
    expect(has(page(''), 'lang-invalid', { locale: 'hi' })).toBe(true);
    expect(has(page('', '<title>T</title>', 'ar'), 'dir-missing')).toBe(true);
    expect(has(page('').replace('<html lang="en">', '<html lang="ar" dir="rtl">'), 'dir-missing')).toBe(false);
    expect(has(page('', '<title>T</title>', 'pa-IN'), 'lang-invalid', { locale: 'pa' })).toBe(false);
  });

  it('title, viewport zoom, h1 count, main landmark, heading order', () => {
    expect(has(page('', ''), 'title-missing')).toBe(true);
    expect(has(page('', '<title>  </title>'), 'title-missing')).toBe(true);
    expect(has(page('', '<title>T</title><meta name="viewport" content="width=device-width, user-scalable=no">'), 'viewport-zoom')).toBe(true);
    expect(has(page('', '<title>T</title><meta name="viewport" content="maximum-scale=1.0">'), 'viewport-zoom')).toBe(true);
    expect(has(page('<h1>Two</h1>'), 'h1-count')).toBe(true);
    expect(has('<html lang="en"><head><title>T</title></head><body><h1>x</h1></body></html>', 'landmark-main')).toBe(true);
    expect(has(page('<h3>Skipped</h3>'), 'heading-order')).toBe(true);
    expect(has(page('<h2>a</h2><h3>b</h3><h2>c</h2>'), 'heading-order')).toBe(false);
  });

  it('images, controls and links need names', () => {
    expect(has(page('<img src="a.png">'), 'img-alt')).toBe(true);
    expect(has(page('<img src="a.png" alt="">'), 'img-alt')).toBe(false);
    expect(has(page('<img src="a.png" role="presentation">'), 'img-alt')).toBe(false);
    expect(has(page('<input type="text">'), 'input-label')).toBe(true);
    expect(has(page('<input type="hidden" name="t">'), 'input-label')).toBe(false);
    expect(has(page('<select><option>a</option></select>'), 'input-label')).toBe(true);
    expect(has(page('<button></button>'), 'button-name')).toBe(true);
    expect(has(page('<button aria-label="Close"></button>'), 'button-name')).toBe(false);
    expect(has(page('<input type="submit">'), 'button-name')).toBe(false);
    expect(has(page('<a href="/x"></a>'), 'link-name')).toBe(true);
    expect(has(page('<a href="/x"><img alt="Home"></a>'), 'link-name')).toBe(false);
    expect(has(page('<div role="button" tabindex="0"></div>'), 'button-name')).toBe(true);
    expect(has(page('<iframe src="a"></iframe>'), 'iframe-title')).toBe(true);
    expect(has(page('<iframe src="a" title="Map"></iframe>'), 'iframe-title')).toBe(false);
  });

  it('ignores hidden elements', () => {
    expect(has(page('<img src="a.png" style="display:none">'), 'img-alt')).toBe(false);
    expect(has(page('<button hidden></button>'), 'button-name')).toBe(false);
  });

  it('ARIA: invalid role, missing reference, hidden focusable', () => {
    expect(has(page('<div role="buton">x</div>'), 'aria-role-invalid')).toBe(true);
    expect(has(page('<div role="button" tabindex="0">x</div>'), 'aria-role-invalid')).toBe(false);
    expect(has(page('<input aria-labelledby="nope">'), 'aria-ref-missing')).toBe(true);
    expect(has(page('<span id="n">Name</span><input aria-labelledby="n">'), 'aria-ref-missing')).toBe(false);
    expect(has(page('<button aria-hidden="true">x</button>'), 'aria-hidden-focusable')).toBe(true);
    expect(has(page('<div aria-hidden="true"><a href="/x">y</a></div>'), 'aria-hidden-focusable')).toBe(true);
    expect(has(page('<div aria-hidden="true"><span>y</span></div>'), 'aria-hidden-focusable')).toBe(false);
  });

  it('keyboard: positive tabindex, click without key support, removed outline', () => {
    expect(has(page('<button tabindex="3">x</button>'), 'tabindex-positive')).toBe(true);
    expect(has(page('<button tabindex="0">x</button>'), 'tabindex-positive')).toBe(false);
    expect(has(page('<div onclick="go()">Go</div>'), 'click-no-keyboard')).toBe(true);
    expect(has(page('<div onclick="go()" role="button" tabindex="0">Go</div>'), 'click-no-keyboard')).toBe(true);
    expect(has(page('<div onclick="go()" onkeydown="go()" role="button" tabindex="0">Go</div>'), 'click-no-keyboard')).toBe(false);
    expect(has(page('<button onclick="go()">Go</button>'), 'click-no-keyboard')).toBe(false);
    const f = auditHtml(page('<button style="outline:none">Go</button>')).issues.find((i) => i.ruleId === 'focus-outline-removed');
    expect(f.confidence).toBe('needs_review');
  });

  it('contrast from inline colours, with the large-text threshold', () => {
    const grey = 'color:#777;background-color:#fff';
    expect(has(page(`<p style="${grey}">Low</p>`), 'color-contrast')).toBe(true);
    expect(has(page(`<p style="${grey};font-size:24px">Large</p>`), 'color-contrast')).toBe(false);
    expect(has(page('<p style="color:#000;background-color:#fff">Fine</p>'), 'color-contrast')).toBe(false);
    expect(has(page('<p style="color:#fff;background-color:#fff"></p>'), 'color-contrast')).toBe(false);
  });

  it('tables, duplicate ids and autoplay', () => {
    expect(has(page('<table><tr><td>a</td></tr><tr><td>b</td></tr></table>'), 'table-headers')).toBe(true);
    expect(has(page('<table role="presentation"><tr><td>a</td></tr><tr><td>b</td></tr></table>'), 'table-headers')).toBe(false);
    expect(has(page('<p id="x">a</p><p id="x">b</p>'), 'duplicate-id')).toBe(true);
    expect(has(page('<audio src="a.mp3" autoplay></audio>'), 'autoplay-media')).toBe(true);
  });

  it('issues are stable, sorted by impact, and carry safe snippets only', () => {
    const html = page('<img src="a.png" id="p" title="9876543210 a@b.com"><button></button>');
    const a = auditHtml(html, { pageId: 'p1' });
    const b = auditHtml(html, { pageId: 'p1' });
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(a.issues[0].impact).toBe('critical');
    expect(JSON.stringify(a)).not.toContain('9876543210');
    expect(a.issues.every((i) => /^[0-9a-f]{8}$/.test(i.fingerprint))).toBe(true);
    expect(auditHtml(html, { pageId: 'p2' }).issues[0].fingerprint).not.toBe(a.issues[0].fingerprint);
  });

  it('hostile markup does not run or break the audit', () => {
    const evil = page('<img src=x onerror="alert(1)"><script>document.write(1)</script><a href="javascript:alert(1)">x</a><<<svg/onload=1>');
    expect(() => auditHtml(evil)).not.toThrow();
    expect(has(evil, 'img-alt')).toBe(true);
  });

  it('every rule has a WCAG reference (or is the not-tested marker) and help text', () => {
    for (const [id, r] of Object.entries(RULES)) {
      expect(r.help.length).toBeGreaterThan(10);
      if (id !== 'page-not-tested') expect(r.wcag).toMatch(/^\d\.\d\.\d$/);
    }
  });
});

describe('multilingual bundles', () => {
  const en = { 'form.title': 'Report an issue', 'form.hello': 'Hello {name}', 'form.send': 'Send now' };

  it('flags missing, extra, empty and placeholder problems', () => {
    const issues = checkLocaleBundles({
      en,
      hi: { 'form.title': 'समस्या बताएं', 'form.hello': 'नमस्ते', 'form.send': ' ', extra: 'x' },
      pa: { 'form.title': 'x' },
    }, 'en').map((i) => `${i.pageId}:${i.ruleId}`);
    expect(issues).toContain('locale:hi:i18n-placeholder');
    expect(issues).toContain('locale:hi:i18n-empty');
    expect(issues).toContain('locale:hi:i18n-extra-key');
    expect(issues.filter((i) => i === 'locale:pa:i18n-missing-key')).toHaveLength(2);
  });

  it('flags untranslated and wrong-script text for a person to review, but not as automatic', () => {
    const issues = checkLocaleBundles({
      en,
      hi: { 'form.title': 'Report an issue', 'form.hello': 'Hello {name} friend', 'form.send': 'Send now please' },
    }, 'en');
    const kinds = issues.map((i) => i.ruleId);
    expect(kinds).toContain('i18n-untranslated');
    expect(kinds).toContain('i18n-script');
    expect(issues.every((i) => i.confidence === 'needs_review')).toBe(true);
  });

  it('a complete bundle is clean; the source locale is required', () => {
    const ta = { 'form.title': 'பிரச்சினையை தெரிவிக்கவும்', 'form.hello': 'வணக்கம் {name}', 'form.send': 'இப்போது அனுப்பு' };
    expect(checkLocaleBundles({ en, ta }, 'en')).toEqual([]);
    expect(() => checkLocaleBundles({ hi: {} }, 'en')).toThrow(ConformanceError);
    expect(() => checkLocaleBundles(null)).toThrow(/source/);
  });
});

describe('suite runs', () => {
  const ci = { id: 'ci-bot', role: 'ci' };
  const dev = { id: 'dev-1', role: 'developer' };
  const lead = { id: 'lead-1', role: 'a11y_lead' };
  const lead2 = { id: 'lead-2', role: 'a11y_lead' };
  const auditor = { id: 'aud', role: 'auditor' };
  const BAD = page('<img src="a.png"><button></button>');
  const mk = () => createConformanceRunner({ now: () => '2026-12-08T10:00:00Z' });

  it('runs pages, aggregates, and lists the manual checklist', async () => {
    const r = mk();
    const run = await r.runSuite(ci, { pages: [{ id: 'good', load: () => GOOD }, { id: 'bad', load: async () => BAD }] });
    expect(run.pages.map((p) => p.status)).toEqual(['no_automatic_findings', 'issues']);
    expect(run.summary.byImpact.critical).toBe(2);
    expect(run.manualChecklist).toEqual(MANUAL_CHECKLIST);
    expect(run.advisory).toBe(true);
    expect(run.limitations).toMatch(/not mean conformant/);
    expect(run.tabOrder.good).toHaveLength(4);
  });

  it('retries a flaky page, then gives up and reports not_tested rather than pass', async () => {
    const r = mk();
    let calls = 0;
    const flaky = () => { calls += 1; if (calls < 2) throw new Error('boom'); return GOOD; };
    const run = await r.runSuite(ci, { pages: [{ id: 'flaky', load: flaky }, { id: 'down', load: () => { throw new Error('offline'); } }, { id: 'empty', load: () => '  ' }], retries: 1 });
    expect(run.pages[0]).toMatchObject({ status: 'no_automatic_findings', attempts: 2 });
    expect(run.pages[1]).toMatchObject({ status: 'not_tested', attempts: 2 });
    expect(run.pages[2].status).toBe('not_tested');
    expect(run.summary.notTested).toBe(2);
    expect(run.issues.every((i) => i.ruleId === 'page-not-tested')).toBe(true);
  });

  it('times out a hung page', async () => {
    const r = mk();
    const run = await r.runSuite(ci, { pages: [{ id: 'hang', load: () => new Promise(() => {}) }], retries: 0, timeoutMs: 20 });
    expect(run.pages[0].status).toBe('not_tested');
  });

  it('validates input and roles', async () => {
    const r = mk();
    await expect(r.runSuite(dev, { pages: [{ id: 'a', load: () => GOOD }] })).rejects.toThrow(/Not permitted/);
    await expect(r.runSuite(ci, { pages: [] })).rejects.toThrow(/1 to 500/);
    await expect(r.runSuite(ci, { pages: [{ id: '../x', load: () => GOOD }] })).rejects.toThrow(/safe id/);
    await expect(r.runSuite(ci, { pages: [{ id: 'a', load: () => GOOD }, { id: 'a', load: () => GOOD }] })).rejects.toThrow(/unique/);
  });

  it('includes locale bundle issues in the run', async () => {
    const r = mk();
    const run = await r.runSuite(ci, { pages: [{ id: 'good', load: () => GOOD }], bundles: { en: { a: 'Hello there' }, hi: {} } });
    expect(run.issues.map((i) => i.ruleId)).toEqual(['i18n-missing-key']);
  });

  it('gate fails on serious issues and not-tested pages, passes on a clean run', async () => {
    const r = mk();
    const clean = await r.runSuite(ci, { pages: [{ id: 'good', load: () => GOOD }] });
    expect(r.gate(ci, clean).pass).toBe(true);
    const bad = await r.runSuite(ci, { pages: [{ id: 'bad', load: () => BAD }] });
    const g = r.gate(ci, bad);
    expect(g.pass).toBe(false);
    expect(g.blocking).toHaveLength(2);
    expect(g.note).toMatch(/not a statement of WCAG conformance/);
    const down = await r.runSuite(ci, { pages: [{ id: 'down', load: () => { throw new Error('x'); } }], retries: 0 });
    expect(r.gate(ci, down).reasons.join(' ')).toMatch(/could not be tested/);
    expect(r.gate(ci, down, { allowNotTested: true, failOn: 'critical' }).pass).toBe(true);
    expect(() => r.gate(ci, bad, { failOn: 'huge' })).toThrow(/failOn/);
    expect(() => r.gate(ci, {})).toThrow(/run report/);
    expect(() => r.gate(dev, bad)).toThrow(/Not permitted/);
  });

  it('severity threshold: moderate issues pass at serious but fail at moderate', async () => {
    const r = mk();
    const run = await r.runSuite(ci, { pages: [{ id: 'm', load: () => page('<h3>x</h3>') }] });
    expect(run.summary.byImpact.moderate).toBe(1);
    expect(r.gate(ci, run).pass).toBe(true);
    expect(r.gate(ci, run, { failOn: 'moderate' }).pass).toBe(false);
  });

  it('ratchet: new issues fail even when below the severity threshold', async () => {
    const r = mk();
    const base = await r.runSuite(ci, { pages: [{ id: 'm', load: () => page('<h3>x</h3>') }] });
    const baseline = base.issues.map((i) => i.fingerprint);
    const same = await r.runSuite(ci, { pages: [{ id: 'm', load: () => page('<h3>x</h3>') }] });
    expect(r.gate(ci, same, { baselineFingerprints: baseline, ratchet: true }).pass).toBe(true);
    const worse = await r.runSuite(ci, { pages: [{ id: 'm', load: () => page('<h3>x</h3><p id="d">a</p><p id="d">b</p>') }] });
    const g = r.gate(ci, worse, { baselineFingerprints: baseline, ratchet: true });
    expect(g.pass).toBe(false);
    expect(g.newIssues).toHaveLength(1);
  });

  it('waivers need a second reviewer, expire and are audited', async () => {
    let clock = Date.parse('2026-12-08T10:00:00Z');
    const r = createConformanceRunner({ now: () => new Date(clock).toISOString() });
    const run = await r.runSuite(ci, { pages: [{ id: 'bad', load: () => BAD }] });
    const fp = run.issues[0].fingerprint;
    expect(() => r.requestWaiver(lead, fp, 'accepted_risk', 'a long enough reason here', 10)).toThrow(/Not permitted/);
    expect(() => r.requestWaiver(dev, 'zz', 'accepted_risk', 'a long enough reason here', 10)).toThrow(/fingerprint/);
    expect(() => r.requestWaiver(dev, fp, 'whatever', 'a long enough reason here', 10)).toThrow(/kind/);
    expect(() => r.requestWaiver(dev, fp, 'accepted_risk', 'short', 10)).toThrow(/rationale/);
    expect(() => r.requestWaiver(dev, fp, 'accepted_risk', 'a long enough reason here', 1000)).toThrow(/days/);
    const w = r.requestWaiver(dev, fp, 'false_positive', 'Decorative image handled by CSS background.', 7);
    expect(r.gate(ci, run).blocking).toHaveLength(2);
    expect(() => r.decideWaiver(dev, w.id, true, 'approving my own request')).toThrow(/Not permitted/);
    expect(() => r.decideWaiver({ id: 'dev-1', role: 'a11y_lead' }, w.id, true, 'approving my own request')).toThrow(/Not permitted/);
    expect(() => r.decideWaiver(lead, w.id, true, 'short')).toThrow(/rationale/);
    r.decideWaiver(lead, w.id, true, 'Confirmed by keyboard and reader test.');
    expect(() => r.decideWaiver(lead2, w.id, false, 'second decision attempt')).toThrow(/already/);
    const g = r.gate(ci, run);
    expect(g.blocking).toHaveLength(1);
    expect(g.waived).toEqual([fp]);
    clock += 8 * 86400000;
    const later = r.gate(ci, run);
    expect(later.blocking).toHaveLength(2);
    expect(later.expiredWaivers).toEqual([w.id]);
    expect(r.purgeExpiredWaivers(lead)).toEqual({ removed: 1 });
    expect(() => r.purgeExpiredWaivers(dev)).toThrow(/Not permitted/);
  });

  it('a rejected waiver does not suppress anything', async () => {
    const r = mk();
    const run = await r.runSuite(ci, { pages: [{ id: 'bad', load: () => BAD }] });
    const w = r.requestWaiver(dev, run.issues[0].fingerprint, 'accepted_risk', 'We will fix it next quarter, honest.', 30);
    r.decideWaiver(lead, w.id, false, 'Critical issues are not waivable here.');
    expect(r.gate(ci, run).blocking).toHaveLength(2);
    expect(() => r.decideWaiver(lead, 'wv-9999', true, 'does not exist at all')).toThrow(/not found/);
  });

  it('audit export is role limited, chained and tamper evident', async () => {
    const r = mk();
    await r.runSuite(ci, { pages: [{ id: 'good', load: () => GOOD }] });
    expect(() => r.exportAudit(dev)).toThrow(/Not permitted/);
    const ev = r.exportAudit(auditor);
    expect(ev.map((e) => e.type)).toEqual(expect.arrayContaining(['suite_run', 'access_denied']));
    expect(r.verifyChain().ok).toBe(true);
    const { prev, digest, ...body } = ev[0];
    expect(chainDigest(prev + JSON.stringify({ ...body, actorId: 'x' }))).not.toBe(digest);
    expect(JSON.stringify(ev)).not.toContain('Report a pothole');
  });

  it('formats a maintainer-ready issue without page text', () => {
    const issue = auditHtml(page('<img src="a.png" id="map">'), { pageId: 'report' }).issues[0];
    const md = formatIssueReport(issue);
    expect(md).toContain('img-alt (critical)');
    expect(md).toContain('WCAG: 1.1.1');
    expect(md).toContain('Fingerprint');
    expect(() => formatIssueReport({ ruleId: 'nope' })).toThrow(ConformanceError);
  });

  it('handles 100 pages quickly', async () => {
    const r = mk();
    const pages = Array.from({ length: 100 }, (_, i) => ({ id: `p${i}`, load: () => GOOD }));
    const t = Date.now();
    const run = await r.runSuite(ci, { pages });
    expect(run.summary.issues).toBe(0);
    expect(Date.now() - t).toBeLessThan(3000);
  });
});
