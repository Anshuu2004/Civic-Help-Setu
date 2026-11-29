# Office holiday and closure calendar

Route: `/office-closure-calendar`

Lets a citizen check whether a closure is listed for a visit date, see the year's closures and add
the ones announced by their office.

## Data and sources

- Built in: Republic Day (26 January), Independence Day (15 August) and Gandhi Jayanti (2 October).
- Not built in: festival, state, district and weekly-off rules. They differ by place and year and
  there is no verified source for them in this project.
- A date with no entry is reported as "no closure listed", never as "open".
- Update `NATIONAL_HOLIDAY_SOURCE.lastVerified` when the list is reviewed.

## Storage and privacy

Citizen entries are kept in `localStorage` under `civic_office_closures_v1`, labelled "Added by you"
and never sent to a server. Text is reduced to plain text and capped at 80 characters, with at most
200 entries. If saved data cannot be read, nothing is overwritten.

No server endpoint, configuration or migration is needed.
