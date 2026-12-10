/**
 * src/pages/DocumentVerificationWorkspace.jsx
 *
 * Citizen document check against the optional transparency log (#2757).
 *
 * The selected file is hashed in this browser with Web Crypto and never uploaded. Only a
 * 4-character fingerprint prefix is sent; the proof bundles that come back are checked
 * here with the core verifier from documentTransparencyLogService.js (PR #2912), against
 * the signed log head and the public keyring (pinned at build time when configured), and
 * optionally compared with an independent mirror.
 *
 * Every result other than "valid" points to the issuing office's usual process, and
 * "unknown" and "stale" are explained without suggesting the document is false. When the
 * log cannot be reached the page says so and offers the same fallback; a demo mode runs
 * the whole flow in this tab on synthetic offices and sample documents.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  checkDocument,
  createHttpDocumentLogClient,
  getDemoDocumentLogClient,
  hashFile,
  isFingerprint,
  normaliseFingerprint,
  parsePinnedKeys,
} from '../services/documentVerificationClient.js';
import { DEFAULT_CONFIG } from '../services/documentTransparencyLogService.js';
import { dayUtc, fieldStyle, hashStyle, labelStyle, shortHash, touch, useAsyncData, useDocVerifyLanguage } from '../components/documentVerification/docVerifyHelpers.js';
import { FingerprintInput, LanguagePicker, Notice } from '../components/documentVerification/DocVerifyParts.jsx';

const STALE_SAMPLE_OFFSET_MS = 25 * 3600 * 1000;
const HOUR = 3600 * 1000;
const TONE = { valid: 'ok', revoked: 'warn', replaced: 'warn', stale: 'warn', inconsistent_view: 'warn', cannot_confirm: 'warn' };
const SAMPLE_BUTTONS = Object.freeze([
  ['valid', 'valid', 0],
  ['revoked', 'revoked', 0],
  ['replaced', 'replaced', 0],
  ['unknown', 'unknown', 0],
  ['stale', 'valid', STALE_SAMPLE_OFFSET_MS],
]);

function envValue(name) {
  try {
    return import.meta.env ? import.meta.env[name] : undefined;
  } catch {
    return undefined;
  }
}

/** Optional independent mirror (VITE_DOCUMENT_LOG_MIRROR_URL, an https URL ending in /api/document-verification). */
function defaultMirrorClient() {
  const url = envValue('VITE_DOCUMENT_LOG_MIRROR_URL');
  return typeof url === 'string' && /^https:\/\/[^\s]+$/.test(url) ? createHttpDocumentLogClient({ baseUrl: url.replace(/\/+$/, '') }) : null;
}

function FallbackPanel({ t, issuer }) {
  const channel = issuer && !issuer.synthetic && issuer.conventionalChannel && issuer.conventionalChannel.url ? issuer.conventionalChannel.url : null;
  return (
    <section aria-labelledby="dv-fallback-title" style={{ marginTop: '0.75rem' }}>
      <h3 id="dv-fallback-title" style={{ fontSize: '1.05rem' }}>{t('fallback.title')}</h3>
      <p>{t('fallback.body')}</p>
      {issuer && issuer.synthetic ? <p>{t('fallback.synthetic', { issuer: issuer.name })}</p> : null}
      {channel ? (
        <p>
          {t('fallback.channel', { issuer: issuer.name })}{' '}
          <a href={channel} rel="noreferrer">{channel}</a>
        </p>
      ) : null}
      <p>
        <Link to="/document-authenticity" style={{ ...touch, display: 'inline-flex', alignItems: 'center' }}>{t('fallback.channels')}</Link>
      </p>
    </section>
  );
}

function ResultPanel({ check, t, issuers, maxHeadAgeMs, headingRef }) {
  const r = check.result || {};
  const issuerOf = (id) => issuers.find((i) => i.id === id) || null;
  const issuer = issuerOf(r.issuer) || issuerOf(check.expectedIssuer);
  const issuerName = issuer ? issuer.name : r.issuer || '-';
  const reason = r.reason ? `${t(`reason.${r.reason.code}`)}${r.reason.text ? ` ("${r.reason.text}")` : ''}` : '-';
  const vars = { issuer: issuerName, date: dayUtc(r.issuedAt), reason, next: shortHash(r.replacedBy), hours: Math.round(maxHeadAgeMs / HOUR) };
  const outcome = check.outcome;
  const head = check.signedHead && check.signedHead.head;
  return (
    <section aria-labelledby="dv-result-title" style={{ marginTop: '1rem' }}>
      <h2 style={{ fontSize: '1.2rem' }}>{t('result.heading')}</h2>
      <Notice tone={TONE[outcome] || 'info'}>
        <h3 id="dv-result-title" ref={headingRef} tabIndex={-1} style={{ marginTop: 0, fontSize: '1.1rem' }}>
          {t(`result.${outcome}.title`)}
        </h3>
        <p>{t(`result.${outcome}.body`, vars)}</p>
        {check.stale && outcome !== 'stale' && head ? <p>{t('result.staleNote', { hours: Math.floor(check.headAgeMs / HOUR) })}</p> : null}
        <p style={{ fontSize: '0.9rem' }}>{t('result.advisory')}</p>
      </Notice>
      {outcome !== 'valid' ? <FallbackPanel t={t} issuer={issuer} /> : null}
      <details style={{ marginTop: '0.5rem' }}>
        <summary style={{ ...touch, display: 'flex', alignItems: 'center', cursor: 'pointer' }}>{t('details.title')}</summary>
        <p>
          {t('form.yourFingerprint')}: <span style={hashStyle}>{check.docHash}</span>
        </p>
        {head ? <p>{t('details.head', { size: head.size, hours: Math.max(0, Math.floor(check.headAgeMs / HOUR)), keyId: head.keyId })}</p> : null}
        {check.keyNote ? <p>{t(`details.key.${check.keyNote}`)}</p> : null}
        {head ? <p>{check.mirror ? t(`details.mirror.${check.mirror.status}`) : t('details.mirror.none')}</p> : null}
      </details>
    </section>
  );
}

export default function DocumentVerificationWorkspace({ liveClient = null, demoClientFactory = getDemoDocumentLogClient, mirrorClient, pinnedKeys, nowMs = Date.now }) {
  const { language, t, setLanguage } = useDocVerifyLanguage();
  const [live] = useState(() => liveClient || createHttpDocumentLogClient());
  const [mirror] = useState(() => (mirrorClient === undefined ? defaultMirrorClient() : mirrorClient));
  const [pinned] = useState(() => (pinnedKeys === undefined ? parsePinnedKeys(envValue('VITE_DOCUMENT_LOG_PUBLIC_KEYS')) : pinnedKeys));
  const [demo, setDemo] = useState(null);
  const [demoError, setDemoError] = useState('');
  const client = demo || live;

  const loadConfig = useCallback(() => client.config(), [client]);
  const configState = useAsyncData(loadConfig, 0);
  const config = configState.data && configState.data.ok ? configState.data : null;
  const issuers = config && Array.isArray(config.issuers) ? config.issuers : [];
  const maxHeadAgeMs = config && Number.isFinite(config.maxHeadAgeMs) ? config.maxHeadAgeMs : DEFAULT_CONFIG.maxHeadAgeMs;

  const [input, setInput] = useState({ file: null, text: '' });
  const [expectedIssuer, setExpectedIssuer] = useState('');
  const [busy, setBusy] = useState('');
  const [formError, setFormError] = useState('');
  const [check, setCheck] = useState(null);
  const headingRef = useRef(null);

  useEffect(() => {
    if (check && headingRef.current) headingRef.current.focus();
  }, [check]);

  async function run(docHash, offsetMs = 0) {
    setBusy('checking');
    setCheck(null);
    try {
      const out = await checkDocument({
        client,
        docHash,
        expectedIssuer: expectedIssuer || null,
        pinnedKeys: demo ? null : pinned,
        mirrorClient: demo ? null : mirror,
        now: nowMs() + offsetMs,
        maxHeadAgeMs,
      });
      setCheck({ docHash, expectedIssuer, ...out });
    } catch {
      setCheck({ docHash, expectedIssuer, outcome: 'unavailable', stale: false });
    } finally {
      setBusy('');
    }
  }

  async function onSubmit(event) {
    event.preventDefault();
    setFormError('');
    let docHash;
    if (input.file) {
      setBusy('hashing');
      const hashed = await hashFile(input.file);
      if (!hashed.ok) {
        setBusy('');
        setFormError(t(`error.${hashed.code}`));
        return;
      }
      docHash = hashed.docHash;
    } else {
      docHash = normaliseFingerprint(input.text);
      if (!docHash) return setFormError(t('error.no_input'));
      if (!isFingerprint(docHash)) return setFormError(t('error.bad_fingerprint'));
    }
    await run(docHash);
  }

  async function startDemo() {
    setDemoError('');
    try {
      const d = await demoClientFactory();
      setCheck(null);
      setDemo(d);
    } catch {
      setDemoError(t('result.unsupported_browser.body'));
    }
  }

  function leaveDemo() {
    setDemo(null);
    setCheck(null);
    setExpectedIssuer('');
  }

  const unavailable = !configState.loading && !config;
  const samples = demo && typeof demo.samples === 'function' ? demo.samples() : null;

  return (
    <div className="section" lang={language}>
      <div className="container" style={{ maxWidth: 760, overflowWrap: 'anywhere' }}>
        <h1>{t('title')}</h1>
        <LanguagePicker id="dv-language" language={language} onChange={setLanguage} t={t} />
        <p>{t('intro')}</p>
        <p>{t('optional')}</p>
        <Notice tone="info">
          <h2 style={{ fontSize: '1.05rem', marginTop: 0 }}>{t('privacy.title')}</h2>
          <p style={{ marginBottom: 0 }}>{t('privacy.body')}</p>
        </Notice>

        {demo ? (
          <Notice tone="warn">
            <p>{t('mode.demo')}</p>
            <button type="button" className="btn" onClick={leaveDemo} style={touch}>{t('leaveDemo')}</button>
          </Notice>
        ) : null}

        {configState.loading ? <p role="status">{t('loading')}</p> : null}

        {unavailable ? (
          <>
            <Notice tone="warn" live>
              <p>{t('state.unavailable')}</p>
              <button type="button" className="btn" onClick={startDemo} style={touch}>{t('useDemo')}</button>
              {demoError ? <p role="alert">{demoError}</p> : null}
            </Notice>
            <FallbackPanel t={t} issuer={null} />
          </>
        ) : null}

        {config ? (
          <form onSubmit={onSubmit} noValidate aria-busy={busy ? 'true' : 'false'}>
            <fieldset style={{ border: '1px solid rgba(127,127,127,0.35)', borderRadius: '0.5rem', padding: '0.75rem 1rem' }}>
              <legend style={{ fontWeight: 700 }}>{t('form.legend')}</legend>
              <FingerprintInput
                idPrefix="dv-doc"
                value={input}
                onChange={(v) => {
                  setInput(v);
                  setFormError('');
                }}
                fileLabel={t('form.file')}
                textLabel={t('form.fingerprint')}
                hint={t('form.fileHint')}
                invalid={Boolean(formError)}
                errorId="dv-form-error"
              />
              <label htmlFor="dv-issuer" style={labelStyle}>{t('form.issuer')}</label>
              <select id="dv-issuer" value={expectedIssuer} onChange={(e) => setExpectedIssuer(e.target.value)} style={fieldStyle}>
                <option value="">{t('form.anyIssuer')}</option>
                {issuers.map((i) => (
                  <option key={i.id} value={i.id}>{i.name}</option>
                ))}
              </select>
            </fieldset>
            {formError ? <p id="dv-form-error" role="alert">{formError}</p> : null}
            <p>
              <button type="submit" className="btn btn-primary" disabled={Boolean(busy)} style={touch}>{t('form.check')}</button>
            </p>
            <p role="status" aria-live="polite">{busy ? t(busy === 'hashing' ? 'form.hashing' : 'form.checking') : ''}</p>
          </form>
        ) : null}

        {samples ? (
          <section aria-labelledby="dv-samples-title">
            <h2 id="dv-samples-title" style={{ fontSize: '1.05rem' }}>{t('samples.title')}</h2>
            <p>{t('samples.hint')}</p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
              {SAMPLE_BUTTONS.map(([key, sample, offset]) => (
                <button key={key} type="button" className="btn" disabled={Boolean(busy)} onClick={() => run(samples[sample], offset)} style={touch}>
                  {t(`samples.${key}`)}
                </button>
              ))}
            </div>
          </section>
        ) : null}

        {check ? <ResultPanel check={check} t={t} issuers={issuers} maxHeadAgeMs={maxHeadAgeMs} headingRef={headingRef} /> : null}

        <p style={{ marginTop: '1.5rem' }}>
          <Link to="/document-verification/issuers" style={{ ...touch, display: 'inline-flex', alignItems: 'center' }}>{t('issuerLink')}</Link>
        </p>
      </div>
    </div>
  );
}
