import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import SubmissionReceiptsWorkspace from './SubmissionReceiptsWorkspace.jsx';

describe('SubmissionReceiptsWorkspace', () => {
  it('renders receipt generator form and empty state', () => {
    const html = renderToStaticMarkup(
      <SubmissionReceiptsWorkspace
        initialServices={[
          {
            id: 'svc-1',
            name: 'Caste Certificate',
            jurisdiction: 'State',
            officialUrl: 'https://services.gov.in',
          },
        ]}
      />
    );

    expect(html).toContain('Submission Receipts with Reference &amp; Next Steps');
    expect(html).toContain('Caste Certificate');
    expect(html).toContain('Generate Submission Receipt');
    expect(html).toContain('No submission receipts issued for this application reference yet.');
  });
});
