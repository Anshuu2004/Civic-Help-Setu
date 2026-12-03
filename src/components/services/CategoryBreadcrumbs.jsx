import { Link } from 'react-router-dom';
import { buildCategoryBreadcrumbs } from '../../services/categoryBreadcrumbService';

export default function CategoryBreadcrumbs({
  category = 'All',
  department = 'All',
  subcategory = '',
  serviceName = '',
  searchParams = null
}) {
  const items = buildCategoryBreadcrumbs({
    category,
    department,
    subcategory,
    serviceName,
    searchParams
  });

  if (items.length === 0) {
    return null;
  }

  return (
    <nav aria-label="Breadcrumb" className="mb-4 max-w-full">
      <ol className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs sm:text-sm">
        {items.map((item, idx) => (
          <li key={item.id} className="flex min-w-0 max-w-full items-center gap-2">
            {idx > 0 && (
              <span aria-hidden="true" className="shrink-0 text-slate-400">
                /
              </span>
            )}
            {item.isCurrent || !item.to ? (
              <span
                aria-current={item.isCurrent ? 'page' : undefined}
                className="min-w-0 break-words font-semibold text-slate-900 dark:text-slate-100"
              >
                {item.label}
              </span>
            ) : (
              <Link
                to={item.to}
                className="min-w-0 break-words text-blue-700 hover:underline focus:outline-none focus:ring-2 focus:ring-blue-500 dark:text-blue-300"
              >
                {item.label}
              </Link>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}
