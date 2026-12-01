import { describe, it, expect, beforeEach } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import StructuredFeedbackWorkspace from './StructuredFeedbackWorkspace.jsx';
import { clearStructuredFeedbackForTesting } from '../services/structuredFeedbackCategoriesService.js';

describe('StructuredFeedbackWorkspace', () => {
  beforeEach(() => {
    clearStructuredFeedbackForTesting();
  });

  it('renders structured feedback categories, official source context, and empty list state', () => {
    const html = renderToStaticMarkup(
      <StructuredFeedbackWorkspace
        initialServices={[
          {
            id: 'svc-1',
            name: 'Birth Certificate',
            officialUrl: 'https://services.gov.in',
            lastVerified: '2026-10-01',
          },
        ]}
      />
    );

    expect(html).toContain('Structured Civic-Service Feedback Categories');
    expect(html).toContain('Broken or Outdated Official Link');
    expect(html).toContain('Last verified 2026-10-01');
    expect(html).toContain('No structured feedback entries recorded for this category yet.');
  });
});
