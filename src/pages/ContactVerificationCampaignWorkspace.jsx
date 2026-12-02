import { useCallback, useEffect, useState } from 'react';
import {
  contactVerificationCampaignManager,
  hasForbiddenCampaignPayloadPII
} from '../services/officeVerificationCampaignService';

const BADGE_STYLE = {
  VERIFIED_FRESH: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  EXPIRING_SOON: 'border-amber-200 bg-amber-50 text-amber-800',
  STALE_EXPIRED: 'border-rose-200 bg-rose-50 text-rose-800',
  CONFLICT_UNCERTAIN: 'border-purple-300 bg-purple-50 text-purple-900',
  UNVERIFIED: 'border-slate-300 bg-slate-100 text-slate-700'
};

export default function ContactVerificationCampaignWorkspace() {
  const [campaigns, setCampaigns] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [isOffline, setIsOffline] = useState(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );

  const [officeId, setOfficeId] = useState('delhi-south-collectorate');
  const [sourceUrl, setSourceUrl] = useState('');
  const [phone, setPhone] = useState('');
  const [helpline, setHelpline] = useState('');
  const [notes, setNotes] = useState('');
  const [submitError, setSubmitError] = useState('');
  const [submitSuccess, setSubmitSuccess] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const fetchCampaigns = useCallback(async () => {
    setLoading(true);
    setError('');

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setIsOffline(true);
      setCampaigns(contactVerificationCampaignManager.listCampaigns());
      setLoading(false);
      return;
    }

    try {
      const res = await fetch('/api/contact-verification-campaign');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setCampaigns(Array.isArray(data.campaigns) ? data.campaigns : []);
      setIsOffline(false);
    } catch {
      setCampaigns(contactVerificationCampaignManager.listCampaigns());
      setError('Live campaign endpoint unavailable; displaying cached verification records.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;

    async function loadInitial() {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        if (active) {
          setIsOffline(true);
          setCampaigns(contactVerificationCampaignManager.listCampaigns());
          setLoading(false);
        }
        return;
      }

      try {
        const res = await fetch('/api/contact-verification-campaign');
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (active) {
          setCampaigns(Array.isArray(data.campaigns) ? data.campaigns : []);
          setIsOffline(false);
          setError('');
        }
      } catch {
        if (active) {
          setCampaigns(contactVerificationCampaignManager.listCampaigns());
          setError('Live campaign endpoint unavailable; displaying cached verification records.');
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    loadInitial();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onOnline = () => {
      setIsOffline(false);
      fetchCampaigns();
    };
    const onOffline = () => setIsOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [fetchCampaigns]);

  const handleSubmitEvidence = async (e) => {
    e.preventDefault();
    setSubmitError('');
    setSubmitSuccess('');

    if (hasForbiddenCampaignPayloadPII({ phone, helpline, notes })) {
      setSubmitError('Rejected: Do not enter Aadhaar, PAN, OTPs, passwords, or biometrics.');
      return;
    }

    setSubmitting(true);
    const payload = {
      campaignId: campaigns[0]?.campaignId || 'camp_seed_1914',
      officeId,
      sourceUrl: sourceUrl.trim(),
      proposedContact: {
        ...(phone.trim() ? { phone: phone.trim() } : {}),
        ...(helpline.trim() ? { helpline: helpline.trim() } : {})
      },
      notes: notes.trim()
    };

    try {
      const res = await fetch('/api/contact-verification-campaign/evidence', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.message || `HTTP ${res.status}`);
      }
      const data = await res.json();
      setSubmitSuccess(
        data.hasConflict
          ? `Conflict detected (${data.conflictFields.join(', ')}) — flagged for human review.`
          : 'Official-source contact evidence queued for human review.'
      );
      setSourceUrl('');
      setPhone('');
      setHelpline('');
      setNotes('');
      await fetchCampaigns();
    } catch {
      try {
        const localRes = contactVerificationCampaignManager.submitEvidenceWithConflictCheck(payload);
        setCampaigns(contactVerificationCampaignManager.listCampaigns());
        setSubmitSuccess(
          localRes.hasConflict
            ? `Conflict detected locally (${localRes.conflictFields.join(', ')}) — flagged for review.`
            : 'Saved locally for human review (offline/fallback mode).'
        );
        setSourceUrl('');
        setPhone('');
        setHelpline('');
        setNotes('');
      } catch (localErr) {
        setSubmitError(localErr.message);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="mx-auto max-w-6xl px-4 py-8" aria-label="Civic Public-Service Contact Verification Campaign">
      <header className="mb-6 border-b border-slate-200 pb-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-indigo-700">
          Source-Backed Contact Governance
        </p>
        <h1 className="mt-1 text-2xl font-bold text-slate-900">
          Civic Public-Service Contact Verification Campaign
        </h1>
        <p className="mt-2 text-sm text-slate-600">
          Verify public office phone numbers, helplines, and portals against official sources with expiry policies.
          Unverified records and conflicting submissions are flagged for human review.
        </p>
      </header>

      {isOffline && (
        <div role="status" className="mb-4 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Offline mode active: showing cached contact verification campaigns.
        </div>
      )}

      {error && (
        <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <span>{error}</span>
          <button type="button" onClick={fetchCampaigns} className="rounded border border-amber-400 bg-white px-3 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100">
            Retry live sync
          </button>
        </div>
      )}

      <section aria-label="Active verification campaigns" aria-live="polite" className="mb-8">
        {loading ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
            Loading contact verification campaigns...
          </div>
        ) : campaigns.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
            No verification campaigns configured.
          </div>
        ) : (
          campaigns.map((camp) => (
            <div key={camp.campaignId} className="mb-6 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">{camp.title}</h2>
                  <p className="text-xs text-slate-600">
                    Jurisdiction: {camp.jurisdiction} &bull; Expiry Policy: {camp.expiryPolicyDays} days
                  </p>
                </div>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                {camp.offices.map((o) => (
                  <article key={o.officeId} className="rounded-lg border border-slate-200 p-4 text-xs">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-bold text-slate-900">{o.officeName}</h3>
                        <p className="text-slate-600">{o.jurisdiction}</p>
                      </div>
                      <span className={`rounded-full border px-2.5 py-0.5 font-semibold ${BADGE_STYLE[o.publicBadge] || BADGE_STYLE.UNVERIFIED}`}>
                        {o.publicBadge}
                      </span>
                    </div>

                    <p className="mt-2 text-slate-700">
                      Phone: {o.contactSnapshot?.phone || 'Unverified'} &bull; Helpline: {o.contactSnapshot?.helpline || 'Unverified'}
                    </p>
                    <p className="mt-1 text-slate-600">
                      Last Verified: {o.lastVerifiedAt ? o.lastVerifiedAt.slice(0, 10) : 'Unverified'}
                      {o.expiresAt ? ` • Expires: ${o.expiresAt.slice(0, 10)}` : ''}
                    </p>
                    {o.conflicts?.length > 0 && (
                      <p className="mt-2 rounded border border-purple-200 bg-purple-50 px-2 py-1 font-semibold text-purple-900">
                        Conflict Pending Human Review ({o.conflicts[0].conflictFields.join(', ')})
                      </p>
                    )}
                    {o.sourceUrl && (
                      <a href={o.sourceUrl} target="_blank" rel="noopener noreferrer" className="mt-2 inline-block font-semibold text-indigo-700 underline">
                        Official Source
                      </a>
                    )}
                  </article>
                ))}
              </div>
            </div>
          ))
        )}
      </section>

      <section aria-label="Submit official-source contact evidence" className="rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="text-lg font-bold text-slate-900">Submit Official-Source Contact Evidence</h2>
        <p className="mt-1 text-xs text-slate-600">
          Submissions differing from verified contacts automatically flag a conflict for human review. Never enter Aadhaar, PAN, or OTPs.
        </p>

        <form onSubmit={handleSubmitEvidence} className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="camp-office" className="block text-xs font-semibold text-slate-700">Office</label>
            <select id="camp-office" value={officeId} onChange={(e) => setOfficeId(e.target.value)} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm">
              {(campaigns[0]?.offices || []).map((o) => (
                <option key={o.officeId} value={o.officeId}>{o.officeName}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="camp-source" className="block text-xs font-semibold text-slate-700">Official Source URL</label>
            <input id="camp-source" type="url" required value={sourceUrl} onChange={(e) => setSourceUrl(e.target.value)} placeholder="https://edistrict.delhigovt.nic.in" className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div>
            <label htmlFor="camp-phone" className="block text-xs font-semibold text-slate-700">Observed Official Phone</label>
            <input id="camp-phone" type="text" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+91 11 2953 5025" className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div>
            <label htmlFor="camp-helpline" className="block text-xs font-semibold text-slate-700">Observed Official Helpline</label>
            <input id="camp-helpline" type="text" value={helpline} onChange={(e) => setHelpline(e.target.value)} placeholder="1076" className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="camp-notes" className="block text-xs font-semibold text-slate-700">Verification Notes (no PII)</label>
            <input id="camp-notes" type="text" value={notes} onChange={(e) => setNotes(e.target.value)} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div className="sm:col-span-2">
            {submitError && <p role="alert" className="mb-2 text-xs font-semibold text-red-700">{submitError}</p>}
            {submitSuccess && <p role="status" className="mb-2 text-xs font-semibold text-emerald-700">{submitSuccess}</p>}
            <button type="submit" disabled={submitting} className="rounded-lg bg-indigo-700 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-800 disabled:opacity-60">
              {submitting ? 'Submitting...' : 'Submit Official Evidence'}
            </button>
          </div>
        </form>
      </section>
    </main>
  );
}
