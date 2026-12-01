import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import FeeReceiptDirectoryWorkspace from './FeeReceiptDirectoryWorkspace.jsx';

describe('FeeReceiptDirectoryWorkspace', () => {
  it('renders official fee cards, unofficial payment warning, and discrepancy report form', () => {
    const html = renderToStaticMarkup(<FeeReceiptDirectoryWorkspace />);

    expect(html).toContain('Public Service Fee &amp; Receipt Verification Directory');
    expect(html).toContain('Unofficial Payment Warning:');
    expect(html).toContain('Report a Fee or Receipt Discrepancy (User-Entered)');
    expect(html).toContain('Statutory Fee:');
  });
});
