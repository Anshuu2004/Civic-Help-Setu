import { useCallback, useEffect, useState } from 'react';
import { publicNoticeArchiveService } from '../services/publicNoticeArchiveService';

export default function PublicNoticeArchiveWorkspace() {
  const [asOfDate, setAsOfDate] = useState('');
  const [query, setQuery] = useState('');
  const [jurisdictionCode, setJurisdictionCode] = useState('all');
  const [includeArchived, setIncludeArchived] = useState(true);

  const [notices, setNotices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [isOffline, setIsOffline] = useState(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );

  const loadLocal = useCallback((filters) => {
    try {
      return publicNoticeArchiveService.searchNotices(filters);
    } catch {
      return [];
    }
  }, []);

  const fetchNotices = useCallback(async () => {
    setLoading(true);
    setError('');
    const filters = { asOfDate, query, jurisdictionCode, includeArchived };

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setIsOffline(true);
      setNotices(loadLocal(filters));
      setLoading(false);
      return;
    }

    try {
      const params = new URLSearchParams({
        asOfDate: filters.asOfDate,
        query: filters.query,
        jurisdictionCode: filters.jurisdictionCode,
        includeArchived: String(filters.includeArchived)
      });
      const res = await fetch(`/api/public-notice-archive?${params.toString()}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setNotices(Array.isArray(data.notices) ? data.notices : []);
      setIsOffline(false);
    } catch {
      setNotices(loadLocal(filters));
      setError('Live notice archive API unavailable; searching cached official notice snapshots.');
    } finally {
      setLoading(false);
    }
  }, [asOfDate, query, jurisdictionCode, includeArchived, loadLocal]);

  useEffect(() => {
    let active = true;
    const filters = { asOfDate, query, jurisdictionCode, includeArchived };

    async function loadInitial() {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        if (active) {
          setIsOffline(true);
          setNotices(loadLocal(filters));
          setLoading(false);
        }
        return;
      }

      try {
        const params = new URLSearchParams({
          asOfDate: filters.asOfDate,
          query: filters.query,
          jurisdictionCode: filters.jurisdictionCode,
          includeArchived: String(filters.includeArchived)
        });
        const res = await fetch(`/api/public-notice-archive?${params.toString()}`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (active) {
          setNotices(Array.isArray(data.notices) ? data.notices : []);
          setIsOffline(false);
          setError('');
        }
      } catch {
        if (active) {
          setNotices(loadLocal(filters));
          setError('Live notice archive API unavailable; searching cached official notice snapshots.');
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    loadInitial();
    return () => {
      active = false;
    };
  }, [asOfDate, query, jurisdictionCode, includeArchived, loadLocal]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onOnline = () => {
      setIsOffline(false);
      fetchNotices();
    };
    const onOffline = () => setIsOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [fetchNotices]);

  return (
    <main className="mx-auto max-w-6xl px-4 py-8" aria-label="Civic Public Notice Archive with Effective-Date Search">
      <header className="mb-6 border-b border-slate-200 pb-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-indigo-700">
          Versioned Historical &amp; Current Rules
        </p>
        <h1 className="mt-1 text-2xl font-bold text-slate-900">
          Civic Public Notice Archive &amp; Effective-Date Search
        </h1>
        <p className="mt-2 text-sm text-slate-600">
          Look up official notices and circulars active on a specific date (IST), inspect supersession chains and
          source PDFs, and distinguish archived historical guidance from current active rules.
        </p>
      </header>

      {isOffline && (
        <div role="status" className="mb-4 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Offline mode active: searching cached official notice archive.
        </div>
      )}

      {error && (
        <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <span>{error}</span>
          <button type="button" onClick={fetchNotices} className="rounded border border-amber-400 bg-white px-3 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100">
            Retry live sync
          </button>
        </div>
      )}

      <section aria-label="Effective-date and keyword search" className="mb-6 grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <label htmlFor="archive-as-of" className="block text-xs font-semibold text-slate-700">Active On Date (IST)</label>
          <input id="archive-as-of" type="date" value={asOfDate} onChange={(e) => setAsOfDate(e.target.value)} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
        </div>
        <div>
          <label htmlFor="archive-query" className="block text-xs font-semibold text-slate-700">Keyword / Authority</label>
          <input id="archive-query" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="e.g. rebate, tariff, MCD..." className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
        </div>
        <div>
          <label htmlFor="archive-jurisdiction" className="block text-xs font-semibold text-slate-700">Jurisdiction</label>
          <select id="archive-jurisdiction" value={jurisdictionCode} onChange={(e) => setJurisdictionCode(e.target.value)} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm">
            <option value="all">All Jurisdictions</option>
            <option value="IN-DL">Delhi (IN-DL)</option>
            <option value="IN-KA">Karnataka (IN-KA)</option>
          </select>
        </div>
        <div className="flex items-end pb-2">
          <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" checked={includeArchived} onChange={(e) => setIncludeArchived(e.target.checked)} className="h-4 w-4 rounded border-slate-300" />
            Include archived / superseded
          </label>
        </div>
      </section>

      <section aria-label="Notice archive results" aria-live="polite">
        {loading ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
            Searching versioned notice archive...
          </div>
        ) : notices.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
            No notices were active for your selected date and filters.
          </div>
        ) : (
          <div className="space-y-4">
            {notices.map((n) => (
              <article key={n.noticeId} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold text-slate-900">
                      {n.title} <span className="text-xs font-normal text-slate-500">(v{n.version})</span>
                    </h2>
                    <p className="text-xs text-slate-600">{n.issuingAuthority} &bull; {n.jurisdictionCode}</p>
                  </div>
                  <span
                    className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                      n.isCurrentGuidance
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                        : 'border-amber-300 bg-amber-50 text-amber-900'
                    }`}
                  >
                    {n.guidanceBadge}
                  </span>
                </div>

                <p className="mt-2 text-xs text-slate-700">{n.summary}</p>

                {n.hasOverlapUncertainty && (
                  <p className="mt-2 rounded border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs text-amber-900">
                    Overlap Notice: Effective dates overlap with {n.overlappingNoticeIds.join(', ')} without a supersession link (human review recommended).
                  </p>
                )}

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                  <span>
                    Effective: {n.effectiveFrom} to {n.effectiveTo || 'Present'}
                    {n.supersededBy ? ` • Superseded by ${n.supersededBy}` : ''}
                    {n.supersedes ? ` • Supersedes ${n.supersedes}` : ''}
                  </span>
                  {n.sourceFileUrl && (
                    <a href={n.sourceFileUrl} target="_blank" rel="noopener noreferrer" className="font-semibold text-indigo-700 underline">
                      View Official Source File
                    </a>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
