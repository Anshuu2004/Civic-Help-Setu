const PRESERVED_FILTER_KEYS = ['q', 'mode', 'diff', 'fee', 'speed', 'sort', 'state', 'district'];

function buildFilterUrl(basePath, preservedParams, overrides = {}) {
  const next = new URLSearchParams();
  for (const key of PRESERVED_FILTER_KEYS) {
    const val = preservedParams.get(key);
    if (val) next.set(key, val);
  }
  for (const [key, val] of Object.entries(overrides)) {
    if (val && val !== 'All') {
      next.set(key, val);
    } else {
      next.delete(key);
    }
  }
  const qs = next.toString();
  return qs ? `${basePath}?${qs}` : basePath;
}

/**
 * Builds an accessible breadcrumb trail for nested civic service categories.
 * Returns an empty array for flat views without a category/department/service hierarchy.
 */
export function buildCategoryBreadcrumbs({
  category = 'All',
  department = 'All',
  subcategory = '',
  serviceName = '',
  searchParams = null
} = {}) {
  const params =
    searchParams instanceof URLSearchParams
      ? searchParams
      : new URLSearchParams(typeof searchParams === 'string' ? searchParams : '');

  const hasCategory = Boolean(category && category !== 'All');
  const hasDepartment = Boolean(department && department !== 'All');
  const hasSubcategory = Boolean(subcategory && String(subcategory).trim());
  const hasService = Boolean(serviceName && String(serviceName).trim());

  // Avoid rendering breadcrumbs for flat views without a hierarchy
  if (!hasCategory && !hasDepartment && !hasSubcategory && !hasService) {
    return [];
  }

  const trail = [
    {
      id: 'root',
      label: 'Services',
      to: buildFilterUrl('/services', params),
      isCurrent: false
    }
  ];

  if (hasCategory) {
    const isCurrent = !hasDepartment && !hasSubcategory && !hasService;
    trail.push({
      id: 'category',
      label: String(category).trim(),
      to: isCurrent ? null : buildFilterUrl('/services', params, { cat: category }),
      isCurrent
    });
  }

  if (hasDepartment) {
    const isCurrent = !hasSubcategory && !hasService;
    trail.push({
      id: 'department',
      label: String(department).trim(),
      to: isCurrent
        ? null
        : buildFilterUrl('/services', params, {
            cat: hasCategory ? category : '',
            dept: department
          }),
      isCurrent
    });
  }

  if (hasSubcategory) {
    const isCurrent = !hasService;
    trail.push({
      id: 'subcategory',
      label: String(subcategory).trim(),
      to: isCurrent
        ? null
        : buildFilterUrl('/services', params, {
            cat: hasCategory ? category : '',
            dept: hasDepartment ? department : ''
          }),
      isCurrent
    });
  }

  if (hasService) {
    trail.push({
      id: 'service',
      label: String(serviceName).trim(),
      to: null,
      isCurrent: true
    });
  }

  return trail;
}
