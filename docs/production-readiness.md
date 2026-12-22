# Production readiness

Version 0.1. An honest view of what has been checked and what has not.

## Checked

- **Hard rules.** Random small plans are compared with a brute force that tries every rota and judges it with the validator, not with the solver's own rules: same answer on whether a rota exists, no broken rule, locks kept. For impossible plans, the named rules alone are impossible, and dropping any one of them is enough. The normal run uses 400 plans. A longer run is recorded in [evidence/tests.txt](evidence/tests.txt).
- **Refused requests** are compared with trying every exchange of two cells on four sample rotas, two of them broken by hand.
- **Known answers** for each rule, for clock changes (including both examples in RFC 5545), fair shares worked by hand, CSV and ICS.
- **Calendar file** read once with an independent parser (Python `icalendar`): all 416 events of the sample matched the rota in local time, across the clock change of 28 March 2027. This was a manual check and is not part of the test suite.
- **Interface** in Chrome: main workflows, keyboard, 390 px width, print page count, no requests to other servers, and axe on each page.

## Not checked

- Firefox and Safari.
- A screen reader used by a person. axe finds only some problems.
- Real teams. No one outside the project has used it for a real rota.
- Import into Google Calendar, Outlook or Apple Calendar.

## Risks

- **Data loss.** The rota is in browser storage. Clearing it deletes the rota. Save a copy.
- **"Unknown" answers.** Very tight rest rules can end without an answer. The app says so and offers a partial rota with its gaps marked.
- **Hours are not balanced.** They are shown. With shifts of very different length, look at them.
- **Fairness is a choice.** The formula is open and shown for each person, but a team may define fair differently.
- **Law.** Working-time rules are not built in. The person who publishes the rota is responsible for checking them.

## Verdict

Fit for a small team to try beside its present way of working. Compare a few rotas by hand before relying on it.
