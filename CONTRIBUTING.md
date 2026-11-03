# Contributing

Thank you for considering a contribution. PlotProof values correctness over features, so every change that touches a number needs a test that shows the number is right.

## Setup

```
npm install
npm run dev
npm run check        # type check, lint, unit tests: must pass
npm run test:e2e     # browser tests (run `npx playwright install chromium` once)
```

## Where things go

- A new check: a function in `src/core/checks/` that takes a `CheckContext` and returns findings and Not evaluated items. Register it in `src/core/analyze.ts`. Document it in `docs/methodology.md`, including what it does not show.
- New statistics: `src/core/stats/`, with reference values from an independent implementation (add them to `scripts/reference/generate_reference.py`, run `npm run reference`, commit the fixture).
- Interface: `src/ui/`. The core must not import from it.

## Rules for findings

- Lead with what was observed, with numbers.
- Say why it may matter, show the arithmetic, and state what it does not show.
- Use Discrepancy only for a reproducible mismatch between drawing and values. Use Consider for context dependent risks. Never write "misleading", "dishonest" or similar.
- Offer an alternative chart when there is a reasonable one.

## Data

Only add example data you have the right to redistribute, and record its source and license in `data/samples/README.md` and `THIRD_PARTY_NOTICES.md`. Label synthetic data as synthetic everywhere it appears.

## AI assistance

PlotProof is developed with AI assistance. Contributions made with AI tools are welcome on the same terms as any other: you are responsible for checking that the code runs, that the tests are meaningful, and that nothing is copied from sources with incompatible licenses.
