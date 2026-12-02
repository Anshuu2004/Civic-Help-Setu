import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { getAllServices } from '../../services/serviceCatalog';
import {
  RELATED_SERVICES_DISCLAIMER,
  getRelatedServices
} from '../../services/relatedServicesService';

function resolveCatalogSafely(allServices) {
  if (Array.isArray(allServices)) return allServices;
  try {
    const loaded = getAllServices();
    return Array.isArray(loaded) ? loaded : [];
  } catch {
    return [];
  }
}

export default function RelatedServicesPanel({ currentService, allServices = null }) {
  const catalog = resolveCatalogSafely(allServices);
  const related = getRelatedServices(currentService, catalog);

  if (related.length === 0) {
    return null;
  }

  return (
    <section
      aria-labelledby="related-services-heading"
      className="my-6 rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-900"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="related-services-heading" className="text-lg font-semibold text-slate-900 dark:text-slate-100">
          Related Civic Services
        </h2>
        <span className="text-xs text-slate-500 dark:text-slate-400">
          {related.length} {related.length === 1 ? 'guide' : 'guides'}
        </span>
      </div>

      <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
        {RELATED_SERVICES_DISCLAIMER}
      </p>

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {related.map((item) => (
          <article
            key={item.service.id}
            className="flex flex-col justify-between rounded-lg border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-700 dark:bg-slate-800/60"
          >
            <div>
              <span className="inline-block rounded bg-blue-100 px-2 py-0.5 text-[11px] font-medium text-blue-800 dark:bg-blue-900/40 dark:text-blue-200">
                {item.reasonLabel}
              </span>
              <h3 className="mt-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                {item.service.name}
              </h3>
              {item.service.shortDescription && (
                <p className="mt-1 line-clamp-2 text-xs text-slate-600 dark:text-slate-300">
                  {item.service.shortDescription}
                </p>
              )}
            </div>

            <div className="mt-3">
              <Link
                to={`/services/${item.service.id}`}
                aria-label={`View guide for ${item.service.name} (${item.reasonLabel})`}
                className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:underline focus:outline-none focus:ring-2 focus:ring-blue-500 dark:text-blue-300"
              >
                <span>View Service Guide</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
