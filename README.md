# fair-rota

Builds a shift or on-call rota in your browser, shows with numbers how fair it is, and says exactly what it could not do and why.

It is for people who lead a small team, a clinic or a volunteer group, build the rota in a spreadsheet, and then have to answer "why do I always get the weekends?".

![The rota of a sample clinic: 20 people, 8 weeks](docs/screenshots/rota.png)

All names and rotas in the pictures are invented sample data.

## What it does

- **Keeps hard rules.** Cover for every shift, skills, leave, unavailable weekdays, minimum rest, days in a row, and limits per week and per rota. A second, separate check reads every rota before you see it. If you break a rule by hand, the cell turns red at once and the rule is named.
- **Explains a dead end.** When no rota can exist, it names a small set of rules that cannot all hold, for example "Night on Tue 6 Apr needs 1 with Lead" and the eight people who are on leave. If it can neither find a rota nor prove that there is none, it says that instead of guessing.
- **Shows a fairness ledger.** For all shifts, nights, weekends and holidays: what each person does, what would be even, and the gap. Hours are shown too. Open a name to see the sum and what holds that person away from their share.
- **Answers for refused requests.** For each request it could not meet, it tries the direct trades of that day, a handover or a swap between two people, and lists who could trade and what stops the others. It says which trades it tried.
- **Lets you edit.** Choose a cell and see what each change would break before you make it. Cells you change are locked, and the next build works around them.
- **Repeats itself.** The same plan and the same seed give the same rota, so anyone can check your result.
- **Gives you files.** CSV, calendar (ICS, for everyone or one person) and print. The next rota reads the CSV back, so the gaps it left and its last days both count.

|                                                                  |                                                    |
| ---------------------------------------------------------------- | -------------------------------------------------- |
| ![Explanation of an impossible rota](docs/screenshots/clash.png) | ![Fairness ledger](docs/screenshots/ledger.png)    |
| No rota is possible, and why                                     | The fairness ledger, with one person opened        |
| ![Editing a cell](docs/screenshots/edit-cell.png)                | ![One week on a phone](docs/screenshots/phone.png) |
| What each change would break                                     | One week at a time on a phone                      |

## Quick start

You need Node 22 or newer.

```sh
git clone https://github.com/sumedhasedhain/fair-rota.git
cd fair-rota
npm ci
npm run dev
```

Open <http://localhost:4113>. It starts with the sample clinic. To make your own, go to **Files**, **Start an empty rota**, then add people and shifts.

`npm run build` writes a static site to `dist/`. Any web server can serve it; there is no server part.

## Using it

1. **People**: add names, one on each line. Open a name for leave, skills, weekdays they never work, limits, and the size of their share (50 % for half-time).
2. **Shifts and rules**: first day, number of weeks, time zone, shifts with people needed on each weekday, hard rules, holidays, and how much each burden counts.
3. **Files**, _Previous rota_: choose the CSV of the rota before this one, if there is one. Any CSV with Date, Start, End and Person works, but only a file from this app carries the gaps; for others an even split stands in, and leave is not known.
4. **Rota**: press **Build rota**. **Try another** takes the next seed.
5. Click a cell to change it, lock it or record a request. Nothing changes until you save. In the grid, the arrow keys, Home, End, Page Up and Page Down move, and Enter opens a cell.

### How the rules are read

- A shift belongs to the day it starts. That day decides whether it is a weekend or holiday shift.
- A shift is blocked by leave if any part of it falls on a leave day. A night that ends on the first morning of leave is not allowed. The same goes for weekdays a person never works.
- Rest is measured in real hours. In the night the clocks go forward, 20:00 to 07:00 is 10 hours, not 11.
- Weeks are counted in blocks of seven days from the first day of the rota.
- Each person works at most one shift a day.

### How a fair share is worked out

The shifts of this rota are split by each person's share in percent, times the part of the rota they are not on leave. The gap is what the person does minus that share, plus the gap they started with. The build makes the sum of the squared gaps small, together with the squared number of refused requests for each person. This is one reasonable reading of "fair", not the only one. The formula is in [`src/core/fairness.ts`](src/core/fairness.ts).

The next rota starts from the **gap**, not from the number of shifts. So leave taken in one rota is not worked off in the next, someone new does not have to catch up, and a gap that was left open is made up. When someone leaves, their gap goes with them and what remains is levelled between the others.

**The build balances the number of shifts, not their length.** The ledger shows hours next to the count, and points it out when shifts differ in length.

## How it works

Everything runs in the browser, the search in a Web Worker. A maximum-flow check looks for a proof that no rota exists. If there is none, a greedy start, a repair search and then a local search build the rota. For a dead end, rules are dropped one after another for as long as the rest is still proven impossible. Details and sources are in [docs/architecture.md](docs/architecture.md).

On the development machine the sample (20 people, 8 weeks, 416 shifts) is solved in about 0.2 seconds. A test fails if it ever takes 10.

## Limits

- **Not legal advice.** The rules are the numbers you type in. fair-rota does not know the law on working time.
- It balances the number of shifts, nights, weekends and holidays, not hours.
- It balances burdens but does not try to group shifts into blocks, so a rota can alternate between days on and days off. Edit and lock what you do not like.
- Shifts last at most 24 hours. Week-long on-call duty as one shift is not supported.
- The people needed depend on the weekday only, not on the date. A holiday needs as many as any other such weekday.
- The local search finds good rotas, not proven best ones. On very small random plans it reached the best score in about 99 % of cases (see [evidence](docs/evidence/tests.txt)).
- Rules that are very tight and mostly about rest can end in "no rota found, and no proof that there is none", after several seconds.
- At most 60 people, 12 weeks and 8 shifts. The 10-second promise is tested for 20 people and 8 weeks.
- The rota lives in one browser. There is no account, no sync and no shared editing. If the app is open in two tabs, the last change wins.

## Privacy

Names, leave and requests stay in your browser's storage. The built page carries a content security policy that forbids it to open any network connection. The files you save hold personal data, so treat them that way.

## Other tools

Read in December 2026. Look at their own pages for the current state.

| Tool                                                                                            | What its page describes                                                                                                                                                                                                         | Choose it when                                           |
| ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| [PagerDuty schedules](https://docs.pagerduty.com/incident-management/schedules/schedule-basics) | Layers that rotate through a list of users daily, weekly or at a set length                                                                                                                                                     | You need alerts and paging, and a fixed rotation is fine |
| [SierraSoftworks/on-call](https://github.com/SierraSoftworks/on-call)                           | Command-line tool with a YAML file, fair shares of time, prior workload, minimum rest and a seed. With `--explain` it breaks down the score, and it reports preferences it had to override. The closest in its idea of fairness | You want on-call cover by the hour, kept as code         |
| [j3soon/nurse-scheduling](https://github.com/j3soon/nurse-scheduling)                           | Web app for hospital wards. The optimisation runs on a server, which you can host yourself                                                                                                                                      | You schedule wards and want a stronger solver            |
| [stefiosif/rota](https://codeberg.org/stefiosif/rota)                                           | Desktop app for the monthly shifts of medical residents, with balanced load and legal swaps                                                                                                                                     | You schedule residents by month                          |
| [OR-Tools](https://developers.google.com/optimization/scheduling/employee_scheduling)           | Solver library with rostering examples in Python, C++, Java and C#                                                                                                                                                              | You can program and want full control                    |

What is different here: it runs without a server or an install, it names a minimal set of clashing rules when no rota exists, and for each refused request it goes through the colleagues one by one. The pages above do not describe those last two.

## Development

```sh
npm test               # unit, known-answer and property tests
npm run e2e            # end-to-end and accessibility tests, in your installed Chrome, on port 4213
npm run screenshots    # takes the pictures in docs/screenshots again
npm run lint && npm run types && npm run format:check
```

See [CONTRIBUTING.md](CONTRIBUTING.md), [ROADMAP.md](ROADMAP.md) and [docs/production-readiness.md](docs/production-readiness.md).

## Licence

[MIT](LICENSE)
