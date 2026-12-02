import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import PublicNoticeArchiveWorkspace from './PublicNoticeArchiveWorkspace';

describe('PublicNoticeArchiveWorkspace', () => {
  it('renders accessible headings, effective-date IST filter, and archived toggle', () => {
    const html = renderToStaticMarkup(<PublicNoticeArchiveWorkspace />);
    expect(html).toContain('Civic Public Notice Archive &amp; Effective-Date Search');
    expect(html).toContain('Active On Date (IST)');
    expect(html).toContain('Include archived / superseded');
  });
});
