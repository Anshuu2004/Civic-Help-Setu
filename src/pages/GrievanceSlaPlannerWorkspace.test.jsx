import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import GrievanceSlaPlannerWorkspace from './GrievanceSlaPlannerWorkspace.jsx';

describe('GrievanceSlaPlannerWorkspace', () => {
  it('renders official SLA rule banner, tracking form, and empty state', () => {
    const html = renderToStaticMarkup(<GrievanceSlaPlannerWorkspace />);

    expect(html).toContain('Civic Grievance SLA Breach &amp; Escalation Planner');
    expect(html).toContain('Official SLA Rule (National (CPGRAMS)):');
    expect(html).toContain('Evaluate SLA Clock &amp; Escalation Plan');
    expect(html).toContain('No grievance SLA plans evaluated yet.');
  });
});
