import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect } from 'vitest';
import OfficialUrlValidatorWorkspace from './OfficialUrlValidatorWorkspace.jsx';

describe('OfficialUrlValidatorWorkspace', () => {
  it('renders accessible URL validator form, batch summary, and retry button', () => {
    const html = renderToStaticMarkup(<OfficialUrlValidatorWorkspace />);
    expect(html).toContain('Automated Official Service URL Validator');
    expect(html).toContain('Validate Official URL');
    expect(html).toContain('Catalog Batch Validation Summary');
    expect(html).toContain('Retry / Re-Validate Catalog');
  });
});
