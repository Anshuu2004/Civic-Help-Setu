/**
 * Citizen complaint form (#2752): structured fields plus a free-text description.
 *
 * The description is redacted in the browser with the same function the server uses
 * (complaintTriagePrivacy.js), so the person sees exactly what will be stored before
 * sending. The server redacts again and refuses text that still holds identifiers.
 */
import { useMemo, useState } from 'react';
import { Send } from 'lucide-react';
import { redactComplaintText } from '../../services/complaintTriagePrivacy.js';
import { COMPLAINT_UI_LANGUAGES, EMERGENCY_INFO_URL } from '../../data/complaintTriageStrings.js';
import { errorText, fieldErrors, labelFor, newRequestId } from './complaintTriageUi.js';
import { ErrorSummary, FieldMessage, Notice } from './ComplaintTriageParts.jsx';

const ID = 'ct-form';

function emptyForm(language, areas) {
  return {
    jurisdiction: areas.length === 1 ? areas[0].id : '',
    wardId: '',
    citizenCategory: 'not_sure',
    landmarkType: 'none',
    startedWhen: '',
    danger: false,
    description: '',
    notifyLanguage: language,
    consent: false,
  };
}

export default function ComplaintForm({ config, client, language, t, onSubmitted }) {
  const [form, setForm] = useState(() => emptyForm(language, config.areas));
  const [requestId, setRequestId] = useState(newRequestId);
  const [errors, setErrors] = useState({});
  const [message, setMessage] = useState(null);
  const [busy, setBusy] = useState(false);
  const { descriptionMin, descriptionMax, retention } = config.policy;
  const area = config.areas.find((a) => a.id === form.jurisdiction) || null;
  const preview = useMemo(() => redactComplaintText(form.description.trim()), [form.description]);
  const removed = Object.entries(preview.counts).filter(([, n]) => n > 0).map(([kind, n]) => `${labelFor(t, 'redaction', kind)} (${n})`);

  const set = (field, value) => {
    setForm((prev) => ({ ...prev, [field]: value, ...(field === 'jurisdiction' ? { wardId: '' } : {}) }));
    setErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const validate = () => {
    const out = {};
    if (!form.jurisdiction) out.jurisdiction = t('field.invalid_area');
    if (!form.startedWhen) out.startedWhen = t('field.required');
    const length = form.description.trim().length;
    if (length < descriptionMin) out.description = t('field.too_short');
    else if (length > descriptionMax) out.description = t('field.too_long');
    if (!form.consent) out.consent = t('field.consent_required');
    return out;
  };

  const submit = async (event) => {
    event.preventDefault();
    if (busy) return;
    const found = validate();
    setErrors(found);
    setMessage(null);
    if (Object.keys(found).length) return;
    setBusy(true);
    try {
      const result = await client.submit({
        jurisdiction: form.jurisdiction,
        wardId: form.wardId || null,
        citizenCategory: form.citizenCategory,
        landmarkType: form.landmarkType,
        startedWhen: form.startedWhen,
        danger: form.danger,
        description: form.description.trim(),
        notifyLanguage: form.notifyLanguage,
        clientRequestId: requestId,
        consent: true,
      });
      setMessage({ tone: 'ok', text: t('form.sent', { code: result.complaint.trackingCode }) });
      setForm(emptyForm(language, config.areas));
      setRequestId(newRequestId());
      if (onSubmitted) onSubmitted(result.complaint);
    } catch (err) {
      setErrors(fieldErrors(t, err));
      setMessage({ tone: 'error', text: errorText(t, err) });
    } finally {
      setBusy(false);
    }
  };

  const labels = {
    jurisdiction: t('form.area'),
    wardId: t('form.ward'),
    citizenCategory: t('form.category'),
    startedWhen: t('form.started'),
    description: t('form.description'),
    consent: t('label.consent'),
    landmarkType: t('form.landmark'),
    notifyLanguage: t('form.notifyLanguage'),
    danger: t('form.danger'),
  };
  const invalid = (field) => (errors[field] ? { 'aria-invalid': true } : {});
  const describedBy = (...ids) => ids.filter(Boolean).join(' ') || undefined;

  return (
    <section className="ct-panel" aria-labelledby="ct-form-heading">
      <h2 id="ct-form-heading" className="ct-h2">{t('section.form')}</h2>
      <Notice tone="warn">
        <p className="ct-tight">{t('form.emergency')}</p>
        <p className="ct-tight">
          <a href={EMERGENCY_INFO_URL} target="_blank" rel="noopener noreferrer">{t('form.emergencyLink')}</a>
        </p>
      </Notice>
      {config.areas.every((a) => a.synthetic) ? <p className="ct-muted">{t('syntheticAreas')}</p> : null}

      <ErrorSummary title={t('form.errorSummary')} errors={errors} labels={labels} idPrefix={ID} />

      <form onSubmit={submit} noValidate className="ct-form">
        <div className="ct-grid-2">
          <div className="ct-field">
            <label htmlFor={`${ID}-jurisdiction`}>{t('form.area')}</label>
            <select
              id={`${ID}-jurisdiction`}
              value={form.jurisdiction}
              onChange={(e) => set('jurisdiction', e.target.value)}
              required
              aria-describedby={describedBy(errors.jurisdiction && `${ID}-jurisdiction-error`)}
              {...invalid('jurisdiction')}
            >
              <option value="">{t('review.choose')}</option>
              {config.areas.map((a) => <option key={a.id} value={a.id}>{labelFor(t, 'area', a.id)}</option>)}
            </select>
            <FieldMessage id={`${ID}-jurisdiction-error`} message={errors.jurisdiction} />
          </div>
          <div className="ct-field">
            <label htmlFor={`${ID}-wardId`}>{t('form.ward')}</label>
            <select
              id={`${ID}-wardId`}
              value={form.wardId}
              onChange={(e) => set('wardId', e.target.value)}
              disabled={!area}
              aria-describedby={describedBy(errors.wardId && `${ID}-wardId-error`)}
              {...invalid('wardId')}
            >
              <option value="">{t('form.wardUnknown')}</option>
              {(area ? area.wards : []).map((w) => <option key={w} value={w}>{w}</option>)}
            </select>
            <FieldMessage id={`${ID}-wardId-error`} message={errors.wardId} />
          </div>
        </div>

        <fieldset className="ct-fieldset" id={`${ID}-citizenCategory`}>
          <legend>{t('form.category')}</legend>
          <div className="ct-choices">
            {config.citizenCategories.map((c) => (
              <label key={c} className="ct-choice">
                <input type="radio" name={`${ID}-category`} value={c} checked={form.citizenCategory === c} onChange={() => set('citizenCategory', c)} />
                <span>{labelFor(t, 'category', c)}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <div className="ct-grid-2">
          <div className="ct-field">
            <label htmlFor={`${ID}-landmarkType`}>{t('form.landmark')}</label>
            <select id={`${ID}-landmarkType`} value={form.landmarkType} onChange={(e) => set('landmarkType', e.target.value)}>
              {config.landmarkTypes.map((l) => <option key={l} value={l}>{labelFor(t, 'landmark', l)}</option>)}
            </select>
          </div>
          <div className="ct-field">
            <label htmlFor={`${ID}-notifyLanguage`}>{t('form.notifyLanguage')}</label>
            <select id={`${ID}-notifyLanguage`} value={form.notifyLanguage} onChange={(e) => set('notifyLanguage', e.target.value)}>
              {config.notifyLanguages.map((code) => <option key={code} value={code} lang={code}>{(COMPLAINT_UI_LANGUAGES.find((l) => l.code === code) || { label: code }).label}</option>)}
            </select>
          </div>
        </div>

        <fieldset className="ct-fieldset" id={`${ID}-startedWhen`} aria-describedby={errors.startedWhen ? `${ID}-startedWhen-error` : undefined}>
          <legend>{t('form.started')}</legend>
          <div className="ct-choices">
            {config.startedWhen.map((s) => (
              <label key={s} className="ct-choice">
                <input type="radio" name={`${ID}-started`} value={s} checked={form.startedWhen === s} onChange={() => set('startedWhen', s)} required />
                <span>{labelFor(t, 'started', s)}</span>
              </label>
            ))}
          </div>
          <FieldMessage id={`${ID}-startedWhen-error`} message={errors.startedWhen} />
        </fieldset>

        <fieldset className="ct-fieldset" id={`${ID}-danger`}>
          <legend>{t('form.danger')}</legend>
          <div className="ct-choices">
            <label className="ct-choice">
              <input type="radio" name={`${ID}-danger-choice`} value="yes" checked={form.danger} onChange={() => set('danger', true)} />
              <span>{t('yes')}</span>
            </label>
            <label className="ct-choice">
              <input type="radio" name={`${ID}-danger-choice`} value="no" checked={!form.danger} onChange={() => set('danger', false)} />
              <span>{t('no')}</span>
            </label>
          </div>
          {form.danger ? <p className="ct-warn-text">{t('form.emergency')}</p> : null}
        </fieldset>

        <div className="ct-field">
          <label htmlFor={`${ID}-description`}>{t('form.description')}</label>
          <p id={`${ID}-description-help`} className="ct-help">{t('form.descriptionHelp', { min: descriptionMin, max: descriptionMax })}</p>
          <textarea
            id={`${ID}-description`}
            value={form.description}
            onChange={(e) => set('description', e.target.value)}
            rows={6}
            maxLength={descriptionMax}
            dir="auto"
            required
            aria-describedby={describedBy(`${ID}-description-help`, `${ID}-description-count`, errors.description && `${ID}-description-error`)}
            {...invalid('description')}
          />
          <p id={`${ID}-description-count`} className="ct-help">{t('form.counter', { n: form.description.length, max: descriptionMax })}</p>
          <FieldMessage id={`${ID}-description-error`} message={errors.description} />
        </div>

        <div className="ct-preview" aria-labelledby={`${ID}-preview-heading`} role="group">
          <h3 id={`${ID}-preview-heading`} className="ct-h3">{t('form.preview')}</h3>
          <p className="ct-preview__text" dir="auto">{form.description.trim() ? preview.text : t('form.previewEmpty')}</p>
          <p className="ct-help" aria-live="polite">{removed.length ? t('form.removed', { list: removed.join(', ') }) : form.description.trim() ? t('form.nothingRemoved') : ''}</p>
        </div>

        <div className="ct-field">
          <label className="ct-choice ct-choice--block" htmlFor={`${ID}-consent`}>
            <input
              id={`${ID}-consent`}
              type="checkbox"
              checked={form.consent}
              onChange={(e) => set('consent', e.target.checked)}
              aria-describedby={describedBy(errors.consent && `${ID}-consent-error`)}
              {...invalid('consent')}
            />
            <span>{t('form.consent', { days: retention.eraseTextDaysAfterFinal })}</span>
          </label>
          <FieldMessage id={`${ID}-consent-error`} message={errors.consent} />
        </div>

        {message ? <Notice tone={message.tone} live>{message.text}</Notice> : null}

        <div>
          <button type="submit" className="btn btn-primary ct-button" disabled={busy} aria-disabled={busy}>
            <Send size={16} aria-hidden="true" /> {busy ? t('form.sending') : t('form.submit')}
          </button>
        </div>
      </form>
    </section>
  );
}
