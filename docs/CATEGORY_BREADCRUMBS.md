# Accessible Breadcrumbs for Service Categories (`#1969`)

## Behavior
- **Semantic Trail**: `CategoryBreadcrumbs` (`src/components/services/CategoryBreadcrumbs.jsx`) renders `<nav aria-label="Breadcrumb">` with an `<ol>` list, React Router `<Link>` items for parent levels (`Services` -> `Category` -> `Department` -> `Subcategory`), and `aria-current="page"` on the active item.
- **Flat-View Omission**: `buildCategoryBreadcrumbs` returns `[]` when no category, department, subcategory, or service name is active, so flat `/services` views render no breadcrumb bar.
- **Preserved Filter Context**: Parent links preserve only allowlisted non-sensitive query parameters (`q`, `mode`, `diff`, `fee`, `speed`, `sort`, `state`, `district`).
- **Responsive Wrapping**: Uses `flex-wrap`, `min-w-0`, and `break-words` so long category or department names wrap cleanly on mobile screens.

## Privacy & Limitations
- Non-allowlisted parameters (such as auth tokens or free-text `elig` case details) are stripped from generated breadcrumb URLs.
- Breadcrumb hierarchy reflects the catalog's `category` and `department` fields; deeper custom nesting requires passing `subcategory`.
