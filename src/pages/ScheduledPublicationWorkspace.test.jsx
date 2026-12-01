import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import ScheduledPublicationWorkspace from './ScheduledPublicationWorkspace.jsx';

describe('ScheduledPublicationWorkspace', () => {
  it('renders schedule form, controls, and empty queue state', () => {
    const html = renderToStaticMarkup(
      <ScheduledPublicationWorkspace
        initialServices={[
          {
            id: 'svc-1',
            name: 'PAN Card Correction',
            jurisdiction: 'National',
            officialUrl: 'https://www.onlineservices.nsdl.com',
          },
        ]}
      />
    );

    expect(html).toContain('Scheduled Publication for Verified Service Updates');
    expect(html).toContain('PAN Card Correction');
    expect(html).toContain('Schedule Verified Update');
    expect(html).toContain('Publish Due Updates');
  });

  it('renders empty catalog state when no services exist', () => {
    const html = renderToStaticMarkup(<ScheduledPublicationWorkspace initialServices={[]} />);
    expect(html).toContain('No catalog services available to schedule.');
  });
});
