// Public-university answer-script inspection, revaluation and result-grievance workspace (#3175).
// Domain checks are pure functions of the records, so they can be read and tested on their own.
// It never predicts revised marks: it only shows dates, fees and marks the student entered.
import { daysBetween, formatMoney, formatNumber, isIsoDay, val } from '../../services/recordWorkspaceService.js';

const CHECKED = '2026-12-11';

export const ROUTE_LABEL = {
  scrutiny: 'scrutiny or re-totalling',
  copy: 'photocopy or inspection of the answer script',
  reval: 'revaluation',
  challenge: 'challenge or second revaluation',
  other: 'other review',
};
const routeOptions = Object.entries(ROUTE_LABEL).map(([id, label]) => ({ id, label: label.replace(/^./, (c) => c.toUpperCase()) }));

/** Session names match when they are the same after ignoring case, spaces and punctuation. */
export function sessionKey(s) {
  return typeof s === 'string' ? s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() : '';
}
export function sameSession(a, b) {
  return sessionKey(a) !== '' && sessionKey(a) === sessionKey(b);
}

/** Notices for one route and session, newest last. Returns { current, older, undated }. */
export function noticesFor(notices, route, session) {
  const list = notices.filter((n) => val(n, 'route') === route && sameSession(val(n, 'session'), session));
  const undated = list.filter((n) => !val(n, 'issuedOn'));
  const dated = list.filter((n) => val(n, 'issuedOn')).sort((a, b) => (val(a, 'issuedOn') < val(b, 'issuedOn') ? -1 : val(a, 'issuedOn') > val(b, 'issuedOn') ? 1 : a.id.localeCompare(b.id, 'en', { numeric: true })));
  const all = [...undated, ...dated];
  return { current: all.length ? all[all.length - 1] : null, older: all.slice(0, -1), undated, all };
}

/** Where a day falls in a notice's window: 'early', 'onTime', 'late' (late-fee period) or 'after'; null when the last date is not known. */
export function windowPosition(notice, day) {
  const last = val(notice, 'lastDate');
  if (!last || !isIsoDay(day)) return null;
  const opens = val(notice, 'opensOn');
  if (opens && day < opens) return 'early';
  if (day <= last) return 'onTime';
  const late = val(notice, 'lateLastDate');
  if (late && day <= late) return 'late';
  return 'after';
}

/** Fee the notice asks for: papers x fee per paper, plus the late fee when applying late. Null when a value is missing. */
export function expectedFee(notice, papers, late = false) {
  const per = val(notice, 'feePerPaper');
  if (per === null || !Number.isInteger(papers) || papers < 1) return null;
  const lateFee = late ? val(notice, 'lateFee') : 0;
  if (late && lateFee === null) return null;
  const base = per * papers;
  const lines = [`${papers} paper${papers === 1 ? '' : 's'} x ${formatMoney(per)} = ${formatMoney(base)}`];
  if (late) lines.push(`Late fee = ${formatMoney(lateFee)}`, `Total = ${formatMoney(base + lateFee)}`);
  return { paise: base + lateFee, lines };
}

function noticeName(n) {
  return `${ROUTE_LABEL[val(n, 'route')] || 'review'} notice for ${val(n, 'session') || 'an unnamed session'}`;
}

function amendmentFindings(notices) {
  const out = [];
  const seen = new Set();
  for (const n of notices) {
    const key = `${val(n, 'route')}|${sessionKey(val(n, 'session'))}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const g = noticesFor(notices, val(n, 'route'), val(n, 'session'));
    if (g.all.length < 2) continue;
    if (g.undated.length) {
      out.push({ id: `${g.current.id}-versions`, level: 'gap', recordIds: g.all.map((x) => x.id), text: `There are ${g.all.length} notices for the ${noticeName(g.current)}, and ${g.undated.length === 1 ? 'one has' : 'some have'} no issue date, so the workspace cannot tell which is the latest. Add the issue dates.` });
      continue;
    }
    const prev = g.older[g.older.length - 1];
    const lines = [`Earlier notice issued ${val(prev, 'issuedOn')}: last date ${val(prev, 'lastDate') || 'not known'}, fee per paper ${formatMoney(val(prev, 'feePerPaper'))}`, `Latest notice issued ${val(g.current, 'issuedOn')}: last date ${val(g.current, 'lastDate') || 'not known'}, fee per paper ${formatMoney(val(g.current, 'feePerPaper'))}`];
    out.push({ id: `${g.current.id}-versions`, level: 'note', recordIds: g.all.map((x) => x.id), text: `The ${noticeName(g.current)} was amended. The workspace uses the latest one, issued ${val(g.current, 'issuedOn')}; keep both copies.`, calculation: lines });
  }
  return out;
}

function openWindowFindings(notices, applications, today) {
  const out = [];
  const seen = new Set();
  for (const n of notices) {
    const key = `${val(n, 'route')}|${sessionKey(val(n, 'session'))}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const { current } = noticesFor(notices, val(n, 'route'), val(n, 'session'));
    const applied = applications.some((a) => val(a, 'route') === val(current, 'route') && sameSession(val(a, 'session'), val(current, 'session')));
    if (applied) continue;
    const last = val(current, 'lastDate');
    if (!last) {
      out.push({ id: `${current.id}-window`, level: 'gap', recordIds: [current.id], text: `The last date of the ${noticeName(current)} is not known.` });
      continue;
    }
    const pos = windowPosition(current, today);
    const left = daysBetween(today, last);
    const lines = [`${last} - ${today} = ${left} days`];
    if (pos === 'early') out.push({ id: `${current.id}-window`, level: 'note', recordIds: [current.id], text: `The ${noticeName(current)} opens on ${val(current, 'opensOn')}.`, calculation: lines });
    else if (pos === 'onTime') out.push({ id: `${current.id}-window`, level: left <= 2 ? 'check' : 'note', recordIds: [current.id], text: left === 0 ? `Today is the last date in the ${noticeName(current)}. If the notice gives a closing time, that time also matters.` : `${left} day${left === 1 ? '' : 's'} left until the last date in the ${noticeName(current)}, counting the last date as open.`, calculation: lines });
    else if (pos === 'late') out.push({ id: `${current.id}-window`, level: 'check', recordIds: [current.id], text: `The last date in the ${noticeName(current)} has passed, but the late-fee period you entered runs until ${val(current, 'lateLastDate')}.`, calculation: lines });
    else out.push({ id: `${current.id}-window`, level: 'note', recordIds: [current.id], text: `The window in the ${noticeName(current)} closed ${-left} days ago. Ask the exam office whether a later notice or a late application is possible.`, calculation: lines });
  }
  return out;
}

function applicationFindings(app, notices, results, responses, today) {
  const out = [];
  const route = val(app, 'route');
  const session = val(app, 'session');
  const sent = val(app, 'submittedOn');
  const name = `${ROUTE_LABEL[route] || 'review'} application for ${session || 'an unnamed session'}`;
  const { current } = noticesFor(notices, route, session);
  const matchingResults = results.filter((r) => sameSession(val(r, 'session'), session));
  if (!matchingResults.length) {
    out.push({ id: `${app.id}-session`, level: 'gap', recordIds: [app.id], text: `No result notice you entered has the session "${session || 'not known'}" of the ${name}. Copy the session exactly as printed on the result so the dates can be matched.` });
  } else {
    const pub = val(matchingResults[0], 'publishedOn');
    if (pub && sent && sent < pub) out.push({ id: `${app.id}-before`, level: 'check', recordIds: [app.id, matchingResults[0].id], text: `The ${name} is dated ${sent}, before the result for that session was published on ${pub}. Check the session and the dates.` });
  }
  if (!current) {
    out.push({ id: `${app.id}-notice`, level: 'gap', recordIds: [app.id], text: `No notice for ${ROUTE_LABEL[route] || 'this route'} with the session "${session || 'not known'}" is entered, so the date and fee of the ${name} cannot be checked.` });
  } else if (!sent) {
    out.push({ id: `${app.id}-notice`, level: 'gap', recordIds: [app.id], text: `The date of the ${name} is not known, so it cannot be compared with the notice.` });
  } else {
    const pos = windowPosition(current, sent);
    const last = val(current, 'lastDate');
    const lines = last ? [`Last date in the notice issued ${val(current, 'issuedOn') || '(date not known)'}: ${last}`, `${sent} - ${last} = ${daysBetween(last, sent)} days`] : [];
    const text = {
      early: `The ${name} is dated ${sent}, before the window in the notice opened on ${val(current, 'opensOn')}. Ask the office whether it was accepted.`,
      onTime: `The ${name} was made on ${sent}, within the window of the latest notice${sent === last ? ' (on the last date itself; a closing time on that day would also matter)' : ''}.`,
      late: `The ${name} was made on ${sent}, in the late-fee period of the latest notice.`,
      after: `The ${name} is dated ${sent}, after the last date in the latest notice you entered. Ask the office whether it was accepted and keep its reply.`,
    };
    out.push(pos
      ? { id: `${app.id}-date`, level: pos === 'onTime' || pos === 'late' ? 'note' : 'check', recordIds: [app.id, current.id], text: text[pos], calculation: lines }
      : { id: `${app.id}-date`, level: 'gap', recordIds: [app.id, current.id], text: `The last date in the notice for the ${name} is not known.` });
    const papers = val(app, 'papers');
    const fee = expectedFee(current, Number.isInteger(papers) ? papers : null, pos === 'late');
    const paid = val(app, 'feePaid');
    if (!fee || paid === null) {
      out.push({ id: `${app.id}-fee`, level: 'gap', recordIds: [app.id, current.id], text: `The fee for the ${name} cannot be compared: the number of papers, the fee in the notice or the amount paid is not known.` });
    } else {
      const diff = paid - fee.paise;
      out.push({ id: `${app.id}-fee`, level: diff === 0 ? 'note' : 'check', recordIds: [app.id, current.id], text: diff === 0 ? `The fee paid for the ${name} matches the notice.` : `The fee paid for the ${name} differs from the notice by ${formatMoney(Math.abs(diff))}. Check the receipt and ask the office how the fee was worked out.`, calculation: [...fee.lines, `Paid = ${formatMoney(paid)}`, `Difference = ${formatMoney(diff)}`] });
    }
  }
  if (sent) {
    const reply = responses.filter((r) => val(r, 'route') === route && sameSession(val(r, 'session'), session) && val(r, 'receivedOn') && val(r, 'receivedOn') >= sent && val(r, 'outcome') !== 'pending')
      .sort((a, b) => (val(a, 'receivedOn') < val(b, 'receivedOn') ? -1 : 1))[0];
    if (reply) {
      out.push({ id: `${app.id}-reply`, level: 'note', recordIds: [app.id, reply.id], text: `A response to the ${name} came ${daysBetween(sent, val(reply, 'receivedOn'))} days after you applied.`, calculation: [`${val(reply, 'receivedOn')} - ${sent} = ${daysBetween(sent, val(reply, 'receivedOn'))} days`] });
    } else {
      const waited = daysBetween(sent, today);
      const promised = current ? val(current, 'replyDays') : null;
      const lines = [`${today} - ${sent} = ${waited} days`];
      if (promised !== null) lines.push(`The notice mentions ${formatNumber(promised)} days`);
      out.push({
        id: `${app.id}-reply`,
        level: promised !== null && waited > promised ? 'check' : 'note',
        recordIds: [app.id],
        text: promised !== null && waited > promised
          ? `No response to the ${name} is recorded after ${waited} days, more than the ${formatNumber(promised)} days the notice mentions. Ask the exam office for the status in writing.`
          : `No response to the ${name} is recorded yet: ${waited} days so far.`,
        calculation: lines,
      });
    }
  }
  return out;
}

function marksFindings(results) {
  return results.filter((r) => val(r, 'marksOriginal') !== null && val(r, 'marksRevised') !== null).map((r) => {
    const a = val(r, 'marksOriginal');
    const b = val(r, 'marksRevised');
    const max = val(r, 'maxMarks');
    const lines = [`Revised ${formatNumber(b)} - original ${formatNumber(a)} = ${formatNumber(b - a)}`];
    if (max !== null && (a > max || b > max)) return { id: `${r.id}-marks`, level: 'check', recordIds: [r.id], text: `A mark entered for ${val(r, 'paper') || 'this paper'} is above the maximum of ${formatNumber(max)}. Check what you typed.`, calculation: lines };
    return { id: `${r.id}-marks`, level: 'note', recordIds: [r.id], text: `The marks for ${val(r, 'paper') || 'this paper'} changed by ${formatNumber(b - a)} between the original and the revised result you entered.`, calculation: lines };
  });
}

export function analyseExamGrievance(records, ctx = {}) {
  const today = isIsoDay(ctx.today) ? ctx.today : CHECKED;
  const of = (t) => records.filter((r) => r.type === t);
  const notices = of('notice');
  const apps = of('application');
  return [
    ...amendmentFindings(notices),
    ...openWindowFindings(notices, apps, today),
    ...apps.flatMap((a) => applicationFindings(a, notices, of('result'), of('response'), today)),
    ...marksFindings(of('result')),
  ];
}

export function routeExamGrievance(a = {}) {
  const routes = {
    total: ['Scrutiny or re-totalling', 'Scrutiny or re-totalling checks that every answer was marked and that the marks were added up and carried over correctly. It usually does not mark the answers again.'],
    see: ['Photocopy or inspection of the answer script', 'A photocopy or inspection lets you see how the script was marked. Some universities ask for it before a revaluation can be applied for.'],
    marking: ['Revaluation', 'Revaluation is a fresh marking, usually by another examiner. Universities differ on which papers can be revalued, how the new marks are combined and whether they can go down.'],
  };
  const reasons = [];
  let uncertain = false;
  const [title, text] = routes[a.concern] || ['The route is not settled yet', 'The university\'s ordinance or exam notice lists the review routes it offers and what each covers. The names differ between universities.'];
  if (!routes[a.concern]) uncertain = true;
  const win = {
    open: 'Add the notice below: the workspace counts the days left and works out the fee.',
    closed: 'Ask the exam office whether a late application or a later notice is possible, and keep its reply.',
    notyet: 'Watch the exam branch notices and the university website, and note the date each notice was issued.',
  };
  if (win[a.window]) reasons.push(win[a.window]);
  else uncertain = true;
  const kind = {
    central: 'If the university does not settle it, its students\' grievance committee or Ombudsperson under the UGC regulations, the UGC e-Samadhan portal and CPGRAMS are further routes.',
    state: 'If the university does not settle it, its students\' grievance committee or Ombudsperson under the UGC regulations, the State higher education department and the UGC e-Samadhan portal are further routes.',
    other: 'If the university does not settle it, its students\' grievance committee or Ombudsperson under the UGC regulations and the UGC e-Samadhan portal are further routes.',
  };
  if (kind[a.kind]) reasons.push(kind[a.kind]);
  else uncertain = true;
  reasons.push('No route can say what the revised marks will be. This workspace never predicts them.');
  return { title, text, reasons, uncertain };
}

const noticeStates = ['unknown', 'blank', 'na', 'unreadable'];

export default {
  slug: 'university-exam-result-grievance',
  issue: 3175,
  title: 'University exam answer-script, revaluation and result grievance',
  summary: 'Tell scrutiny, photocopy and revaluation apart, keep each university notice with its window, fee and office, check your application date and fee against the latest amended notice, and track responses, without predicting any marks.',
  jurisdiction: 'India. Each university\'s Act, ordinances and exam notices set the review routes, windows, fees and offices. None was checked for any university; UGC regulations on students\' grievances apply across universities.',
  reviewNote: 'A qualified person has not reviewed this workspace. Review routes, fees, deadlines and whether marks can go down are set by each university and change each session, so check the latest notice from your university before relying on anything here.',
  intro: [
    'Enter what your university\'s notice says for each review route and session, your result, the applications you made and the responses you got. Mark a value as not known, blank or unreadable instead of guessing.',
    'The workspace never asks for your roll number, enrolment number or any identity number, and it never predicts revised marks or a change in result.',
  ],
  persistence: 'device',
  findingsNote: 'Worked out only from the notices and receipts you entered. A late date or a fee difference is a question for the exam office, not a finding about anyone.',
  provenance: [
    { id: 'notice', label: 'University notice or website' },
    { id: 'result', label: 'Published result or marks statement' },
    { id: 'receipt', label: 'Application form or payment receipt' },
    { id: 'letter', label: 'Letter, e-mail or message from the university' },
    { id: 'own', label: 'Your own note' },
  ],
  questions: [
    { id: 'concern', text: 'What is your concern about the result?', options: [
      { id: 'total', label: 'Marks may have been added up wrongly or an answer left unmarked' },
      { id: 'see', label: 'I want to see my evaluated answer script' },
      { id: 'marking', label: 'I think an answer was under-marked' },
      { id: 'unsure', label: 'Not sure' },
    ] },
    { id: 'window', text: 'Has the university published a window for it?', options: [
      { id: 'open', label: 'Yes, and it is open' },
      { id: 'closed', label: 'Yes, but it has closed' },
      { id: 'notyet', label: 'No notice yet' },
      { id: 'unsure', label: 'Not sure' },
    ] },
    { id: 'kind', text: 'What kind of university is it?', options: [
      { id: 'central', label: 'Central university' },
      { id: 'state', label: 'State public university' },
      { id: 'other', label: 'Deemed, private or other university' },
      { id: 'unsure', label: 'Not sure' },
    ] },
  ],
  questionsTitle: 'Which review route may fit',
  route: routeExamGrievance,
  sections: [
    { id: 'routes', title: 'The review routes, in general', paragraphs: ['Universities use different names, and not every university offers every route. The notice or ordinance of your university decides what each one covers.'], items: [
      'Scrutiny or re-totalling: checks that all answers were marked and totals carried over. Answers are usually not marked again.',
      'Photocopy or inspection: you get a copy of, or see, your evaluated script.',
      'Revaluation: a fresh marking, usually by another examiner, with the university\'s own rules on how the result is used.',
      'Challenge or second revaluation: offered by some universities after a revaluation.',
    ] },
  ],
  sources: [
    { id: 'ugc', label: 'University Grants Commission', url: 'https://www.ugc.gov.in/', checkedOn: CHECKED, covers: 'National body for universities. It publishes regulations and notices on redressal of students\' grievances, lists of universities and their Ombudspersons, and runs the e-Samadhan grievance portal.' },
    { id: 'code', label: 'India Code', url: 'https://indiacode.gov.in/', checkedOn: CHECKED, covers: 'Official database of Indian Acts, including the Acts that set up central universities and, where States have added them, State university Acts.' },
    { id: 'pg', label: 'CPGRAMS public grievance portal', url: 'https://pgportal.gov.in/', checkedOn: CHECKED, covers: 'Central portal for grievances to ministries and departments of the Government of India.' },
  ],
  steps: [
    { title: 'Keep the result and the notice', what: 'Save the result page or marks statement and the exam branch notice for the review route, with the date each was published. Download or print them; web pages change.', sources: ['ugc'] },
    { title: 'Apply within the window', what: 'Apply for the route you chose through the channel in the notice, pay the fee shown and keep the receipt and the application number.', who: 'Controller of examinations or exam branch', sources: ['code'] },
    { title: 'Ask for the status in writing', what: 'If no response comes in the time the notice mentions, write to the exam branch with your application and receipt references.', who: 'Exam branch', sources: ['code'] },
    { title: 'University grievance route', what: 'If it is not settled, use the university\'s students\' grievance committee or Ombudsperson. UGC regulations on students\' grievances provide for them.', who: 'Students\' grievance committee or Ombudsperson', sources: ['ugc'] },
    { title: 'UGC e-Samadhan', what: 'A grievance about a university can also be raised on UGC\'s e-Samadhan portal.', who: 'University Grants Commission', sources: ['ugc'] },
    { title: 'Central grievance portal', what: 'For a central university, a grievance can also be raised on CPGRAMS.', who: 'Government of India', sources: ['pg'] },
  ],
  checklists: [
    { id: 'papers', title: 'Papers to keep together', items: ['Result page or marks statement with its publication date', 'Every version of the review notice, including amendments and date extensions', 'Application form and its acknowledgement', 'Payment receipt with the transaction reference', 'Responses from the university and the revised result, if any'] },
  ],
  glossary: [
    { term: 'Scrutiny or re-totalling', also: 'पुनर्योग', meaning: 'A check that every answer was marked and the marks were added up correctly.' },
    { term: 'Revaluation', also: 'पुनर्मूल्यांकन', meaning: 'A fresh marking of the answer script, usually by another examiner.' },
    { term: 'Photocopy of answer script', also: 'उत्तर पुस्तिका की प्रति', meaning: 'A copy of your evaluated script, given on application.' },
    { term: 'Ordinance', also: 'अध्यादेश', meaning: 'A university\'s own rules made under its Act, for example on examinations.' },
    { term: 'Controller of examinations', also: 'परीक्षा नियंत्रक', meaning: 'The officer in charge of a university\'s examinations and results.' },
    { term: 'Ombudsperson', meaning: 'An independent person appointed to hear students\' grievances that the university has not settled.' },
  ],
  recordTypes: [
    {
      id: 'notice',
      label: 'University notice',
      plural: 'university notices',
      article: 'a',
      description: 'One entry per notice for a review route and session. An amended notice or date extension is a new entry.',
      provenance: ['notice', 'letter', 'own'],
      compare: true,
      dates: [{ field: 'issuedOn', label: 'Notice issued' }, { field: 'lastDate', label: 'Last date to apply' }],
      summary: (r) => `${(ROUTE_LABEL[val(r, 'route')] || 'Review').replace(/^./, (c) => c.toUpperCase())}: ${val(r, 'session') || 'session not known'}${val(r, 'issuedOn') ? ` (issued ${val(r, 'issuedOn')})` : ''}`,
      fields: [
        { id: 'university', label: 'University as named on the notice', kind: 'text', maxLength: 160, states: ['unknown'] },
        { id: 'session', label: 'Exam session as printed', kind: 'text', required: true, maxLength: 120, help: 'For example "B.Sc. Semester 5, November 2026". Use the same words as on your result.' },
        { id: 'route', label: 'Review route', kind: 'select', required: true, options: routeOptions },
        { id: 'version', label: 'Version', kind: 'select', states: ['unknown'], options: [
          { id: 'original', label: 'Original notice' },
          { id: 'amended', label: 'Amended notice or corrigendum' },
          { id: 'extended', label: 'Date extension' },
        ] },
        { id: 'issuedOn', label: 'Notice issued on', kind: 'date', states: ['unknown', 'unreadable'] },
        { id: 'opensOn', label: 'Applications open on', kind: 'date', states: noticeStates },
        { id: 'lastDate', label: 'Last date to apply', kind: 'date', states: ['unknown', 'unreadable'] },
        { id: 'lateLastDate', label: 'Last date with a late fee', kind: 'date', states: noticeStates },
        { id: 'feePerPaper', label: 'Fee per paper', kind: 'money', states: noticeStates },
        { id: 'lateFee', label: 'Late fee per application', kind: 'money', states: noticeStates },
        { id: 'eligibility', label: 'Who may apply, as stated', kind: 'text', maxLength: 300, states: ['unknown', 'blank'] },
        { id: 'office', label: 'Office that handles it', kind: 'text', maxLength: 160, states: ['unknown', 'blank'] },
        { id: 'replyDays', label: 'Days within which the notice says the outcome is given', kind: 'number', min: 0, max: 365, states: noticeStates },
        { id: 'ref', label: 'Notice number', kind: 'ref', maxLength: 60, states: ['unknown', 'blank'] },
        { id: 'checkedOn', label: 'When you looked at it', kind: 'date', states: ['unknown'] },
      ],
    },
    {
      id: 'result',
      label: 'Result',
      plural: 'results',
      description: 'The result for one paper. Enter a revised mark only when the university has published it.',
      provenance: ['result', 'letter', 'own'],
      dates: [{ field: 'publishedOn', label: 'Result published' }],
      summary: (r) => `Result: ${val(r, 'session') || 'session not known'}${val(r, 'paper') ? `, ${val(r, 'paper')}` : ''}`,
      fields: [
        { id: 'session', label: 'Exam session as printed', kind: 'text', required: true, maxLength: 120 },
        { id: 'publishedOn', label: 'Result published on', kind: 'date', states: ['unknown', 'unreadable'] },
        { id: 'paper', label: 'Paper or subject code', kind: 'text', maxLength: 80, states: ['unknown', 'na'] },
        { id: 'maxMarks', label: 'Maximum marks', kind: 'number', min: 0, states: ['unknown', 'blank', 'na'] },
        { id: 'marksOriginal', label: 'Marks in the first result', kind: 'number', min: 0, states: ['unknown', 'unreadable'] },
        { id: 'marksRevised', label: 'Marks in the revised result, once published', kind: 'number', min: 0, states: ['na', 'unknown', 'unreadable'] },
      ],
    },
    {
      id: 'application',
      label: 'Application',
      plural: 'applications',
      provenance: ['receipt', 'own'],
      dates: [{ field: 'submittedOn', label: 'Applied' }],
      summary: (r) => `Applied for ${ROUTE_LABEL[val(r, 'route')] || 'a review'}: ${val(r, 'session') || 'session not known'}`,
      fields: [
        { id: 'route', label: 'Review route', kind: 'select', required: true, options: routeOptions },
        { id: 'session', label: 'Exam session as printed', kind: 'text', required: true, maxLength: 120 },
        { id: 'submittedOn', label: 'Submitted on', kind: 'date', states: ['unknown'] },
        { id: 'papers', label: 'Number of papers', kind: 'number', min: 1, max: 50, states: ['unknown'] },
        { id: 'feePaid', label: 'Fee paid', kind: 'money', states: ['unknown', 'na'] },
        { id: 'applicationRef', label: 'Application number', kind: 'ref', maxLength: 60, states: ['unknown', 'na'] },
        { id: 'receiptRef', label: 'Receipt or transaction reference', kind: 'ref', maxLength: 60, states: ['unknown', 'na'] },
        { id: 'note', label: 'Your note', kind: 'longtext', private: true, help: 'Kept on this page only and left out of the packet.' },
      ],
    },
    {
      id: 'response',
      label: 'Response',
      plural: 'responses',
      provenance: ['letter', 'result', 'own'],
      dates: [{ field: 'receivedOn', label: 'Response' }],
      summary: (r) => `Response: ${{ noChange: 'no change', changed: 'marks changed', copyGiven: 'copy given', rejected: 'not accepted', pending: 'still being processed' }[val(r, 'outcome')] || 'outcome not known'}`,
      fields: [
        { id: 'route', label: 'Review route', kind: 'select', required: true, options: routeOptions },
        { id: 'session', label: 'Exam session as printed', kind: 'text', required: true, maxLength: 120 },
        { id: 'receivedOn', label: 'Received on', kind: 'date', states: ['unknown'] },
        { id: 'outcome', label: 'What it said', kind: 'select', states: ['unknown'], options: [
          { id: 'noChange', label: 'No change' },
          { id: 'changed', label: 'Marks changed' },
          { id: 'copyGiven', label: 'Copy of the script given' },
          { id: 'rejected', label: 'Application not accepted' },
          { id: 'pending', label: 'Still being processed' },
        ] },
        { id: 'detail', label: 'What was said, in its own words', kind: 'longtext', states: ['unknown', 'blank'] },
      ],
    },
  ],
  analyse: analyseExamGrievance,
  example: {
    title: 'an invented semester result with an amended revaluation notice',
    today: '2026-12-11',
    records: [
      { type: 'result', provenance: 'result', values: { session: 'B.Sc. Semester 5, November 2026', publishedOn: '2026-11-28', paper: 'PHY-501', maxMarks: '100', marksOriginal: '38', marksRevised: { state: 'na' } } },
      { type: 'notice', provenance: 'notice', values: { university: 'Example State University', session: 'B.Sc. Semester 5, November 2026', route: 'reval', version: 'original', issuedOn: '2026-12-01', opensOn: '2026-12-01', lastDate: '2026-12-08', lateLastDate: { state: 'na' }, feePerPaper: '500', lateFee: { state: 'na' }, office: 'Exam branch, revaluation section', replyDays: '30', ref: 'EX-NOTICE-101', checkedOn: '2026-12-01' } },
      { type: 'notice', provenance: 'notice', values: { university: 'Example State University', session: 'B.Sc. Semester 5, November 2026', route: 'reval', version: 'extended', issuedOn: '2026-12-07', opensOn: '2026-12-01', lastDate: '2026-12-12', lateLastDate: { state: 'na' }, feePerPaper: '500', lateFee: { state: 'na' }, office: 'Exam branch, revaluation section', replyDays: '30', ref: 'EX-NOTICE-101A', checkedOn: '2026-12-07' } },
      { type: 'notice', provenance: 'notice', values: { session: 'B.Sc. Semester 5, November 2026', route: 'scrutiny', version: 'original', issuedOn: '2026-12-01', opensOn: '2026-12-01', lastDate: '2026-12-10', lateLastDate: '2026-12-15', feePerPaper: '200', lateFee: '100', replyDays: '15', checkedOn: '2026-12-01' } },
      { type: 'application', provenance: 'receipt', values: { route: 'reval', session: 'B.Sc. Semester 5, November 2026', submittedOn: '2026-12-09', papers: '2', feePaid: '1000', applicationRef: 'APP-EXAMPLE-7', receiptRef: 'TXN-EXAMPLE-7' } },
      { type: 'application', provenance: 'receipt', values: { route: 'scrutiny', session: 'BSc Sem 5 Nov 2026', submittedOn: '2026-12-11', papers: '1', feePaid: '200', applicationRef: { state: 'unknown' }, receiptRef: 'TXN-EXAMPLE-8' } },
    ],
  },
};
