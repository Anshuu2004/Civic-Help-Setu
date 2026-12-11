// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { MemoryRouter } from 'react-router-dom';
import ws, {
  analyseCropClaim,
  assessmentRoute,
  intimationTiming,
  notificationFor,
  versionChanges,
} from '../recordWorkspaces/crop-insurance-claim-evidence.js';
import { RecordWorkspace } from '../../pages/RecordWorkspacePage.jsx';
import { buildChronology, buildPacket, buildRecord, findWorkspace, loadExample, validateWorkspace, wordingProblem } from '../../services/recordWorkspaceService.js';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

function rec(typeId, values, id) {
  const fields = {};
  for (const [k, v] of Object.entries(values)) fields[k] = typeof v === 'object' ? v : { raw: String(v) };
  const { record, errors } = buildRecord(ws, typeId, { fields });
  if (!record) throw new Error(`${typeId}: ${JSON.stringify(errors)}`);
  return { ...record, id };
}

const NA = { state: 'na' };
const UNKNOWN = { state: 'unknown' };
const TODAY = '2026-12-11';
const notif = (id, over = {}) => rec('notification', {
  state: 'State A', season: 'kharif', seasonYear: '2026', crop: 'Paddy', area: 'Panchayat One', issuedOn: '2026-04-10', enrolmentCutoff: '2026-07-15',
  coverFrom: '2026-06-15', harvestBy: '2026-10-31', localised: 'yes', postHarvest: 'yes', guidelines: 'og2020', citation: `N-${id}`, whereRead: 'portal', lastChecked: '2026-11-30', ...over,
}, id);
const enrol = (id, over = {}) => rec('enrolment', { season: 'kharif', seasonYear: '2026', crop: 'Paddy', area: 'Panchayat One', insuredArea: '1', channel: 'csc', enrolledOn: '2026-07-01', premiumOn: '2026-07-01', applicationRef: { state: 'blank' }, ...over }, id);
const loss = (id, over = {}) => rec('loss', { crop: 'Paddy', peril: 'hailstorm', stage: 'standing', on: '2026-09-14', harvestedOn: NA, affectedArea: '0.5', ...over }, id);
const step = (id, kind, on, over = {}) => rec('communication', { kind, on, channel: 'app', forum: NA, ref: 'DKT-1', amount: NA, summary: NA, ...over }, id);
const find = (out, id) => out.find((f) => f.id === id);
const run = (records) => analyseCropClaim(records, { today: TODAY });

describe('definition', () => {
  it('is registered, valid and cites the official guidelines', () => {
    expect(findWorkspace('crop-insurance-claim-evidence')).toBe(ws);
    expect(validateWorkspace(ws)).toEqual([]);
    expect(ws.sources.find((s) => s.id === 'og').url).toBe('https://pmfby.gov.in/pdf/Revamped%20Operational%20Guidelines_17th%20August%202020.pdf');
    for (const s of ws.sources) expect(s.checkedOn).toBe('2026-12-11');
  });
  it('never asks for bank credentials, identity numbers or phone numbers', () => {
    const labels = ws.recordTypes.flatMap((t) => t.fields.map((f) => f.label.toLowerCase())).join(' | ');
    expect(labels).not.toMatch(/account number|ifsc|aadhaar|password|otp|phone|mobile|e-mail/);
    expect(ws.intro.join(' ')).toMatch(/never asks for bank account numbers/);
  });
  it('explains individual and area-yield assessment from the guidelines, and gives the three checklists', () => {
    const items = ws.sections.find((s) => s.id === 'assessment').items.join(' ');
    expect(items).toMatch(/Area approach \(paras 7\.2\.1\.1, 18\.1 and 21\.2\.1\)/);
    expect(items).toMatch(/Localised calamities \(para 21\.5\)/);
    expect(items).toMatch(/Post-harvest losses \(para 21\.6\)/);
    expect(ws.checklists.map((c) => c.id)).toEqual(['enrolment', 'intimation', 'survey']);
  });
});

describe('crop, area, season and policy-year matching', () => {
  it('matches season, year, crop and area, ignoring case and spaces', () => {
    expect(notificationFor([notif('n1')], enrol('e', { crop: ' paddy ', area: 'PANCHAYAT  ONE' }), TODAY).status).toBe('ok');
  });
  it('flags a season or year with no notification entered', () => {
    expect(notificationFor([notif('n1')], enrol('e', { seasonYear: '2025' }), TODAY).status).toBe('noSeason');
    expect(notificationFor([notif('n1')], enrol('e', { season: 'rabi' }), TODAY).status).toBe('noSeason');
    expect(find(run([notif('n1'), enrol('e', { seasonYear: '2025' })]), 'e-notified').level).toBe('gap');
  });
  it('flags a crop that is not notified', () => {
    const f = find(run([notif('n1'), notif('n2', { crop: 'Maize' }), enrol('e', { crop: 'Cotton' })]), 'e-notified');
    expect(f.level).toBe('check');
    expect(f.text).toMatch(/Cotton is not among the crops .* \(Paddy; Maize\)/);
  });
  it('flags a crop-area mismatch', () => {
    const f = find(run([notif('n1'), enrol('e', { area: 'Panchayat Two' })]), 'e-notified');
    expect(f.level).toBe('check');
    expect(f.text).toMatch(/notified .* for Panchayat One, but not for Panchayat Two/);
  });
  it('flags an enrolment after the cut-off', () => {
    const f = find(run([notif('n1'), enrol('e', { enrolledOn: '2026-07-18' })]), 'e-cutoff');
    expect(f.calculation).toEqual(['2026-07-18 - 2026-07-15 = 3 days after the cut-off']);
  });
  it('flags when current rules cannot be verified', () => {
    const out = run([notif('n1', { whereRead: 'unofficial', guidelines: 'later', citation: { state: 'blank' }, lastChecked: '2026-05-01' })]);
    expect(find(out, 'n1-source').text).toMatch(/cannot be verified/);
    expect(find(out, 'n1-guidelines').text).toMatch(/may differ/);
    expect(find(out, 'n1-citation').level).toBe('gap');
    expect(find(out, 'n1-fresh').text).toMatch(/224 days ago/);
    expect(find(run([notif('n2', { guidelines: UNKNOWN })]), 'n2-guidelines').text).toMatch(/current rules cannot be verified/);
  });
});

describe('policy version changes', () => {
  const v1 = notif('v1');
  const v2 = notif('v2', { issuedOn: '2026-09-20', enrolmentCutoff: '2026-07-31', localised: 'no' });
  it('uses the version issued last on or before the day', () => {
    expect(notificationFor([v2, v1], enrol('e'), '2026-09-14').notification.id).toBe('v1');
    expect(notificationFor([v2, v1], enrol('e'), '2026-09-20').notification.id).toBe('v2');
  });
  it('lists field-by-field changes between versions', () => {
    expect(versionChanges([v1, v2])).toEqual([
      'Enrolment cut-off: 2026-07-15 in N-v1 -> 2026-07-31 in N-v2 (issued 2026-09-20)',
      'Localised-calamity cover: yes in N-v1 -> no in N-v2 (issued 2026-09-20)',
    ]);
    expect(find(run([v1, v2, enrol('e')]), 'e-versions').level).toBe('check');
  });
  it('assesses a loss under the version in force on the loss date', () => {
    expect(find(run([v1, v2, enrol('e'), loss('l', { on: '2026-09-14' })]), 'l-route').text).toMatch(/individual farm/);
    expect(find(run([v1, v2, enrol('e'), loss('l', { on: '2026-09-25' })]), 'l-route').text).toMatch(/area approach/);
  });
});

describe('assessment route', () => {
  const n = notif('n');
  it('sends localised perils to farm-level assessment only when notified', () => {
    expect(assessmentRoute(loss('l'), n).route).toBe('localised');
    expect(assessmentRoute(loss('l'), notif('m', { localised: 'no' })).route).toBe('area');
    expect(assessmentRoute(loss('l'), notif('m', { localised: UNKNOWN })).route).toBe('unclear');
  });
  it('sends widespread perils to the area approach', () => {
    expect(assessmentRoute(loss('l', { peril: 'drought' }), n).route).toBe('area');
  });
  it('handles harvested crops and prevented sowing', () => {
    expect(assessmentRoute(loss('l', { stage: 'harvested', peril: 'unseasonalRain' }), n).route).toBe('postHarvest');
    expect(assessmentRoute(loss('l', { stage: 'harvested', peril: 'pestDisease' }), n).route).toBe('unclear');
    expect(assessmentRoute(loss('l', { stage: 'preventedSowing' }), n).route).toBe('unclear');
  });
});

describe('season boundaries and date calculations', () => {
  const base = [notif('n'), enrol('e')];
  it('flags a loss before cover starts, and accepts the first day of cover', () => {
    expect(find(run([...base, loss('l', { on: '2026-06-14' })]), 'l-season').text).toMatch(/before the cover start/);
    expect(find(run([...base, loss('l', { on: '2026-06-15' })]), 'l-season')).toBeUndefined();
  });
  it('flags a standing-crop loss after the notified harvest date, but not on it', () => {
    expect(find(run([...base, loss('l', { on: '2026-10-31' })]), 'l-season')).toBeUndefined();
    expect(find(run([...base, loss('l', { on: '2026-11-01' })]), 'l-season').calculation).toEqual(['2026-11-01 - 2026-10-31 = 1 days after']);
  });
  it('notes a localised loss within 15 days of the harvest date', () => {
    expect(find(run([...base, loss('l', { on: '2026-10-16' })]), 'l-near-harvest').calculation).toEqual(['2026-10-31 - 2026-10-16 = 15 days']);
    expect(find(run([...base, loss('l', { on: '2026-10-15' })]), 'l-near-harvest')).toBeUndefined();
  });
  it('counts the 14-day post-harvest window', () => {
    const cut = (on) => loss('l', { stage: 'harvested', peril: 'unseasonalRain', harvestedOn: '2026-10-20', on });
    expect(find(run([...base, cut('2026-11-03')]), 'l-harvest').level).toBe('note');
    const late = find(run([...base, cut('2026-11-04')]), 'l-harvest');
    expect(late.level).toBe('check');
    expect(late.calculation).toEqual(['2026-11-04 - 2026-10-20 = 15 days after harvesting', 'Window in the 2020 guidelines: up to 14 days, ending 2026-11-03']);
  });
  it('reads the 72-hour pointer from dates, leaving day 3 open', () => {
    expect(intimationTiming('2026-09-14', '2026-09-16').level).toBe('note');
    expect(intimationTiming('2026-09-14', '2026-09-17').level).toBe('gap');
    expect(intimationTiming('2026-09-14', '2026-09-18').level).toBe('check');
    expect(intimationTiming('2026-09-14', '2026-09-13').text).toMatch(/before the loss/);
    expect(intimationTiming('2026-12-31', '2027-01-02').days).toBe(2);
  });
  it('flags premium debited after the loss for a localised claim', () => {
    expect(find(run([...base.slice(0, 1), enrol('e', { premiumOn: '2026-09-15' }), loss('l')]), 'l-premium').level).toBe('check');
  });
});

describe('missing survey record and claim steps', () => {
  const base = [notif('n'), enrol('e'), loss('l')];
  it('gives a gap before the survey pointer and a point to check after it', () => {
    expect(find(analyseCropClaim([...base, step('s1', 'intimation', '2026-09-15')], { today: '2026-09-27' }), 'l-survey').level).toBe('gap');
    const f = find(run([...base, step('s1', 'intimation', '2026-09-15')]), 'l-survey');
    expect(f.level).toBe('check');
    expect(f.calculation).toEqual(['2026-09-15 + 12 days = 2026-09-27']);
  });
  it('asks for the assessment copy after a survey', () => {
    expect(find(run([...base, step('s1', 'intimation', '2026-09-15'), step('s2', 'survey', '2026-09-20')]), 'l-survey-report').level).toBe('gap');
  });
  it('does not ask for a farm survey when the area approach applies', () => {
    expect(find(run([notif('n'), enrol('e'), loss('l', { peril: 'drought' })]), 'l-survey')).toBeUndefined();
  });
  it('reconciles amounts received with the claim decision', () => {
    const f = find(run([...base, step('s1', 'intimation', '2026-09-15'), step('s2', 'survey', '2026-09-20'), step('s3', 'surveyReport', '2026-09-22'), step('s4', 'decision', '2026-10-10', { amount: '12,000' }), step('s5', 'payment', '2026-10-20', { amount: '9,000' })]), 'l-paid');
    expect(f.calculation).toEqual(['Decision = ₹12,000.00', 'Received = ₹9,000.00 = ₹9,000.00', 'Difference = ₹3,000.00']);
  });
  it('counts grievance time pointers', () => {
    const g = step('g1', 'grievance', '2026-11-01', { forum: 'dgrc' });
    const r = step('g2', 'grievanceReply', '2026-11-12', { forum: 'dgrc' });
    expect(find(run([g, r]), 'g1-sgrc').calculation).toEqual(['2026-11-12 + 15 days = 2026-11-27']);
    expect(find(run([g, r]), 'g1-sgrc').text).toMatch(/has passed/);
    expect(find(run([step('g3', 'grievance', '2026-12-04', { forum: 'insurer' })]), 'g3-grievance')).toBeUndefined();
    expect(find(run([step('g3', 'grievance', '2026-12-03', { forum: 'insurer' })]), 'g3-grievance').level).toBe('note');
  });
});

describe('example, chronology and packet', () => {
  const { state, errors } = loadExample(ws);
  it('loads, finds points to check and uses neutral wording', () => {
    expect(errors).toEqual([]);
    const out = run(state.records);
    expect(out.some((f) => f.level === 'check')).toBe(true);
    for (const f of out) expect(wordingProblem(`${f.text} ${(f.calculation || []).join(' ')}`)).toBeNull();
  });
  it('builds a dated chronology and a packet with the missing evidence', () => {
    const { dated } = buildChronology(ws, state.records);
    expect(dated.map((e) => e.date)).toEqual([...dated.map((e) => e.date)].sort());
    const packet = buildPacket(ws, state, { today: TODAY });
    expect(packet).toContain('No docket or ticket number is recorded for the intimation.');
    expect(packet).toContain('2026-09-17 + 12 days = 2026-09-29');
  });
});

describe('page', () => {
  let root;
  let host;
  afterEach(() => {
    if (root) act(() => root.unmount());
    if (host) host.remove();
    root = null;
    host = null;
  });
  it('labels the loss fields for keyboard and screen-reader users', () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    const store = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
    act(() => root.render(<MemoryRouter><RecordWorkspace workspace={ws} storage={store} today={TODAY} /></MemoryRouter>));
    const add = [...host.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Add a crop loss');
    act(() => add.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    for (const f of ws.recordTypes.find((t) => t.id === 'loss').fields) expect(host.querySelector(`label[for="rw-loss-${f.id}"]`)).not.toBeNull();
    expect(host.querySelector('#rw-sec-assessment')).not.toBeNull();
  });
});
