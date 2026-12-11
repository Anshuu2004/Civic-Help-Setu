/**
 * Result of an eligibility check (#2754): the advice in words, how each condition was
 * checked, what information and which documents are still missing, notes from the
 * sources and how to disagree. Always says the result is advice, not a decision.
 */
import { localisePolicy } from '../../services/eligibilityPolicyWorkflowService.js';
import ExplanationTree, { SourceLink } from './ExplanationTree.jsx';
import { formatDate } from './policyUiHelpers.js';

export default function ResultPanel({ result, policy, language, t, idPrefix = 'epw-result', headingRef = null }) {
  if (!result || !policy) return null;
  const local = localisePolicy(policy.ruleSet, policy.provenance, language);
  const citations = policy.provenance.criteria || {};
  const docLabel = Object.fromEntries(local.documents.map((d) => [d.id, d]));
  const missing = [...new Set([...result.missingFields, ...result.invalidFields])];
  const positive = result.outcome === 'meets_criteria';
  return (
    <div className={`epw-result epw-result--${result.outcome}`}>
      <h3 id={`${idPrefix}-title`} tabIndex={-1} ref={headingRef}>
        {t('result.title')}: {t(`outcome.${result.outcome}`)}
      </h3>
      <p className="epw-advisory">
        <strong>{t('outcome.advisory')}</strong>
        {!positive && result.outcome !== 'not_in_effect' ? ` ${t('outcome.notDenial')}` : null}
      </p>
      {result.appliesToState === false ? (
        <p className="epw-alert epw-alert--warn" role="note">
          {t('result.notForState')}
        </p>
      ) : null}
      {result.ruleVersion ? (
        <p className="epw-help">{t('result.version', { version: result.ruleVersion, from: formatDate(result.effectiveFrom, language), date: formatDate(result.asOf, language) })}</p>
      ) : null}

      <ExplanationTree tree={result.tree} criteriaText={local.criteria} citations={citations} t={t} headingId={`${idPrefix}-tree`} />

      <div className="epw-columns">
        <section aria-labelledby={`${idPrefix}-missing`}>
          <h4 id={`${idPrefix}-missing`}>{t('missing.title')}</h4>
          {missing.length ? (
            <ul>
              {missing.map((field) => (
                <li key={field}>{local.questions[field]?.label || field}</li>
              ))}
            </ul>
          ) : (
            <p>{t('missing.none')}</p>
          )}
        </section>

        <section aria-labelledby={`${idPrefix}-docs`}>
          <h4 id={`${idPrefix}-docs`}>{t('docs.title')}</h4>
          {result.documents.length ? (
            <ul className="epw-doc-list">
              {result.documents.map((d) => (
                <li key={d.id}>
                  <span className="epw-status">
                    <span aria-hidden="true">{d.have ? '✓ ' : '○ '}</span>
                    {d.have ? t('docs.have') : t('docs.missing')}
                  </span>{' '}
                  {docLabel[d.id]?.label || d.id}
                  <SourceLink citation={docLabel[d.id]?.citation} t={t} />
                </li>
              ))}
            </ul>
          ) : (
            <p>{local.documentsNote || t('form.noDocuments')}</p>
          )}
        </section>
      </div>

      {local.notes.length ? (
        <section aria-labelledby={`${idPrefix}-notes`}>
          <h4 id={`${idPrefix}-notes`}>{t('notes.title')}</h4>
          <ul>
            {local.notes.map((n) => (
              <li key={n.id}>
                {n.text}
                {n.citation ? <SourceLink citation={n.citation} t={t} /> : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section aria-labelledby={`${idPrefix}-appeal`}>
        <h4 id={`${idPrefix}-appeal`}>{t('appeal.title')}</h4>
        <p>{t('appeal.text')}</p>
        {policy.ruleSet.appealPath ? <p lang="en">{policy.ruleSet.appealPath}</p> : null}
      </section>
    </div>
  );
}
