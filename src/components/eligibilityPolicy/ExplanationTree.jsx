/**
 * Nested explanation of an eligibility check (#2754): "all of these" and "one of these"
 * groups, each condition with its status in words (never colour alone), the condition
 * text in the page language and its official source. A condition in a met "one of
 * these" group that was not needed is marked so, so it does not read as a failure.
 */

const STATUS_MARK = Object.freeze({ met: '✓', not_met: '✗', missing: '?', needs_evidence: '?', needs_confirmation: '?', invalid: '!' });

export function SourceLink({ citation, t }) {
  if (!citation || !citation.sourceUrl) return <p className="epw-help">{t('tree.noSource')}</p>;
  return (
    <details className="epw-source">
      <summary>
        {t('tree.source')}: {citation.locator}
      </summary>
      {citation.quote ? <blockquote className="epw-quote">“{citation.quote}”</blockquote> : null}
      <a href={citation.sourceUrl} target="_blank" rel="noopener noreferrer">
        {citation.sourceUrl} <span className="epw-visually-hidden">{t('tree.sourceNew')}</span>
      </a>
    </details>
  );
}

function Node({ node, criteriaText, citations, t }) {
  if (node.type === 'criterion') {
    const statusKey = node.notNeeded && node.status !== 'met' ? 'notNeeded' : node.status;
    return (
      <li className={`epw-criterion epw-criterion--${statusKey}`}>
        <span className="epw-status">
          <span aria-hidden="true">{node.notNeeded && node.status !== 'met' ? '–' : STATUS_MARK[node.status] || '?'} </span>
          {t(`status.${statusKey}`)}
        </span>
        <span className="epw-criterion-text">{criteriaText[node.id] || node.id}</span>
        <SourceLink citation={citations[node.id]} t={t} />
      </li>
    );
  }
  const label = node.type === 'all' ? t('tree.all') : node.type === 'any' ? t('tree.any') : t('tree.not');
  return (
    <li className={`epw-group${node.notNeeded ? ' epw-group--not-needed' : ''}`}>
      <span className="epw-group-label">{label}</span>
      {node.notNeeded ? <span className="epw-help"> ({t('status.notNeeded')})</span> : null}
      <ul>
        {node.children.map((child, i) => (
          <Node key={child.id || `${child.type}-${i}`} node={child} criteriaText={criteriaText} citations={citations} t={t} />
        ))}
      </ul>
    </li>
  );
}

export default function ExplanationTree({ tree, criteriaText = {}, citations = {}, t, headingId }) {
  if (!tree) return null;
  return (
    <div className="epw-tree">
      <h4 id={headingId}>{t('tree.title')}</h4>
      <ul aria-labelledby={headingId}>
        <Node node={tree} criteriaText={criteriaText} citations={citations} t={t} />
      </ul>
    </div>
  );
}
