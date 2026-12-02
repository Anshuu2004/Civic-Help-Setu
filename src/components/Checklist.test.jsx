import { describe, it, expect, vi, afterEach } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import Checklist from './Checklist';
import ServiceDetails from '../pages/ServiceDetails';
import { MOCK_SERVICES } from '../data/services';
import { LanguageProvider } from '../context/LanguageContext';
import { CHECKLIST_STORAGE_KEY } from '../services/checklistStorage';

vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ user: null }), useOptionalAuth: () => null }));
vi.mock('../context/ToastContext', () => ({ useToast: () => ({ toast: { success: vi.fn(), error: vi.fn() } }) }));

describe('Checklist markup', () => {
  const html = renderToStaticMarkup(
    <Checklist items={['Aadhaar Card', 'Affidavit']} checklistId="SRV-TEST" label="Docs" />
  );

  it('renders a labelled list of real checkboxes', () => {
    expect(html).toContain('<ul class="cl-list" aria-label="Docs"');
    expect(html.match(/type="checkbox"/g)).toHaveLength(2);
    expect(html).toContain('<label class="cl-label">');
  });

  it('states completion in text, not only colour', () => {
    expect(html).toContain('0 of 2 completed');
    expect(html).toContain('To do');
  });

  it('has a polite live region for save status', () => {
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-live="polite"');
  });

  it('shows no error or conflict message initially', () => {
    expect(html).not.toContain('role="alert"');
  });

  it('renders just the summary for an empty list', () => {
    expect(renderToStaticMarkup(<Checklist />)).toContain('0 of 0 completed');
  });
});

describe('Checklist reset', () => {
  afterEach(() => vi.unstubAllGlobals());

  const render = () =>
    renderToStaticMarkup(<Checklist items={['Affidavit']} checklistId="SRV-RESET" />);

  it('is not offered when nothing is ticked', () => {
    expect(render()).not.toContain('Reset progress');
  });

  it('is offered when saved progress exists', () => {
    const saved = JSON.stringify({ 'SRV-RESET': { checked: ['Affidavit'], rev: 1 } });
    vi.stubGlobal('localStorage', {
      getItem: (key) => (key === CHECKLIST_STORAGE_KEY ? saved : null),
      setItem: () => {},
    });
    expect(render()).toContain('Reset progress');
  });
});

describe('Checklist requirement states and empty state', () => {
  const requirements = {
    'Aadhaar Card': { type: 'required', condition: null, source: null },
    'Affidavit': { type: 'conditional', condition: 'you are a tenant', source: null },
    'Passport photo': { type: 'optional', condition: null, source: null },
    'Old receipt': { type: 'unverified', condition: null, source: null },
  };
  const html = renderToStaticMarkup(
    <Checklist
      items={['Aadhaar Card', 'Affidavit', 'Passport photo', 'Old receipt']}
      requirements={requirements}
      checklistId="SRV-REQ"
      label="Docs"
    />
  );

  it('tags each item with its requirement type so it can be styled by more than colour', () => {
    expect(html).toContain('cl-item cl-item--required');
    expect(html).toContain('cl-item cl-item--conditional');
    expect(html).toContain('cl-item cl-item--optional');
    expect(html).not.toContain('cl-item--undefined');
  });

  it('writes each type out in text', () => {
    expect(html).toContain('Official requirement');
    expect(html).toContain('Conditional requirement');
    expect(html).toContain('Optional suggestion');
    expect(html).toContain('Not verified');
  });

  it('shows an explicit message instead of a blank list when no documents exist', () => {
    const empty = renderToStaticMarkup(<Checklist items={[]} checklistId="SRV-EMPTY" />);
    expect(empty).toContain('No documents are listed for this service yet');
    expect(empty).not.toContain('<ul');
  });
});

describe('Checklist storage explanation, resume, and failure banners (#1938)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('explains where progress is stored, no account requirement, and separation from submission', () => {
    const html = renderToStaticMarkup(
      <Checklist items={['Aadhaar Card', 'Affidavit']} checklistId="service_birth-certificate" />
    );
    expect(html).toContain('localStorage');
    expect(html).toContain('no account required');
    expect(html).toContain('Separate from official application submission');
    expect(html).toContain('Identity documents and sensitive form values are never stored here');
    expect(html).toContain('Save progress');
    expect(html).toContain('2 remaining');
  });

  it('shows resumed progress banner and remaining count when saved progress exists', () => {
    const saved = JSON.stringify({
      'service_birth-certificate': {
        checked: ['Aadhaar Card'],
        rev: 1,
        updatedAt: '2026-12-01T10:00:00.000Z',
      },
    });
    vi.stubGlobal('localStorage', {
      getItem: (key) => (key === CHECKLIST_STORAGE_KEY ? saved : null),
      setItem: () => {},
    });
    const html = renderToStaticMarkup(
      <Checklist items={['Aadhaar Card', 'Affidavit']} checklistId="service_birth-certificate" />
    );
    expect(html).toContain('Saved progress resumed:');
    expect(html).toContain('1 of 2 done, 1 remaining');
    expect(html).toContain('Continue next remaining');
    expect(html).toContain('Resume saved');
  });

  it('handles malformed browser storage gracefully with a clear recovery action', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => '{bad json',
      setItem: () => {},
      removeItem: () => {},
    });
    const html = renderToStaticMarkup(
      <Checklist items={['Aadhaar Card']} checklistId="service_birth-certificate" />
    );
    expect(html).toContain('role="alert"');
    expect(html).toContain('malformed');
    expect(html).toContain('Clear unreadable data');
  });

  it('handles unavailable browser storage gracefully without crashing', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('SecurityError');
      },
    });
    const html = renderToStaticMarkup(
      <Checklist items={['Aadhaar Card']} checklistId="service_birth-certificate" />
    );
    expect(html).toContain('role="alert"');
    expect(html).toContain('Browser storage is unavailable');
    expect(html).toContain('Aadhaar Card');
  });

  it('renders an immediately usable, locally saved application checklist on ServiceDetails without requiring an account', () => {
    const birthService = MOCK_SERVICES.find((s) => s.id === 'birth-certificate');
    const saved = JSON.stringify({
      'service_birth-certificate': {
        checked: [birthService.documents[0]],
        rev: 1,
        updatedAt: '2026-12-01T10:00:00.000Z',
      },
    });
    vi.stubGlobal('localStorage', {
      getItem: (key) => (key === CHECKLIST_STORAGE_KEY ? saved : null),
      setItem: () => {},
    });

    const html = renderToStaticMarkup(
      <LanguageProvider>
        <MemoryRouter initialEntries={['/services/birth-certificate']}>
          <Routes>
            <Route path="/services/:id" element={<ServiceDetails />} />
          </Routes>
        </MemoryRouter>
      </LanguageProvider>
    );

    expect(html).toContain('id="service-checklist"');
    expect(html).toContain('Application Document Checklist');
    expect(html).toContain('Saved progress resumed:');
    expect(html).toContain('Save progress');
    expect(html).toContain('Separate from official application submission');
  });
});
