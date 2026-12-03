import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import PublicContactCopyCard from './PublicContactCopyCard.jsx';

describe('PublicContactCopyCard (#1971)', () => {
  it('renders selectable phone, email, and URL controls with accessible copy buttons and status region', () => {
    const html = renderToStaticMarkup(
      <PublicContactCopyCard
        service={{
          id: 'svc-1',
          publicHelpline: '1800-425-1234',
          publicEmail: 'support@civic.gov.in',
          officialLink: 'https://civic.gov.in/portal',
          privatePhone: '9876543210'
        }}
      />
    );

    expect(html).toContain('Verified Public Contact Details');
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain('select-all');
    expect(html).toContain('1800-425-1234');
    expect(html).toContain('support@civic.gov.in');
    expect(html).toContain('https://civic.gov.in/portal');
    expect(html).toContain('aria-label="Copy Public Helpline (Phone)"');
    expect(html).toContain('aria-label="Copy Public Support Email (Email)"');
    expect(html).toContain('aria-label="Copy Official Portal URL (URL)"');
    expect(html).not.toContain('9876543210');
  });

  it('renders nothing when no eligible public contacts exist', () => {
    expect(renderToStaticMarkup(<PublicContactCopyCard service={{ id: 'empty' }} />)).toBe('');
  });
});
