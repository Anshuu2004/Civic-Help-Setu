import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import RtiCaseManagerWorkspace from './RtiCaseManagerWorkspace.jsx';

describe('RtiCaseManagerWorkspace', () => {
  it('renders official RTI rule profile, uncertainty notice, and empty state', () => {
    const html = renderToStaticMarkup(<RtiCaseManagerWorkspace />);

    expect(html).toContain('RTI Deadline, Transfer &amp; First-Appeal Case Manager');
    expect(html).toContain('Official Rule (Central (RTI Act 2005)):');
    expect(html).toContain('Rule Uncertainty Notice:');
    expect(html).toContain('Calculate RTI Deadlines &amp; Save Case');
  });
});
