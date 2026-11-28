# Testing Conventions

**Run specs through the npm scripts** — `npm test -- <path>`, `npm run test:cov`, `npm run test:e2e` — never a bare `npx jest`. NestJS 12 is ESM-only; the app and its specs stay CommonJS and load it through Node's `require(esm)`, which Jest supports only under `--experimental-vm-modules`, and the scripts set it (why: the note in `jest.config.js`). A bare `jest` fails every suite that imports `@nestjs/*`. In an IDE test runner, put `NODE_OPTIONS=--experimental-vm-modules` in the run configuration.

## Layout

- **Unit tests** — `<file>.spec.ts` in a `__tests__/` folder inside the same layer as the source (e.g. `sources/scraping/__tests__/paginate.spec.ts`), so specs don't clutter the source folder. Jest finds them anywhere under `src/`.
- **E2E tests** — under `test/` at the repo root (config in `test/jest-e2e.json`).
- **Integration** — cover the app boot (full `AppModule`) and non-HTTP flows (e.g. the watch loop) with `Test.createTestingModule` + `overrideProvider`; keep them green as modules grow.
- **Fixtures / helpers** — per-layer fixtures in that layer's `__tests__/fixtures/` (beside its specs); cross-cutting helpers in `src/__tests__/helpers/` (import via `@/__tests__/helpers/*`).
- **App-wide specs** — a spec that belongs to no single layer (e.g. `src/__tests__/di-wiring.spec.ts`, which loads `AppModule` to catch import cycles that strip DI metadata) lives directly in `src/__tests__/`, beside `helpers/`.

## What to Cover

- **Behaviour, not implementation** — and the error paths, not just the happy one.
- **One concern per `test`.** Several `expect`s are fine when they verify one behaviour.
- A new test must **fail against the unfixed code** — otherwise you don't know what it guards.
  **Verify it, never assume: delete the guard (or revert the fix), re-run, see red, restore.**
  Re-check that after refactoring the code it covers.
- **Every guard clause, cap and ordering rule is behaviour** and takes the same deletion check.
  Skipping it is how a dozen of them shipped into `modules/telegram/` deletable with a green suite.

## Don't Over-Mock

Globals wired through `APP_*` providers (`ValidationPipe`, `AllExceptionsFilter`, `ThrottlerGuard`, …) are picked up automatically by tests that import `AppModule`. **Don't re-register them** in `beforeAll` — it's drift waiting to happen.

In e2e, apply `configureApp(app)` from `src/app.setup.ts` after `createNestApplication()` so tests hit the same `/api/v1/...` routes as production (and k8s probes). Don't duplicate prefix/versioning setup inline.

For a unit with no injected dependencies, instantiate it directly with `new` — `Test.createTestingModule` earns its ceremony only once providers need wiring.

The global stubs in `src/__tests__/setup/` (Sentry, `undici` fetch) are deliberately generic so most specs need no setup. Bend one for a single case with `mockImplementationOnce` / `mockResolvedValueOnce` on its helper — **never `jest.mock()` the same module inside a spec**, which replaces the shared stub for that whole file and leaves the helpers reading nothing ([observability.md](observability.md)).

## Fixtures and Helpers

When the same fixture is rebuilt in 2+ specs, extract it. Reuse generic helpers globally; override only when a specific test needs different behaviour.

## Console Rules

Treat an unexpected `console.error` / `console.warn` as a failure: fix the root cause, don't
suppress. NOTE: nothing enforces this — no setup file fails a spec over console output, and the
app logs through pino rather than `console`, so accidental noise is silent. Making it mechanical
(the preference in [workflow.md](workflow.md#post-completion-checklist) § 8) is a real option,
not yet taken: it needs a per-spec allowance for the places that log on purpose. If a test genuinely needs to silence a known warning, scope the spy locally:

```typescript
jest.spyOn(console, 'error').mockImplementation(() => {});
```

## The Bot End to End

`npm run sim:bot -- <steps>` runs the whole app — handlers, database, live sites — against a fake
Telegram Bot API on localhost (`src/scripts/bot-sim.ts`): send text, `tap:<button>`,
`reply:<text>` to a prompt, `run` the daily watch, and every bot call is printed. Use it to check
a user-facing flow before handing it over, instead of asking the owner to tap through. What it
cannot show is the production server's view of the sites (IPs, proxy) — that stays the daily run's.
