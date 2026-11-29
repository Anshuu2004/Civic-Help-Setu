# Application status guide

Route: `/application-status-guide`

Explains the tracking statuses (Submitted, In Progress, Action Required, Completed): what each one
means, what it does not mean and what to do next. A citizen can also type the wording they see.

## Data and sources

- Text is read from `src/data/statusDefinitions.js`, so there is no second copy to keep in sync.
- These are platform statuses. No official government status list is included, and the page says so.
- Wording we have no definition for is shown as unknown. Matching is on the whole label, so
  "not completed" is never explained as "Completed".
- Update `STATUS_GUIDE_SOURCE.lastVerified` whenever the definitions are reviewed.

## Privacy and configuration

Nothing typed into the lookup is stored or sent anywhere. No configuration, server endpoint or
migration is needed.
