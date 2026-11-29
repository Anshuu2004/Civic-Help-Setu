# Eligibility comparison workspace

Route: `/eligibility-compare`

## What it does

Choose two or three services, read their published conditions side by side and mark each one as
met, not met or not sure. It never says whether someone is eligible.

## Data and sources

- Conditions, the official source link and the last verified date come from `src/data/services.js`.
- The topic table is produced by `explainEligibilityComparison`. Conditions that match no topic are
  listed under "Other conditions" so none are hidden.
- A topic with nothing recorded is shown as not stated, which does not mean there is no rule.

## Storage and operation

The selection and answers are kept in `localStorage` under `civic_eligibility_workspace`. No
personal details are asked for. Unreadable saved data shows an error with a retry button. No
configuration or network access is needed.
