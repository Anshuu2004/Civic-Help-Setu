# Multilingual civic glossary

Route: `/glossary`

## What it does

Search the curated civic terms by name, abbreviation or close spelling, and read each one in
English, Hindi, Bengali or Tamil with a sentence showing the word in use.

## Data and sources

- Terms, meanings, source links and review dates come from `src/data/civicGlossary.js`.
- Example sentences live in `src/data/civicGlossaryExamples.js`. They are illustrations written
  for this project, not official wording.
- English and Hindi examples exist for every term. For other languages the page shows the English
  sentence and says so. Add a `bn` or `ta` key once a speaker has reviewed the sentence.

## Privacy and operation

The page stores nothing, asks for no personal details and needs no configuration or network call.
