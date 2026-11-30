# Disability accommodation request guide

Route: `/accommodation-request`

## Source and assumptions

- Statements come from the Rights of Persons with Disabilities Act, 2016 and carry a section number.
  The link and the date it was checked are in `accommodationGuideService.js`. Later amendments and
  state rules are not covered.
- The Grievance Redressal Officer steps (section 23) are shown only for government employment,
  because section 23(2) refers to complaints under section 20.
- Which Commissioner applies depends on whether the Central or State Government is the appropriate
  government for the matter. The page lists both and does not decide this.

## Data handling

There is no field for diagnosis, disability type, certificate or identity. Answers stay in page
memory: nothing is stored or sent. If an answer contains words that look like health details, the page
says so and leaves the text as typed. The word list is a reminder, not a filter.

## Accessibility

All controls are native and labelled, errors use `role="alert"`, and the page works with a keyboard
alone.
