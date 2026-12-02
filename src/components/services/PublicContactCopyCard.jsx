import { useState } from 'react';
import { Check, Copy, Mail, Phone, Globe } from 'lucide-react';
import {
  copyPublicContactValue,
  extractEligiblePublicContacts
} from '../../services/publicContactCopyService';

const TYPE_META = {
  phone: { Icon: Phone, badge: 'Phone' },
  email: { Icon: Mail, badge: 'Email' },
  url: { Icon: Globe, badge: 'URL' }
};

export default function PublicContactCopyCard({ service }) {
  const contacts = extractEligiblePublicContacts(service);
  const [copyState, setCopyState] = useState({ activeId: null, ok: null, message: '' });

  if (contacts.length === 0) {
    return null;
  }

  async function handleCopy(contact) {
    const result = await copyPublicContactValue(contact.value);
    setCopyState({
      activeId: contact.id,
      ok: result.ok,
      message: result.ok
        ? `Copied ${contact.label} (${contact.value}) to clipboard.`
        : `${contact.label}: ${result.message}`
    });
  }

  return (
    <section
      aria-labelledby="public-contacts-heading"
      className="my-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-900"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="public-contacts-heading" className="text-base font-semibold text-slate-900 dark:text-slate-100">
          Verified Public Contact Details
        </h2>
        <span className="text-xs text-slate-500 dark:text-slate-400">
          Select text directly or use Copy
        </span>
      </div>

      <div role="status" aria-live="polite" className="mt-2 min-h-[1.25rem] text-xs">
        {copyState.message && (
          <span
            className={
              copyState.ok
                ? 'font-medium text-emerald-700 dark:text-emerald-300'
                : 'font-medium text-amber-800 dark:text-amber-300'
            }
          >
            {copyState.message}
          </span>
        )}
      </div>

      <ul className="mt-3 space-y-2.5">
        {contacts.map((contact) => {
          const meta = TYPE_META[contact.type] || TYPE_META.url;
          const IconComponent = meta.Icon;
          const isCopied = copyState.activeId === contact.id && copyState.ok === true;
          const isFailed = copyState.activeId === contact.id && copyState.ok === false;

          return (
            <li
              key={contact.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800/60"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">
                  <IconComponent className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{contact.label}</span>
                  <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] uppercase text-slate-700 dark:bg-slate-700 dark:text-slate-200">
                    {meta.badge}
                  </span>
                </div>
                <p className="mt-1 select-all break-all font-mono text-xs text-slate-900 dark:text-slate-100 sm:text-sm">
                  {contact.value}
                </p>
                {isFailed && (
                  <p className="mt-1 text-[11px] text-amber-800 dark:text-amber-300">
                    Manual fallback: highlight the text above and press Ctrl+C / Cmd+C.
                  </p>
                )}
              </div>

              <button
                type="button"
                onClick={() => handleCopy(contact)}
                aria-label={`Copy ${contact.label} (${meta.badge})`}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
              >
                {isCopied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Copy</span>
                  </>
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
