# Related Services Panel (`#1972`)

## Behavior
`RelatedServicesPanel` displays up to `4` (`MAX_RELATED_SERVICES`) active related civic service guides on `ServiceDetails` using:
1. **Maintainer-curated links** (`service.relatedServiceIds`), and
2. **Shared verified category** (`service.category`), prioritizing services in the same jurisdiction state.

## Safety, Privacy & Non-Inference Rules
- **No Eligibility or Requirement Inference**: `RELATED_SERVICES_DISCLAIMER` explicitly informs residents that related guides are shown by maintained links or shared category only and do not imply eligibility or that one service is mandatory for another.
- **Cycle, Duplicate & Inactive Guards**: Self-references, duplicate IDs, missing IDs, and inactive/archived/retired records (`archived`, `retired`, `isActive: false`, `status`) are excluded.
- **No Personal Data**: Resolution uses only public catalog metadata (`id`, `name`, `category`, `jurisdiction`, `relatedServiceIds`).

## Limitations
- If `getAllServices()` throws or returns invalid data, `RelatedServicesPanel` degrades gracefully by rendering `null` rather than breaking the service detail page.
- Cross-category relationships require explicit maintainer curation in `relatedServiceIds`.
