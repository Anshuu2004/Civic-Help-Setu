/**
 * Citizen review of one government form (#2755).
 *
 * Start: pick a form, then an OCR result file (structured JSON from any OCR engine), the
 * synthetic sample, or typing the form by hand. An unusable OCR file falls back to manual
 * entry with a notice. The review runs in a session of the merged core
 * (formOcrCorrectionService.js) inside this tab; nothing is sent until Submit, and the
 * session is wiped after a submit, on cancel, on expiry and when the page is left.
 *
 * With `prefill` the panel resumes a submission that staff sent back: the previous values are
 * the starting point and the fields staff named need a fresh decision.
 */
import { useEffect, useRef, useState } from 'react';
import { GOVERNMENT_FORMS, SAMPLE_OCR_RESULTS, getGovernmentForm, localized } from '../../data/formOcrGovernmentForms.js';
import { announceCatalog } from '../../data/formOcrReviewStrings.js';
import { formatReceiptCode } from '../../services/formOcrReviewWorkflow.js';
import { MAX_OCR_FILE_CHARS, collectSubmission, newClientSubmissionId, parseOcrResultText, startReviewSession } from '../../services/formOcrReviewSession.js';
import FieldReviewCard from './FieldReviewCard.jsx';
import HandoffSummary from './HandoffSummary.jsx';
import { errorMessage, fieldLabel, focusById, formatTime, readFileText, workflowName } from './formReviewUi.js';

const ended = (e) => e && (e.code === 'expired' || e.code === 'closed');

function snapshot(session) {
  return { view: session.view(), readiness: session.readiness() };
}

export default function ReviewPanel({ t, language, client, permissions, initialFormId, prefill = null, onSubmitted, onPrefillDone, announce }) {
  const firstForm = getGovernmentForm(prefill ? prefill.submission.formId : initialFormId) || GOVERNMENT_FORMS[0];
  const [formId, setFormId] = useState(firstForm.id);
  const [source, setSource] = useState('sample');
  const [startError, setStartError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [boot] = useState(() => (prefill ? startReviewSession(firstForm, prefill.ocr, { language }) : null));
  const [state, setState] = useState(() => (boot ? snapshot(boot) : null));
  const [phase, setPhase] = useState(boot ? 'review' : 'start');
  const [endReason, setEndReason] = useState(null);
  const [sending, setSending] = useState(false);
  const [submitError, setSubmitError] = useState(null);
  const [result, setResult] = useState(null);
  const [assistedPresent, setAssistedPresent] = useState(false);
  const [assistedConsent, setAssistedConsent] = useState(false);
  const [track, setTrack] = useState(false);
  const sessionRef = useRef(boot);
  const clientIdRef = useRef(null);
  const timerRef = useRef(null);
  const fileRef = useRef(null);
  const headingRef = useRef(null);
  const mountedRef = useRef(false);

  const reviewForm = getGovernmentForm(state ? state.view.schemaId : formId) || firstForm;
  const canAssist = !prefill && permissions.includes('submit_assisted');
  const showTrack = !prefill && client.mode === 'live' && !(assistedPresent || assistedConsent);

  // Wipe the session when the panel really unmounts (deferred, so a development remount does not count).
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      setTimeout(() => {
        if (mountedRef.current) return;
        clearTimeout(timerRef.current);
        if (sessionRef.current) sessionRef.current.cancel();
      }, 0);
    };
  }, []);

  // Move focus to the heading of each new step (not on first load).
  const lastPhaseRef = useRef(boot ? null : 'start');
  useEffect(() => {
    if (lastPhaseRef.current === phase) return;
    lastPhaseRef.current = phase;
    if (headingRef.current) headingRef.current.focus();
  }, [phase]);

  const scheduleExpiry = (session, expiresAt) => {
    clearTimeout(timerRef.current);
    const wait = Math.max(1000, expiresAt - Date.now() + 500);
    timerRef.current = setTimeout(() => {
      if (sessionRef.current !== session) return;
      try {
        session.view();
      } catch (e) {
        if (ended(e)) finish('expired');
      }
    }, wait);
  };

  useEffect(() => {
    if (boot) scheduleExpiry(boot, boot.view().expiresAt);
    // Runs once for a resumed submission; later sessions schedule their own expiry.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [boot]);

  function finish(reason) {
    clearTimeout(timerRef.current);
    if (sessionRef.current) sessionRef.current.cancel();
    sessionRef.current = null;
    setState(null);
    setEndReason(reason);
    setPhase('ended');
    if (reason === 'expired') announce(t('review.expired'));
  }

  function refresh() {
    const session = sessionRef.current;
    if (!session) return false;
    try {
      setState(snapshot(session));
      return true;
    } catch (e) {
      if (ended(e)) finish('expired');
      return false;
    }
  }

  function start(form, ocr, startNotice) {
    const session = startReviewSession(form, ocr, { language });
    if (sessionRef.current) sessionRef.current.cancel();
    sessionRef.current = session;
    clientIdRef.current = newClientSubmissionId();
    const snap = snapshot(session);
    setState(snap);
    setNotice(startNotice);
    setSubmitError(null);
    setResult(null);
    setAssistedPresent(false);
    setAssistedConsent(false);
    setTrack(false);
    setPhase('review');
    scheduleExpiry(session, snap.view.expiresAt);
  }

  async function begin() {
    setStartError(null);
    const form = getGovernmentForm(formId) || GOVERNMENT_FORMS[0];
    if (source === 'sample') return start(form, SAMPLE_OCR_RESULTS[form.id] || null, null);
    if (source === 'manual') return start(form, null, null);
    const file = fileRef.current && fileRef.current.files ? fileRef.current.files[0] : null;
    if (!file) {
      setStartError(t('ocr.ocr_empty'));
      return undefined;
    }
    let parsed;
    if (typeof file.type === 'string' && /^(image|video|audio)\//.test(file.type)) parsed = { ok: false, code: 'ocr_image_data' };
    else if (file.size > MAX_OCR_FILE_CHARS * 4) parsed = { ok: false, code: 'ocr_too_large' };
    else {
      const text = await readFileText(file).catch(() => '');
      parsed = parseOcrResultText(text);
    }
    if (fileRef.current) fileRef.current.value = '';
    if (!parsed.ok) return start(form, null, `${t('ocr.fallback')} ${t(`ocr.${parsed.code}`)}`);
    if (parsed.formId && parsed.formId !== form.id) return start(form, null, `${t('ocr.fallback')} ${t('ocr.wrong_form')}`);
    return start(form, parsed.ocr, null);
  }

  function apply(key, action, doneKey) {
    const session = sessionRef.current;
    if (!session) return;
    try {
      action(session);
    } catch (e) {
      if (ended(e)) finish('expired');
      else announce(t('error.invalid_value'));
      return;
    }
    if (refresh() && key) announce(`${t(doneKey)} ${session.announce(key, announceCatalog(t))}`);
  }

  function reveal(key) {
    const session = sessionRef.current;
    if (!session) return null;
    try {
      return session.reveal(key);
    } catch (e) {
      if (ended(e)) finish('expired');
      return null;
    }
  }

  function bulkConfirm() {
    const session = sessionRef.current;
    if (!session) return;
    let keys;
    try {
      keys = session.confirmHighConfidence();
    } catch (e) {
      if (ended(e)) finish('expired');
      return;
    }
    if (refresh()) {
      announce(t('review.bulkDone', { n: keys.length }));
      focusById('fr-review-counts');
    }
  }

  function cancel() {
    finish('cancelled');
    announce(t('review.cancelled'));
  }

  async function addToTracker(submission, reference) {
    try {
      const { addManualApplication, DUPLICATE_APPLICATION } = await import('../../services/trackingService.js');
      try {
        addManualApplication({
          referenceId: reference,
          serviceName: (submission.handoff && submission.handoff.tracking && submission.handoff.tracking.serviceName) || 'Government form',
          category: (submission.handoff && submission.handoff.tracking && submission.handoff.tracking.category) || 'General',
          appliedDate: new Date(submission.submittedAtMs).toISOString().slice(0, 10),
          status: 'submitted',
        });
      } catch (e) {
        if (!e || e.code !== DUPLICATE_APPLICATION) throw e;
      }
      return true;
    } catch {
      return false;
    }
  }

  async function submit() {
    const session = sessionRef.current;
    if (!session || sending) return;
    const assisted = assistedPresent || assistedConsent;
    if (assisted && !(assistedPresent && assistedConsent)) {
      setSubmitError({ message: t('submit.assistedBoth'), keys: [] });
      return;
    }
    let collected;
    try {
      if (!session.readiness().ready) return;
      collected = collectSubmission(session);
    } catch (e) {
      if (ended(e)) finish('expired');
      return;
    }
    const form = reviewForm;
    let body;
    if (prefill) {
      body = { formVersion: form.version, language, values: collected.values, acknowledged: collected.acknowledged };
    } else {
      body = { clientSubmissionId: clientIdRef.current, formId: form.id, formVersion: form.version, language, mode: collected.mode, values: collected.values, acknowledged: collected.acknowledged };
      if (collected.engine) body.engine = collected.engine;
      if (collected.ocrAnalytics) body.ocrAnalytics = collected.ocrAnalytics;
      if (assisted) body.assisted = { applicantPresent: true, applicantConsent: true };
    }
    setSending(true);
    setSubmitError(null);
    const response = prefill ? await client.resubmit(prefill.submission.submissionId, body) : await client.submit(body);
    setSending(false);
    if (!response.ok) {
      const keys = [...new Set([...(response.unreviewed || []), ...(response.unacknowledged || []).map((u) => u.field)])];
      setSubmitError({ message: errorMessage(t, response), keys, notReady: response.code === 'not_ready' });
      announce(errorMessage(t, response));
      return;
    }
    clearTimeout(timerRef.current);
    session.cancel();
    sessionRef.current = null;
    const reference = response.trackingReference || response.submission.reference;
    let tracked = null;
    if (track && showTrack && !response.duplicate) tracked = await addToTracker(response.submission, reference);
    setState(null);
    setResult({ submission: response.submission, reference, receiptCode: response.receiptCode || null, duplicate: response.duplicate === true, tracked });
    setPhase('result');
    announce(`${t('result.heading')}. ${t('result.reference', { ref: reference })}`);
    if (onSubmitted) onSubmitted(response);
  }

  function again() {
    if (prefill && onPrefillDone) {
      onPrefillDone();
      return;
    }
    setResult(null);
    setNotice(null);
    setEndReason(null);
    setPhase('start');
  }

  if (phase === 'start') {
    const form = getGovernmentForm(formId) || GOVERNMENT_FORMS[0];
    return (
      <section className="fr-section" aria-labelledby="fr-start-heading">
        <h2 id="fr-start-heading" ref={headingRef} tabIndex={-1}>{t('start.heading')}</h2>
        <p className="fr-note">{t('start.privacy')}</p>
        <div className="fr-control">
          <label htmlFor="fr-form">{t('start.form')}</label>
          <select id="fr-form" value={formId} onChange={(e) => setFormId(e.target.value)} aria-describedby="fr-form-summary">
            {GOVERNMENT_FORMS.map((f) => <option key={f.id} value={f.id}>{localized(f.title, language)}</option>)}
          </select>
          <p id="fr-form-summary" className="fr-help">{localized(form.summary, language)}</p>
        </div>
        <fieldset className="fr-choices">
          <legend>{t('start.how')}</legend>
          {[['sample', 'start.sample'], ['file', 'start.file'], ['manual', 'start.manual']].map(([value, key]) => (
            <label key={value} className="fr-choice">
              <input type="radio" name="fr-source" value={value} checked={source === value} onChange={() => setSource(value)} /> {t(key)}
            </label>
          ))}
        </fieldset>
        {source === 'file' ? (
          <div className="fr-control">
            <label htmlFor="fr-ocr-file">{t('start.fileInput')}</label>
            <input id="fr-ocr-file" ref={fileRef} type="file" accept=".json,application/json" aria-describedby="fr-ocr-file-help" />
            <p id="fr-ocr-file-help" className="fr-help">{t('start.fileHelp')}</p>
          </div>
        ) : null}
        {startError ? <p className="fr-error" role="alert">{startError}</p> : null}
        <div className="fr-actions">
          <button type="button" className="fr-primary" onClick={begin}>{t('start.button')}</button>
        </div>
      </section>
    );
  }

  if (phase === 'ended') {
    return (
      <section className="fr-section" aria-labelledby="fr-ended-heading">
        <h2 id="fr-ended-heading" ref={headingRef} tabIndex={-1}>{t('tab.review')}</h2>
        <p className="fr-note" role="status">{endReason === 'expired' ? t('review.expired') : t('review.cancelled')}</p>
        <div className="fr-actions">
          <button type="button" className="fr-primary" onClick={again}>{t('review.startAgain')}</button>
        </div>
      </section>
    );
  }

  if (phase === 'result' && result) {
    const workflow = result.submission.handoff ? workflowName(t, result.submission.handoff.workflowId) : '';
    const route = result.submission.handoff && result.submission.handoff.route;
    return (
      <section className="fr-section" aria-labelledby="fr-result-heading">
        <h2 id="fr-result-heading" ref={headingRef} tabIndex={-1}>{t('result.heading')}</h2>
        <p className="fr-reference">{t('result.reference', { ref: result.reference })}</p>
        {result.duplicate ? <p className="fr-note">{t('result.duplicate')}</p> : null}
        {result.receiptCode ? (
          <p className="fr-note fr-note-ok fr-receipt">{t('result.receipt', { code: formatReceiptCode(result.receiptCode) })}</p>
        ) : null}
        {workflow ? <h3>{t('result.sentTo', { workflow })}</h3> : null}
        <HandoffSummary t={t} handoff={result.submission.handoff} />
        {route ? (
          <p>
            <a href={route}>{t('result.open', { workflow })}</a>
          </p>
        ) : null}
        {result.tracked === true ? <p className="fr-note fr-note-ok">{t('result.tracked')}</p> : null}
        {result.tracked === false ? <p className="fr-note fr-note-warn">{t('result.trackFailed')}</p> : null}
        <div className="fr-actions">
          <button type="button" onClick={again}>{t('result.another')}</button>
        </div>
      </section>
    );
  }

  if (!state) return null;
  const { view, readiness } = state;
  const defs = new Map(reviewForm.fields.map((f) => [f.key, f]));
  const flagged = new Set(prefill && prefill.submission.actionRequest ? prefill.submission.actionRequest.fields : []);
  const highCount = view.fields.filter((f) => f.source === 'ocr' && f.band === 'high' && f.status === 'needs_review' && f.issues.length === 0).length;
  const pendingKeys = [...new Set([...readiness.unreviewed, ...readiness.unacknowledged.map((u) => u.field)])];
  const label = (key) => fieldLabel(reviewForm.id, key, language);
  const intro = prefill ? t('review.previous') : view.mode === 'ocr' ? t('review.engine', { engine: `${view.engine.name} ${view.engine.version}` }) : t('review.manual');

  return (
    <section className="fr-section" aria-labelledby="fr-review-heading">
      <h2 id="fr-review-heading" ref={headingRef} tabIndex={-1}>{t('review.heading', { form: localized(reviewForm.title, language) })}</h2>
      {notice ? <p className="fr-note fr-note-warn" role="status">{notice}</p> : null}
      <p>{intro}</p>
      <p className="fr-help">{t('review.ends', { time: formatTime(view.expiresAt, language) })}</p>
      <p id="fr-review-counts" className="fr-counts" tabIndex={-1}>{t('review.counts', { fields: readiness.unreviewed.length, issues: readiness.unacknowledged.length })}</p>
      {highCount > 0 ? (
        <div className="fr-actions">
          <button type="button" onClick={bulkConfirm}>{`${t('review.bulk')} (${highCount})`}</button>
        </div>
      ) : null}
      <div className="fr-fields">
        {view.fields.map((f) => (
          <FieldReviewCard
            key={f.key}
            t={t}
            language={language}
            def={defs.get(f.key)}
            field={f}
            flagged={flagged.has(f.key)}
            onConfirm={() => apply(f.key, (s) => s.confirm(f.key), 'announce.confirmed')}
            onCorrect={(text) => apply(f.key, (s) => s.correct(f.key, text), 'announce.corrected')}
            onAcknowledge={(code) => apply(f.key, (s) => s.acknowledge(f.key, code), 'announce.kept')}
            onReveal={() => reveal(f.key)}
          />
        ))}
      </div>
      {readiness.crossIssues.length ? (
        <section className="fr-cross" aria-labelledby="fr-cross-heading">
          <h3 id="fr-cross-heading">{t('cross.heading')}</h3>
          <p className="fr-help">{t('cross.note')}</p>
          <ul className="fr-bullets">
            {readiness.crossIssues.map((c) => (
              <li key={c.id}>{t(`cross.${c.code}`, { a: label(c.fields[0]), b: label(c.fields[1]) })}</li>
            ))}
          </ul>
        </section>
      ) : null}
      <section className="fr-submit" aria-labelledby="fr-submit-heading">
        <h3 id="fr-submit-heading">{t('submit.heading')}</h3>
        {readiness.ready ? (
          <p className="fr-note fr-note-ok">{t('submit.ready')}</p>
        ) : (
          <>
            <p id="fr-not-ready">{t('submit.notReady')}</p>
            <ul className="fr-bullets">
              {pendingKeys.map((key) => (
                <li key={key}>
                  <a
                    href={`#fr-field-${key}`}
                    onClick={(e) => {
                      if (focusById(`fr-field-${key}`)) e.preventDefault();
                    }}
                  >
                    {label(key)}
                  </a>
                </li>
              ))}
            </ul>
          </>
        )}
        {canAssist ? (
          <fieldset className="fr-choices">
            <legend>{t('queue.assisted')}</legend>
            <p className="fr-help">{t('submit.assistedHelp')}</p>
            <label className="fr-choice">
              <input type="checkbox" checked={assistedPresent} onChange={(e) => setAssistedPresent(e.target.checked)} /> {t('submit.assistedPresent')}
            </label>
            <label className="fr-choice">
              <input type="checkbox" checked={assistedConsent} onChange={(e) => setAssistedConsent(e.target.checked)} /> {t('submit.assistedConsent')}
            </label>
          </fieldset>
        ) : null}
        {showTrack ? (
          <label className="fr-choice">
            <input type="checkbox" checked={track} onChange={(e) => setTrack(e.target.checked)} /> {t('submit.track')}
          </label>
        ) : null}
        {submitError ? (
          <div className="fr-error" role="alert">
            <p>{submitError.notReady ? t('submit.serverNotReady') : submitError.message}</p>
            {submitError.keys.length ? <ul className="fr-bullets">{submitError.keys.map((k) => <li key={k}>{label(k)}</li>)}</ul> : null}
          </div>
        ) : null}
        <div className="fr-actions">
          <button type="button" className="fr-primary" onClick={submit} disabled={!readiness.ready || sending} aria-describedby={readiness.ready ? undefined : 'fr-not-ready'}>
            {sending ? t('submit.sending') : prefill ? t('submit.resubmit') : t('submit.button')}
          </button>
          <button type="button" onClick={cancel}>{t('review.cancel')}</button>
        </div>
      </section>
    </section>
  );
}
