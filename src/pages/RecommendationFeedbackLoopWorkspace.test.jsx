import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect } from 'vitest';
import RecommendationFeedbackLoopWorkspace from './RecommendationFeedbackLoopWorkspace.jsx';

describe('RecommendationFeedbackLoopWorkspace', () => {
  it('renders accessible feedback form, aggregated signals section, and retry button', () => {
    const html = renderToStaticMarkup(<RecommendationFeedbackLoopWorkspace actorId="citizen-ssr" />);
    expect(html).toContain('Civic-Service Recommendation Feedback Loop');
    expect(html).toContain('Share Recommendation Feedback (Citizen-Entered Fact)');
    expect(html).toContain('Aggregated Signals &amp; Review Proposals');
    expect(html).toContain('Retry / Refresh Summary');
  });
});
