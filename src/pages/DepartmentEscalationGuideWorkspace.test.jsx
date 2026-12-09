import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import DepartmentEscalationGuideWorkspace from './DepartmentEscalationGuideWorkspace.jsx';
import { createGuideStore } from '../services/departmentEscalationGuideService.js';

const mem = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, v) }; };

describe('DepartmentEscalationGuideWorkspace', () => {
  const html = renderToStaticMarkup(<DepartmentEscalationGuideWorkspace store={createGuideStore(mem())} />);

  it('renders one h1, a labelled department picker and the sample-data warning', () => {
    expect((html.match(/<h1/g) || []).length).toBe(1);
    expect(html).toContain('for="eg-dept"');
    expect(html).toContain('id="eg-dept"');
    expect(html).toContain('The built-in records are sample data.');
  });

  it('shows steps with a have-ready fieldset, office hours and the verification badge', () => {
    expect(html).toContain('Sample Water Supply Department');
    expect(html).toContain('<legend');
    expect(html).toContain('Have ready (0 of 3)');
    expect(html).toContain('Monday to Friday, 10:00 to 17:00 IST');
    expect(html).toContain('Sample data - not a real contact');
  });

  it('does not make sample contacts clickable and hides the staff panel from citizens', () => {
    expect(html).not.toContain('href="tel:');
    expect(html).not.toContain('href="mailto:');
    expect(html).not.toContain('Review and publishing');
    expect(html).toContain('No changes recorded yet.');
  });
});
