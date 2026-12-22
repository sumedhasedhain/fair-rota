# Contributing

Bug reports with a rota that shows the problem help most. Use invented names: **Save a copy** writes everything in the plan, including leave.

To change code:

1. `npm ci`, then `npm run dev`.
2. Make the change with a test that fails without it. A change to a hard rule needs a known-answer test in `tests/rules.test.ts`, and the comparison with brute force must still pass.
3. Run `npm run format && npm run lint && npm run types && npm test && npm run e2e`.
4. Open a pull request that says what changes for the person who uses it.

Keep the solver free of time limits and of randomness outside the seeded generator, or rotas stop being repeatable. New dependencies need a good reason.

For a longer random test: `RUNS=5000 SEED=1 npm test`.
