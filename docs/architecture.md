# Architecture

A static page. Preact draws the interface; everything in `src/core` is plain TypeScript with no dependency and no access to the page, so it runs the same in the browser, in the worker and in tests.

```
src/core/types.ts      the plan: people, shifts, rules, rota, locks
src/core/time.ts       dates, time zones, wall clock to UTC
src/core/parse.ts      validates every plan, from files, storage and forms
src/core/rules.ts      the validator: checks every hard rule from the plan alone
src/core/fairness.ts   fair shares, the ledger, the score, reasons for gaps
src/core/problem.ts    the plan as arrays; rules can be switched off one by one
src/core/flow.ts       maximum flow: proofs that seats cannot be filled
src/core/search.ts     greedy start, repair, local search
src/core/exact.ts      decides possible, impossible or unknown
src/core/explain.ts    minimal sets of clashing rules, in words
src/core/solve.ts      puts the steps together
src/core/refusals.ts   why a request was not met
src/core/csv.ts, ics.ts   files
src/worker.ts          runs solve() off the main thread
src/ui/                the interface
```

## Two separate readings of the rules

`rules.ts` works on the plan and is written to be easy to read. `problem.ts` works on arrays and is written to be fast. They share only the date functions. `solve()` passes each finished rota through `rules.ts` and throws if anything is broken, so a solver mistake becomes an error message and never a silent bad rota. The grid uses `rules.ts` after every edit.

## Finding a rota

Each place to fill is a seat. A shift that needs three people, one with a skill, has one seat for the skill and two for anyone.

1. **Proof first.** A maximum flow (Dinic's algorithm) from people through weeks and days to seats. It covers leave, weekdays, skills, one shift a day, and limits per week and per rota exactly. It ignores rest and days in a row between newly placed shifts. If even this easier problem cannot fill every seat, no rota exists. The limit on days in a row is also checked in separate blocks of days, at each offset.
2. **Greedy start**, day by day, the seat with the fewest candidates first.
3. **Repair.** Put someone in an empty seat, send home whatever clashes, forbid the reverse for a while, repeat. Rules about people hold at every step, so only gaps can remain.
4. **Local search** for fairness: hand over a shift, swap two shifts, or swap a stretch of up to 13 days between two people. Late-acceptance hill climbing accepts a change that is no worse than the state some steps ago [1]. A final pass stops only when no single handover or same-day swap helps.

Every limit counts steps, not time, and the search avoids functions such as `Math.exp` whose last digit may differ between engines. That is why a seed is enough to get the same rota again.

## Explaining that there is none

Each rule has an id: one for the cover of each shift on each day, one for each leave period, and so on.

1. Look for the shortest stretch of days whose cover is already impossible. One bad day is easier to understand than eight weeks.
2. **Deletion filter** [2]: drop rules, in halving groups and then one by one, as long as the rest is still proven impossible.

That nobody can be in two places at once, and that each person works one shift a day, are not rules anyone can switch off. They are not in the set, so the notes beside it name shifts that overlap and say when the rest rule forbids the pair too.

What is left is a set that is proven impossible. It is called minimal only if, for each rule in it, a rota was actually found with that rule dropped. "Impossible" always comes from a flow bound or from a depth-first search that ran to its end. That search skips people who are interchangeable and stops at a step limit; then the answer is "unknown", and the interface says so.

The set is minimal, not the smallest possible, and there may be other clashes. The interface says that too.

## Refused requests

For each colleague, the two cells of that day are exchanged. That is a handover if one of them is off, and a swap if both work. The result goes through the validator, and a colleague is only listed as blocked if it finds a rule that is new or worse than before. A test compares this with an independent exchange of cells for every kind of request. Trades between three people or across days are not tried, and the text says so.

## From one rota to the next

The CSV holds each person's final gap and number of shifts. On import the gaps of the people who stay are levelled to add up to zero, and new people start at 0. The number of shifts shows whether a file was cut off.

## Time

- Wall-clock times become UTC as RFC 5545, section 3.3.5 defines [3]: a time that occurs twice is the first one, and a skipped time uses the offset before the gap. A shift that lies inside the skipped hour would then end before it starts; it keeps its wall-clock length instead, because section 3.8.2.2 requires the end to be later. Offsets come from the browser's own time zone data.
- Calendar files use UTC times (`...Z`), have the required `PRODID`, `VERSION`, `UID` and `DTSTAMP`, escape text (3.3.11) and fold lines at 75 octets (3.1).

## Files

- CSV follows RFC 4180 [4], with a byte order mark so that spreadsheets read UTF-8.
- A cell that starts with `=`, `+`, `-`, `@` or their full-width forms gets a leading apostrophe, also when it already starts with one, as OWASP describes for CSV injection [5]. OWASP also says this may not survive saving again in Excel.

## Sources

1. E. K. Burke, Y. Bykov, "The late acceptance Hill-Climbing heuristic", _European Journal of Operational Research_ 258(1), 2017. <https://doi.org/10.1016/j.ejor.2016.07.012>
2. J. W. Chinneck, E. W. Dravnieks, "Locating Minimal Infeasible Constraint Sets in Linear Programs", _ORSA Journal on Computing_ 3(2), 1991. <https://doi.org/10.1287/ijoc.3.2.157>. The filter is used here with yes/no rules in place of linear ones.
3. RFC 5545, iCalendar. <https://www.rfc-editor.org/rfc/rfc5545>
4. RFC 4180, CSV. <https://www.rfc-editor.org/rfc/rfc4180>
5. OWASP, CSV Injection. <https://community.owasp.org/attacks/CSV_Injection>

The starting value of 11 hours of rest is the daily rest that [GOV.UK](https://www.gov.uk/rest-breaks-work) gives for workers in the United Kingdom. It is an example to start from. Other limits, places and jobs differ. The formula for fair shares and the default weights are choices of this project, not a standard.
