# Application deadline rules

Route: `/deadline-calculator`

## Rules

Each rule in `applicationDeadlineRulesService.js` has a period, the event it starts from, a section
number, a source link and `checkedOn`. The three rules are RTI Act periods, compared on 2026-11-30
with the copy of the Act published by the Central Information Commission. Check for later amendments
when refreshing. A rule not checked for a year is shown with a warning.

## Assumptions

- Calendar days, start day not counted, dates handled in UTC so time zones cannot shift them.
- A date on a Sunday or a holiday you typed is flagged, not moved. The next open day is shown
  beside it.
- Second Saturdays and state holidays are not built in; add them as holidays.
- Grace days are your input and are labelled as such.

## Data handling

Nothing is stored or transmitted. There are no roles because there is no saved or shared data.
