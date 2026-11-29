import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect } from 'vitest';
import EligibilityCompareWorkspacePage from './EligibilityCompareWorkspacePage.jsx';

describe('EligibilityCompareWorkspacePage', () => {
  it('renders the picker, the empty state and the decision warning', () => {
    const html = renderToStaticMarkup(<EligibilityCompareWorkspacePage />);
    for (const text of ['Services (0 of 3)', 'Choose at least two services', 'not an eligibility decision']) {
      expect(html).toContain(text);
    }
  });
});
