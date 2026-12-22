# Changelog

## Unreleased

- Refused requests: a same-day swap is tried too, and the text says which trades were tried. Before, colleagues who could swap were listed as blocked.
- The next rota starts from each person's gap, not from their number of shifts. Leave is no longer worked off later, and new people do not catch up on the past. The CSV has new columns for this.
- Hours in the ledger and on paper.
- Explanations name shifts that overlap.
- The cell dialog changes nothing until you save.
- Import shows the dates it read, warns about an old file and refuses one that was cut off.
- Fixes for shifts inside the hour skipped in spring, for calendars without shifts and for names that start with an apostrophe.

## 0.1.0

First version.

- Hard rules: cover, skills, leave, unavailable weekdays, minimum rest, days in a row, limits per week and per rota.
- Seeded search that repeats exactly.
- Minimal explanation when no rota can exist, and a partial rota with its gaps marked.
- Fairness ledger for all shifts, nights, weekends and holidays, with carry-over.
- Reasons for each refused request.
- Manual edits with immediate checks, locked cells and undo.
- CSV, ICS and print. Import of the previous rota.
