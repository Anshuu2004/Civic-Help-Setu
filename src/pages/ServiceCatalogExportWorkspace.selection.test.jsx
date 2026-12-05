// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import ServiceCatalogExportWorkspace from './ServiceCatalogExportWorkspace.jsx';
import { MOCK_SERVICES } from '../data/services.js';
import { EXPORT_FRESHNESS_NOTICE } from '../services/serviceCatalogExportService.js';

describe('ServiceCatalogExportWorkspace record selection', () => {
  let container;
  let root;

  beforeEach(async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    localStorage.clear();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => root.render(<ServiceCatalogExportWorkspace actorId="citizen-ui" role="citizen" />));
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  const click = async (el) => act(async () => el.click());
  const byText = (selector, text) => [...container.querySelectorAll(selector)].find((el) => el.textContent.trim() === text);
  const generate = () => byText('button', 'Generate Catalog Export');
  const chooseOnlySelected = () => click(container.querySelector('input[name="export-scope"][value="selected"]'));
  const recordBoxes = () => [...container.querySelectorAll('ul[aria-label="Service records to export"] input[type="checkbox"]')];

  it('exports the whole catalog by default and keeps the record list hidden', () => {
    expect(container.querySelector('input[name="export-scope"][value="all"]').checked).toBe(true);
    expect(recordBoxes()).toHaveLength(0);
    expect(generate().disabled).toBe(false);
  });

  it('lists the records and blocks the export until one is chosen', async () => {
    await chooseOnlySelected();

    expect(recordBoxes()).toHaveLength(MOCK_SERVICES.length);
    expect(container.textContent).toContain(`0 of ${MOCK_SERVICES.length} records selected`);
    expect(container.textContent).toContain('Choose at least one record to export.');
    expect(generate().disabled).toBe(true);
  });

  it('exports only the ticked records and shows the out-of-date notice', async () => {
    await chooseOnlySelected();
    const boxes = recordBoxes();
    await click(boxes[0]);
    await click(boxes[2]);

    expect(container.textContent).toContain(`2 of ${MOCK_SERVICES.length} records selected`);
    expect(generate().disabled).toBe(false);

    await click(generate());

    const preview = container.querySelector('pre[aria-label="Exported Data"]').textContent;
    const exported = JSON.parse(preview).map((rec) => rec.id);
    expect(exported).toEqual([MOCK_SERVICES[0].id, MOCK_SERVICES[2].id]);
    expect(container.textContent).toContain('Exported 2 record(s)');
    expect(container.textContent).toContain(EXPORT_FRESHNESS_NOTICE);
    expect(preview).toContain('officialUrl');
    expect(preview).toContain('lastVerifiedAt');
  });

  it('writes the selected records as CSV with the source columns', async () => {
    await chooseOnlySelected();
    await click(recordBoxes()[1]);
    const format = container.querySelector('select[aria-label="Export Format"]');
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
      setter.call(format, 'csv');
      format.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await click(generate());

    const lines = container.querySelector('pre[aria-label="Exported Data"]').textContent.trim().split('\r\n');
    expect(lines[0]).toContain('"officialUrl"');
    expect(lines[0]).toContain('"lastVerifiedAt"');
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain(MOCK_SERVICES[1].id);
  });

  it('selects everything, clears it again, and drops an old preview when the selection changes', async () => {
    await chooseOnlySelected();
    await click(byText('button', 'Select all'));
    expect(container.textContent).toContain(`${MOCK_SERVICES.length} of ${MOCK_SERVICES.length} records selected`);

    await click(generate());
    expect(container.querySelector('pre[aria-label="Exported Data"]')).not.toBeNull();

    await click(recordBoxes()[0]);
    expect(container.querySelector('pre[aria-label="Exported Data"]')).toBeNull();

    await click(byText('button', 'Clear selection'));
    expect(container.textContent).toContain(`0 of ${MOCK_SERVICES.length} records selected`);
    expect(generate().disabled).toBe(true);
  });

  it('tells the user which hint explains the disabled export button', async () => {
    await chooseOnlySelected();

    const hint = container.querySelector('#export-pick-hint');
    expect(hint.textContent).toBe('Choose at least one record to export.');
    expect(generate().getAttribute('aria-describedby')).toBe('export-pick-hint');

    await click(recordBoxes()[0]);
    expect(generate().hasAttribute('aria-describedby')).toBe(false);
  });

  it('says the preview is cut short when more than five records were exported', async () => {
    await chooseOnlySelected();
    await click(byText('button', 'Select all'));
    await click(generate());

    expect(container.textContent).toContain(`Showing the first 5 of ${MOCK_SERVICES.length} records.`);

    await click(byText('button', 'Clear selection'));
    await click(recordBoxes()[0]);
    await click(generate());
    expect(container.textContent).not.toContain('Showing the first');
  });

  describe('downloading', () => {
    let blobs;
    let anchors;

    beforeEach(() => {
      blobs = [];
      anchors = [];
      URL.createObjectURL = vi.fn((blob) => {
        blobs.push(blob);
        return 'blob:test';
      });
      URL.revokeObjectURL = vi.fn();
      vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function recordClick() {
        anchors.push({ download: this.download, href: this.href });
      });
    });

    afterEach(() => {
      vi.restoreAllMocks();
      delete URL.createObjectURL;
      delete URL.revokeObjectURL;
    });

    const pickTwo = async () => {
      await chooseOnlySelected();
      const boxes = recordBoxes();
      await click(boxes[0]);
      await click(boxes[1]);
    };

    it('saves a JSON file with every selected record, the date and the notice', async () => {
      await pickTwo();
      await click(generate());
      await click(byText('button', 'Download JSON file'));

      expect(anchors).toHaveLength(1);
      expect(anchors[0].download).toMatch(/^service-catalog-selected-\d{4}-\d{2}-\d{2}\.json$/);
      expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:test');
      const saved = JSON.parse(await blobs[0].text());
      expect(saved.records.map((r) => r.id)).toEqual([MOCK_SERVICES[0].id, MOCK_SERVICES[1].id]);
      expect(saved.notice).toBe(EXPORT_FRESHNESS_NOTICE);
      expect(Number.isNaN(Date.parse(saved.exportedAt))).toBe(false);
    });

    it('saves a CSV that opens correctly in a spreadsheet', async () => {
      await pickTwo();
      const format = container.querySelector('select[aria-label="Export Format"]');
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(format, 'csv');
        format.dispatchEvent(new Event('change', { bubbles: true }));
      });
      await click(generate());
      await click(byText('button', 'Download CSV file'));

      expect(anchors[0].download).toMatch(/\.csv$/);
      expect(blobs[0].type).toBe('text/csv;charset=utf-8');
      const bytes = new Uint8Array(await blobs[0].arrayBuffer());
      expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
      const text = new TextDecoder().decode(bytes);
      expect(text.split('\r\n').filter(Boolean)).toHaveLength(3);
    });
  });
});
