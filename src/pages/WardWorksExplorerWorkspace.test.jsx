import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import WardWorksExplorerWorkspace from './WardWorksExplorerWorkspace.jsx';

describe('WardWorksExplorerWorkspace', () => {
  it('renders ward works ledger, SHA-256 document hash, comparable spend, and verification form', () => {
    const html = renderToStaticMarkup(<WardWorksExplorerWorkspace />);

    expect(html).toContain('Ward Public Works Budget-to-Outcome Explorer');
    expect(html).toContain('WW-BLR-W150-001');
    expect(html).toContain('Document Hash (SHA-256):');
    expect(html).toContain('Comparable Spend:');
    expect(html).toContain('Spend Comparison Omitted:');
    expect(html).toContain('Submit Community Verification (User-Entered)');
  });
});
