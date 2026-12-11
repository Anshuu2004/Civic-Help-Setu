/**
 * Value-free summary of what the matching service workflow made of a submitted form (#2755):
 * the certificate readiness checker's document list, or the correction case builder's
 * registrar and evidence checklist. The document and evidence texts come from those
 * services in English.
 */
import { safeLink, workflowName } from './formReviewUi.js';

export default function HandoffSummary({ t, handoff }) {
  if (!handoff) return null;
  const workflow = workflowName(t, handoff.workflowId);
  const s = handoff.summary || {};
  const registrar = s.registrar || null;
  const unverified = s.isVerifiedRule === false || (registrar && registrar.isVerifiedRule === false);
  const source = safeLink(s.sourceUrl) || safeLink(registrar && registrar.sourceUrl);
  const documents = Array.isArray(s.documents) ? s.documents : [];
  const evidence = Array.isArray(s.evidenceChecklist) ? s.evidenceChecklist : [];
  return (
    <div className="fr-handoff">
      <p className={handoff.status === 'prepared' ? 'fr-note fr-note-ok' : 'fr-note fr-note-warn'}>
        {handoff.status === 'prepared' ? t('handoff.prepared', { workflow }) : t('handoff.needs_staff', { workflow })}
        {handoff.code ? ` ${t(`handoff.code.${handoff.code}`)}` : ''}
      </p>
      {s.ruleName ? <p>{t('handoff.rule', { rule: s.ruleName })}</p> : null}
      {unverified ? <p className="fr-note fr-note-warn">{t('handoff.unverified')}</p> : null}
      {registrar && registrar.registrarTitle ? <p>{t('handoff.registrar', { registrar: registrar.registrarTitle })}</p> : null}
      {s.classification && s.classification.requiresMagistrateOrder ? <p className="fr-note fr-note-warn">{t('handoff.magistrate')}</p> : null}
      {documents.length ? (
        <>
          <h4 className="fr-subheading">{t('handoff.documents')}</h4>
          <ul className="fr-bullets">{documents.map((d) => <li key={d}>{d}</li>)}</ul>
        </>
      ) : null}
      {evidence.length ? (
        <>
          <h4 className="fr-subheading">{t('handoff.evidence')}</h4>
          <ul className="fr-bullets">{evidence.map((d) => <li key={d}>{d}</li>)}</ul>
        </>
      ) : null}
      {source ? (
        <p>
          <a href={source} target="_blank" rel="noopener noreferrer">{t('handoff.source')}</a>
        </p>
      ) : null}
    </div>
  );
}
