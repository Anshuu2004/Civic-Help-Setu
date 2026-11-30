# Nearby Offices Map & List View Switcher Improvements (#579)

## Context & Objectives
In `src/pages/NearbyOffices.jsx`, users can view nearby civic offices in `split`, `map`, and `list` modes. Prior to this update:
- View mode buttons lacked explicit accessible role semantics (`role="group"`) and `aria-pressed` states.
- Mobile and narrow viewports could experience horizontal overflows or squished side-by-side split panels.
- Users needed assurance that toggling modes preserved active filters (search term, state, district, radius, facilities, and selected service).

## Implementation Details
1. **Accessibility Semantics**:
   - Added container `role="group"` and `aria-label="Office display view switcher"`.
   - Added `id="view-mode-split"`, `id="view-mode-map"`, and `id="view-mode-list"` with `aria-pressed={viewMode === '<mode>'}`.
   - Provided descriptive `aria-label` attributes (`Split view showing both map and directory list`, `Map only view`, and `Directory list only view`).
   - Added `aria-hidden="true"` to decorative icons.

2. **Responsive Layouts & Overflow Guard**:
   - Configured `overflowX: 'hidden'` and `minWidth: 0` on map, list, and split containers.
   - Split layout uses CSS grid `repeat(auto-fit, minmax(min(100%, 380px), 1fr))` so smaller screens gracefully stack vertically instead of squishing panes.
   - Sticky visual map container caps height dynamically with `maxHeight: 'calc(100vh - 3rem)'` and internal scrolling when needed.

3. **Filter State Preservation**:
   - `viewMode` toggling is strictly layout-level and completely independent of search/filter state (`searchQuery`, `manualLocalityQuery`, `selectedState`, `selectedDistrict`, `selectedFacilities`, `selectedLanguages`, `serviceFilter`).

## Verification
- Unit test suite: `src/pages/NearbyOffices.test.jsx` passes verifying `role="group"`, `aria-label`, and `aria-pressed` toggle states.
