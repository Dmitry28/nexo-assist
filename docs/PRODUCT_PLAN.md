# Product Plan — Listing Watch Bot

Roadmap: turning the `land-scraper` prototype into a multi-user service on the **nexo-assist**
skeleton (NestJS 12). The parsing logic is ported from land-scraper with refactoring. We grow it in
phases — from simple and local to distributed. How the product works — in
[PRODUCT.md](PRODUCT.md).

---

## 1. Principles

- In phases: from simple and local to complex and distributed.
- Best practices: Docker/k8s, secrets, observability (otel/prometheus/pino in the skeleton), DB
  migrations, tests for every adapter.
- Each phase: on entry we study it in detail and discuss the options; this document is only a
  high-level frame.

## 2. Decisions

| Topic                   | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Telegram UX (start)     | Personal chat, controlled by **buttons**, not `/add`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Telegram UX (later)     | Group + forum topics (one topic per subscription). Possibly a Mini App.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Notification events     | Currently **new**, **price** and **removed** (Phase 2.4); per-subscription choice — Phase 7.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Hosting                 | The app — **Hetzner** + self-managed **k3s** (Oracle Free ARM was not available: out of capacity). Scraping proxy — Oracle Always Free ($0). Details — [PRODUCT_TECH.md](PRODUCT_TECH.md).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Tracker for new sources | GitHub Issues → an LLM generates the adapter.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Repository              | `nexo-assist` (this repo is the product).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Bot transport           | Switchable: long-polling (now) → webhook — with horizontal scaling (later).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Postgres                | Locally — Docker; prod — managed **Supabase** (Neon turned out to be unavailable); later, for practice — our own Postgres in the cluster (on dev first).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ORM                     | TypeORM. Migrations are generated only; `synchronize: true` is forbidden in prod.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Git flow                | **Decided 2026-09-06: two branches — two roles.** `dev` is the integration branch: branch off `dev` → PR into `dev` → merge; nothing is deployed from it. `main` is **prod**: merging `dev → main` is the release, and a push to `main` triggers the deploy to the cluster. Between them — a **local run** of the built `dev` (`npm run dev:docker` or `db:up` + `start:dev`) **through a separate dev bot**: that is our "test environment", there is no separate stand yet (why two bots — [DEPLOY.md §4.3](DEPLOY.md)). `dev` stays the repository's **default branch**: work happens there, and GitHub shows the repository by it; the `latest` image tag is tied not to the default branch but to `main` (prod). Overrides the 2026-09-05 decision ("`main` is frozen until two environments exist"): promoting `dev → main` gives a gate before prod right now, requiring neither a second bot nor a second DB. |
| Dependency updates      | **Decided 2026-09-06: manually, Dependabot disabled** (`.github/dependabot.yml` removed; security updates and alerts are already off in the repository). Reason: on a single-developer repo the bot produced a stream of PRs that were handled by hand anyway, and it opened the majors (TypeScript 7, NestJS 12) red. We update ourselves when touching the code: `npm outdated` → minor/patch in one pass, majors in a separate PR.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Privacy                 | A separate policy is not needed: Telegram has a [Standard Privacy Policy for bots](https://telegram.org/privacy-tpa) that applies by default to a bot without its own — the Bot Developer ToS requirement is closed. It grants the right to deletion "on request", not via a bot command, so for the beta a line in `/help` about what we store is enough (it exists). We do not set up a separate contact (decided 2026-08-19) — the address arrives with the «Написать в поддержку» button (Phase 7), which is the channel; until then — by hand with one SQL statement; `/delete_me` and export — there too. Revisit with EU users (GDPR) or with a noticeable growth in data volume. Decided 2026-08-18.                                                                                                                                                                                                          |
| Cost                    | **Free tiers only.** We do not choose a paid solution even for convenience; if there is no free path — we discuss first, we do not subscribe. One exception has already been made: the Hetzner server (~€6.5/month), because no reliable free 24/7 option was found.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Repository visibility   | **Public.** Private turned out to be paid: measured — the images take **676 MB** of unique layers (24 versions; naive sum 4.5 GB), while the free quota for private packages is 500 MB of storage and 1 GB of traffic per month. The cluster pulls the image on every deploy (~100 MB), so the traffic lasts for ~10 deploys — we do more per day. For a public repo, storage, traffic and CI minutes are all free without a limit. Consequence: the rule "no addresses, tokens or identifiers in the repository" stays in force.                                                                                                                                                                                                                                                                                                                                                                                     |
| Image build in CI       | **Decided 2026-09-08: each architecture on its own runner, not under QEMU.** `build-image` is a matrix of two legs (`ubuntu-latest` / `ubuntu-24.04-arm`, ARM runners are free for public repos), each pushes the image by digest; `publish-image` stitches them into one multi-arch tag. Reason: under QEMU emulation the arm64 build cost ~2 min of tax on every run. Both legs run in parallel with `build-and-test`, publishing waits for green tests. Measurements and how the manifest list is built — [DEPLOY.md](DEPLOY.md) «Шаг 5a».                                                                                                                                                                                                                                                                                                                                                                         |
| One item or a list      | **Decided 2026-10-19 (owner): a link to a single item — we watch that item (price, removal), a link to a list — we watch the list, on any site.** Users add any sites, we write parsers for them, so the mechanism is common (`item` in the source definition), while each source has its own item-page parsing. While a source has none, an item link gets an honest answer rather than a silent subscription. Design and progress — Phase 7, "Favorites".                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Review before a PR      | `/logic-review` + `/review-code` **together**; both only report, fixes go in as a normal change. `/refine` **as a mandatory step before a PR was removed** — its role is played by § Whole-Change Pass and by re-running the review (step 6 of the checklist). The command itself is back and alive: its value is at the moment of running it — on demand and over any artifact (a draft, an instruction, a PR description), not only over code before a merge.                                                                                                                                                                                                                                                                                                                                                                                                                                                       |

## 3. Phases

### Beta release — what must be ready (current goal)

**All beta blockers are closed.** Russian interface (PR #83), the command menu and `/help`, the
admin `/check` in prod, a visible and removable pause in `/list` (PR #86), the "heartbeat", batch
delivery and our own DB backups. The last item was closed 2026-09-05: the backup provider has no
backups on the free tier (checked in the panel), so a nightly `pg_dump` from the cluster — see
[PRODUCT_TECH.md](PRODUCT_TECH.md).

Things found along the way but not blocking are in the backlog below or as a `TODO` in the code.

**In progress now (as of 2026-10-21)** — where to continue from:

0. ~~**[H] Watching a kufar-travel listing is broken by the site.**~~ **Fixed 2026-10-21:** since
   that day `travel.kufar.by/vi/<id>` answers 301 to `www.kufar.by/item/<id>` — the same listing
   page (`adView`, "Ad is not found" on a removed one), so `item.host: 'kufar.by'` lets the redirect
   through within the domain; links and subscriptions were not changed. The link
   `www.kufar.by/item/<id>` (which the user now sees after the redirect) is read by kufar as a
   listing.

1. **The 2026-10-21 run (06:00 UTC) has been read** — the first on all of the 2026-10-20 code: 43
   subscriptions in 22 min, **0 failures**, new items for 17. The log now names the ladder tier and
   the remaining credits:
   - Copart answered **for free** directly from Hetzner (`copart.com via plain`, 3 pages) — Imperva
     does not always let requests through; the paid tier remains as a reserve.
   - **ZenRows: 130 credits left** (bamper 8 pages, av.by 2, idriver 1 — ~125 per run); after that
     the geo pool goes to Scrape.do (990) and ScrapeOps (435) until the reset on 2026-11-03.
   - The main idriver photo is a 404 for 21 cards; not ours (Phase 5.6, "Photos by URL only").
   - Requests for new sites work in prod since 2026-10-21 (`request filed: true`, a comment in the
     test #209 — the owner closes it). They did not work because of a secret key with a dot —
     DEPLOY.md.
   - Refusal texts for an unknown site are politer and shorter (owner, #213).

2. **The 2026-10-20 run (06:00 UTC) has been read** — the first after the 2026-10-15…19 releases:
   43 subscriptions in 20 min, 1 failure; kufar without 429s and incomplete results, gsz fixed,
   av.by — through the free Belarusian proxy. Open, by importance:
   - **The owner's bid.cars subscription fails every day** (`UnsupportedSearchError`: mileage,
     engine volume and `start-code` filters that Copart/IAAI do not have). A new such subscription
     is rejected, while the daily run counted this as a failure — after 5 runs, "проверьте
     ссылку". Done 2026-10-20: the run immediately pauses such a subscription with a reason (and
     the kufar-travel hotel likewise). **Then — the owner's decision "all links must work for
     us":** mileage, engine volume and `start-code` are applied to the downloaded lots themselves
     (`auction-lot.ts`), the subscription works. IAAI was checked live (28 → 20 lots); the Copart
     fields (`egn`, `lcd`) — not yet: the home IP got an Imperva stub after the run before the
     release.
   - **idriver sends the whole model catalog** — dozens of parts a day (2026-10-20: 48 on the page,
     38 from yesterday). An idriver link does not narrow down to a part; the prototype filtered
     with the owner's hard-coded part list (`idriver-part-filter.ts`), and the filter was lost in
     the port. The solution — a common per-subscription word filter (Phase 7, "Post-filters"),
     done 2026-10-20: the owner sets their own parts on the idriver subscription.
   - idriver and bamper did not get through the free proxy from the server — ~10 paid ZenRows
     requests (~100 credits of 200 per day); for idriver "Page window overflowed".
   - **Copart/IAAI measured from the server 2026-10-20** (a probe from a pod): IAAI directly — an
     Imperva stub, through the Oracle proxy — works (switched to the proxy). **Copart is closed to
     all our IPs** (Hetzner and Oracle — an Imperva stub). The bid.cars fallback path now returns
     the lots of the auction that answered, instead of failing entirely. **Copart opened
     2026-10-20 (owner: "Copart via the paid tier"):** the ladder learned POST
     (`fetchProtected({ post })`), carried by ScrapingAnt and ScraperAPI without a browser (1–3 s;
     all four geo services were measured too). Lot fields measured: `egn` "2.0L 4", `lcd` "RUNS AND
     DRIVES" / "ENGINE START PROGRAM" / "ENHANCED VEHICLES". The owner's link live: 200 lots — 107
     Copart + 93 IAAI. IAAI is paged up to the window of 500. Copart in the credit budget — Phase
     5.7, "The paid fetch tier". **Free US proxies for Copart — added (owner: "that's already good", all free
     paths always come first):** 2 out of 200 got through (1%); the tier carries POST
     (`freeProxyCountry: 'us'`, the paid pool stays global) and remembers the successful proxy. The
     price — up to 20 s per page when unlucky. Every ladder request writes the tier to the log, and
     a paid one — the price and remaining credits (`scrapingant: … cost 1, left 8804`).
   - kufar daily-rental answers 429 right after a long crawl of its search (local check
     2026-10-20: a 17-page search, then a listing page — 429, a minute later — 200). Watching a
     daily-rental listing right after such a search will get a failure (not "removed") — tolerable
     until it is visible in a run.
3. Turn off the prototype (owner's decision) — why: Phase 5.6, "After all sources".
4. **Watching a single listing** (Phase 7, "Favorites"): kufar, realt, kufar daily-rental, rabota
   (2026-10-19); next — the other sites one by one.

### Phase 0 — Foundation, contracts, documentation

- Create `docs/PRODUCT.md` (created; keep it current).
- Describe `SourceAdapter`, `NormalizedListing`, the adapter registry — types and skeleton,
  without implementing sites.
- A fixtures approach for adapter tests (as in `land-scraper/__tests__`).

### Phase 1 — Local MVP (no DB) — **done (kufar)**

- A Telegram bot on long-polling (grammY).
- **kufar** adapter: fetch + parse `__NEXT_DATA__`, first page.
- Subscriptions and "seen" — in-memory; notifications only for "new", a digest with a cap.
- Baseline on the first subscription; "seen" is marked only after delivery.
- A daily cron (`WATCH_CRON`); a manual `/check` command (in prod — owner only).
- Moved to Phase 2: the realt adapter, incremental pagination (stop on seen).

### Phase 2 — Plugin architecture

Done in sub-steps:

- **2.1 — done:** `SourceAdapter` + `SourceRegistry`, kufar moved into the `sources/kufar/`
  adapter; the core (`WatchService`/scheduler) goes through the registry; the contract is lean for
  now (`id`/`matches`/`fetch`); unit tests for the adapter with fixtures.
- **2.2 — done:** the realt adapter (2nd source) + matching/registration.
- **2.3 — done:** pagination with a page limit (page-cap), newest-first.
  Stop-on-seen (early exit) is an optional optimization for later.
- **2.4 — URL normalization done:** `normalizeUrl` (host/www, drops volatile and `utm_*` params,
  sorts the rest, trailing slash) + a `normalizedUrl` column, a unique index
  `(userId, normalizedUrl)`, dedup in `add()`.
- **2.4 — price and removed done (2026-10-13).** We did not wait for a `listings`/price-history
  table: a price change needs only the last price, and it went in as a snapshot (`snapshot jsonb`)
  in the `seen_listings` row — per subscription, without a new table. A shared table and history
  are needed by fan-out and analytics (Phases 3/8) — we add them when their consumer appears. The
  price rule is from the prototype (`subscriptions/price-change.ts`): two currencies — both in the
  same direction by ≥ 2 %, one — ≥ 2 %; we compare numbers only (a salary "not specified → 1500"
  is not a price change); a vanished price is not a change (the page not showing it is more common
  than the seller removing it), an appeared one is a change. The snapshot is not written on
  subscribe (the baseline may not open the lots — the prices would be incomplete), the first poll
  fills it silently. More than half of the listings at once — not sellers, but a parser or site
  change: we remember silently, a warning goes to Sentry. A re-encountered listing is updated in
  full (the second rule below). Removed — only for a source with `reportsRemoved` (fixed price
  lists: ghb, prometr, gridom; not an auction archive and not a search — there leaving the page is
  not a sale) and only when `complete`, without `capped`, on a non-empty page; more than half of
  the list at once — we do not mark as removed, a warning (thresholds and why — at `isMass` in
  `watch.service.ts`). Rules from the prototype, the first paid for by an incident:
  - **"Dropped from results" ≠ "removed".** Marking as removed by absence is allowed only if the
    whole result list fit into the window (`complete` and the last page has no continuation). An
    empty or partial fetch never marks as removed: in the prototype Cloudflare returned 0 — and 45
    cars at once went into "removed".
  - **Update a re-encountered listing in full**, preserving the service fields. Otherwise seller
    edits and parser fixes never reach the storage.

### Phase 3 — DB and multi-user

Goal: replace in-memory with Postgres and move users into a separate entity.
Minimum: without `listings`/price-history and without dedup-by-URL — that is a separate step
later. Done in sub-steps.

**Phase decisions:**

- One `DATABASE_URL`. Locally — Docker; prod — managed Postgres through a pooled endpoint,
  SSL mandatory, account for dropped idle connections. At the time of the phase Neon was chosen; it
  did not open, prod moved to Supabase — see "Decisions".
- Generated migrations only; `synchronize: false` always. A separate
  `data-source.ts` for the CLI (we do not reuse `TypeOrmModule.forRootAsync`).
- `source` — `varchar`, not a PG enum (a new source must not require a type migration).
- UUID PK for `users`/`subscriptions` (already so); `seen_listings` — a composite PK
  `(subscription_id, external_id)` without a surrogate id (it is also the lookup index).
  Timestamps; `baselinedAt` nullable. FK — `ON DELETE CASCADE`.
- Tests: unit — a light in-memory repository fake (fast, no DB); e2e/integration —
  a real Postgres from docker-compose (a service in CI).

**3.1 — DB infra — done.** 3.1a: Postgres in `docker-compose.yml` (+ healthcheck)
and the `db:up/down/reset` scripts. 3.1b: dependencies (`@nestjs/typeorm typeorm pg`),
`DATABASE_URL` in env.validation + configuration + `.env.example`,
`TypeOrmModule.forRootAsync` (inject `AppConfig`, `autoLoadEntities`,
`synchronize:false`, SSL for non-local), a readiness probe `db.pingCheck`, a Postgres
service in CI. (A k8s Secret for `DATABASE_URL` — in Phase 5, deploy.)

**3.2 — Schema + first migration — done.** Entities `Subscription` (uuid PK,
`telegramUserId`, source, url, createdAt, `baselinedAt`) and `SeenListing` — composite
PK `(subscriptionId, externalId)` (also the "seen/not" lookup index), `seenAt`, FK
→ subscription `ON DELETE CASCADE`. `data-source.ts` (CLI) + the scripts
`migration:generate|run|revert|show` (ts-node/tsconfig-paths) + the first migration
`InitSchema`. `User` + the FK `subscription → user` + `forFeature` — in 3.3 (together with their
first consumer).

**3.3 — Moving services to the DB (async) — done.** `SubscriptionsService` via
`@InjectRepository` + `TypeOrmModule.forFeature`; methods became `async` → await in
`WatchService`, `telegram.handlers`, `watch.scheduler`. `getSeen` — a query over the run's
candidates (`external_id = ANY(ids)`), not loading the whole set. `baseline` (seed +
mark-baselined) — in one transaction (`seedBaseline`). Deleting a subscription cascades
`seen` (FK). Tests: the data layer → an integration test on a real Postgres (`test/`), unit tests
of `handlers`/`scheduler` — on mocks of collaborators. The key is still `telegramUserId`.

**3.3b — `User` table + profile — done.** The `User` entity (an account: `telegramId`
unique — the first identity; username, name, language; web auth later extends the same
row); `Subscription` → `user` (eager, FK `ON DELETE CASCADE`), `telegramUserId` removed.
A profile upsert on subscribe (`ctx.from` → `users`). Migration `AddUsers`. The outside key
stays the telegram-id (the service resolves it to a user). The profile is not read yet — we collect
it in advance (on subscribe `ctx.from` is there, later it cannot be recovered).

**3.4 — Cleaning `seen` by window — done.** The bot looks only at the freshest listings of a
search (`MAX_LISTINGS` = 150, Phase 5.5); everything that moved further it no longer requests —
so it cannot appear "new" either. So we store only the last `N` seen ids per
subscription (`MAX_SEEN_PER_SUBSCRIPTION=300`, twice the window), and delete the old ones by pruning
after every insert. The per-subscription table is bounded forever; only a kufar bump can resend
something old (backlog, "A bumped kufar listing…"). **Updated 2026-10-15:** window
500, memory 1000 (backlog, "More than 500 new per day…").

**3.5 — Limits / anti-abuse — done.** A max of subscriptions per user
(`MAX_SUBSCRIPTIONS_PER_USER=50`, checked in `add`) + a ban on duplicates by exact URL;
friendly messages in the bot (limit / «уже отслеживаешь»). Full uniqueness
of `(user_id, normalized_url)` + a DB constraint — with the URL normalization step (Phase 2.4).

**3.6 — In-run fetch cache — done** (`SharedFetches`, `watch.service.ts`): several subscriptions
to one search in one run → one fetch; came with the paid tier (Phase 5.7), where
every page costs credits.

**A separate step (later, outside Phase 3):** a shared `listings` table + **price history** — for
the "price dropped" triggers (Phase 7) and analytics (Phase 8). Removed/price events (2.4) did
without it — via a snapshot in `seen_listings`.

### Phase 4 — Scheduler resilience + observability

There is a base: `WatchScheduler.runDaily` already polls subscriptions with failure isolation and
digest delivery. We add resilience and observability in small steps.
Heavy infra (proxy budget, OTLP export, "raise the frequency") depends on a live
deploy — moves to Phase 5.

- **4.1 — Scrape pacing — done:** a pause `WATCH_MIN_DELAY_MS + random(WATCH_JITTER_MS)`
  between polls in `runDaily` (sequential, no knob for parallelism — we add it
  only when we hit a speed limit). No migrations.
- **4.2 — Subscription state + auto-pause on 403 — done:** a `pausedAt` column,
  the scheduler takes only active ones (`listActive`); Telegram `403` (blocked/deleted) →
  pause of the user's subscriptions (a write failure does not crash the run); `429` — by the
  `@grammyjs/auto-retry` plugin. Unpausing: re-sending the link revives the subscription
  (in `add()`) or the ▶️ button in /list.
- **4.3 — "Dead" link detection — done:** a `consecutiveFailures` counter (poll errors only,
  not "0 results" — otherwise false positives on narrow searches);
  N errors in a row (threshold 5) → notify the user «обнови ссылку» + auto-pause of the
  subscription; reset on success. Cleaning `seen` is already covered by pruning to
  `MAX_SEEN_PER_SUBSCRIPTION`.
- **4.4 — Product metrics — done:** Prometheus counters (`nexo_deliveries_total`,
  `nexo_poll_errors_total`, `nexo_subscriptions_paused_total`) + gauges (`nexo_users`,
  `nexo_active_subscriptions`) through the `WatchMetrics` facade; increments in the scheduler,
  a snapshot of totals once per run.
- **4.5 — Admin command `/stats` — done:** admin only (`ADMIN_TELEGRAM_ID`,
  otherwise silently ignored) — users / active / paused / last run (`WatchStatus`).
- **4.6 — Admin alerts — done:** a notification to the owner on every auto-pause
  (403 / dead link) with the reason; plus an alert if a source failed all polls in a
  run (≥3, so that one broken link does not raise a false alarm). Reuses the
  admin id (4.5). Exporting errors to OTLP — Phase 5.

### Phase 5 — Deploy — **done** (infrastructure details: [PRODUCT_TECH.md](PRODUCT_TECH.md))

The product runs 24/7 in prod. What was done (why so — [PRODUCT_TECH.md](PRODUCT_TECH.md),
how to bring it up — [DEPLOY.md](DEPLOY.md)):

- **Stack:** Hetzner CX23 + self-managed k3s (Oracle Always Free ARM was not available: out of
  capacity), managed Supabase (Neon did not open), a free egress proxy on Oracle, Kustomize,
  a multi-arch image in GHCR. ~€6.5/month, everything else $0.
- **Migrations on deploy** — by an initContainer before the bot starts (`migration:run:prod`; one
  `data-source.ts` works both under ts-node and in the container).
- **Secrets:** a k8s Secret (`npm run k8s:secrets`), the owner's copy is
  in KeePassXC. Encrypted secrets in git (SOPS+age) — below, "Remaining for the phase".
- **DB security:** TLS with certificate verification, a disabled public Data API and RLS
  on all tables — two independent barriers.
- **One Deployment:** a long-polling bot + an in-process scheduler (singleton, `Recreate`).
  A separate scrape CronJob and a webhook — only for horizontal scaling.
- **CI/CD:** a `dev → main` merge (release) → tests → image by sha → the `deploy` job rolls out the
  same commit over SSH with a key restricted to a single command.
- **Source-level proxy:** kufar goes through Oracle, realt — directly; a new source → one line in
  the adapter.
- **Errors reach the owner:** product events — to Telegram (Phase 4), any application error — to
  Sentry, with the user and tags (the reporter `telegram/report.ts`). Errors only, no tracing and
  profiling — the free-tier quota is not wasted.

**Remaining for the phase. Decided 2026-09-06: all of this waits for Phase 6** — it gives the user
an answer to an unfamiliar link, while what is left here are infrastructure improvements that
nobody but the owner notices. One exception — "raise the check frequency": that is notification
speed, and we do it before Phase 6.

- **Observability: split the admin and the alert recipient.** `ADMIN_TELEGRAM_ID` currently
  answers both for the `/stats` rights and for the alert address — a channel cannot be put there,
  `/stats` would break. Introduce `ALERT_CHAT_ID` (default = the admin): then moving alerts to a
  channel/group is a variable change, with no code edits. Relevant when someone besides the owner
  will be watching.
- **Cluster-level alerts.** Pod restarts and unavailability are seen neither by Sentry (it is about
  errors of a running application) nor by the "heartbeat" (it catches only complete death). A
  crashloop from which the pod still came up, we learn about by chance.
- **bid.cars for free and at scale** (owner 2026-10-15: a friend's company, tens to hundreds of
  subscriptions, free only). **Owner's decision 2026-10-20: a ceiling of ~50 different
  bid.cars/Copart searches for the whole bot** (the arithmetic — Phase 5.7, "The paid fetch tier"); expand
  (ScraperAPI into the budget, a paid plan) when we hit it. Measured: an ordinary headless
  browser is not the way — at home Cloudflare let the first search through and blocked the next
  four (403 "Just a moment…"); our own protection bypass (fingerprint spoofing, solving the
  check, residential IPs) we do not build — decided. **Measurement from our server 2026-10-16:**
  5 ordinary requests to the search page and to `/app/search/request` — all 403 "Just a moment…";
  an ordinary headless Chrome (a temporary pod, a Puppeteer image, waited for the check for 30 s)
  — 5 out of 5 also 403. From home the same day: an ordinary Chrome 0 of 5, rebrowser-puppeteer
  (patched, as in the prototype) 0 of 5; free proxies of the US and Europe (us, de, nl, fr, gb,
  pl) — 0 of 54. There is no free path **to bid.cars itself** (repeated 2026-10-19: the page,
  `/app/search/request`, SEO paths — 403). We do not build our own Cloudflare bypass. **Since
  2026-10-19** the bot first tries the page for free (a direct request, our proxy). If it opened —
  it reads it (an empty search is also a success). If it did not — Copart and IAAI by the same
  link parameters (make, model, years, type Automobile, auction, status Active). IAAI — Keyword
  make+model (Facets+empty FullSearch 2026-10-19 = 0 lots), the year — from the title; without
  make and model we do not call IAAI. status=All — a refusal (there is no archive). The fallback
  path's cards lead to the auction page, not to the closed bid.cars lot. The auctions do not
  filter mileage, engine volume and `start-code` — we apply them to the downloaded lots (a lot
  without the needed field does not pass, as on bid.cars; mileage — in miles). Any other unknown
  filter — a subscription refusal, the search is not substituted. The paid render was removed from
  the chain. The site has no "newest first" order; we take "auction later — higher". On the HTML
  path a lot below the 50th card is not visible; on the fallback — a window of 500 (the two auction
  houses' lots alternate — an IAAI lot, a Copart lot; more — `capped`). The risk — the sites' terms.
- **Copart** — POST `/public/lots/search-results`. From the link: `searchCriteria` (otherwise
  `query` / make / model). Window 500, sorted by auction date. Imperva answers with a stub to
  Hetzner and Oracle (2026-10-20) — POST through the ladder, the paid tier ScrapingAnt /
  ScraperAPI.
- **IAAI** — POST `/Search`. From the link: `Keyword`. Paged (`CurrentPage`) up to a window of 500.
  Hetzner — an Imperva stub, the Oracle proxy — 200 (2026-10-20): `useProxy`.
- **Backoff on a ban** (from Phase 4). The budget of the paid tiers already exists
  (`DAILY_CREDIT_BUDGET`).
- **Raise the check frequency** (once a day → more often) — notification speed is the main
  competitive field. At the same time revisit the "dead link" threshold: now 5 failures = 5 days.
- **dev/prod environments:** there is still **one** runtime environment — prod (deploy from
  `main`); `dev` we test locally. A full second environment (two namespaces + Kustomize overlays)
  requires a separate bot (one token = one poller) and a separate DB — hence the local run
  instead of a stand.
- **Later, for learning — Postgres in the cluster.** Prod sits on managed (Supabase), but
  for practice, bring up our own Postgres in k8s — **on the dev environment first** (we do not
  risk prod data): a Deployment + a **PVC** (persistent volume) + a Service + the password in a
  Secret; then, as the next level, the **CloudNativePG** operator (backups to object storage,
  PITR; HA/failover — on multi-node). An excellent stateful k8s lesson. The switch is reversible
  (`DATABASE_URL`), the code does not change.
- **The owner's secret storage — done 2026-09-06.** Before that, values lived only in the
  cluster: a rebuild or an erroneous `delete secret` → nothing to restore from. **KeePassXC** was
  chosen — a separate database file isolates project secrets from personal passwords, attachments
  accept a private SSH key, it is free and offline. The record's contents and restoring —
  [DEPLOY.md](DEPLOY.md) § «Где владелец хранит секреты». We decided not to enable syncing to
  iCloud (the rationale — in the tech backlog).
- **Later — secrets in git (SOPS + age).** Now secrets live **only in the cluster** and are
  created by a script (`deploy/secrets.sh`): rebuilt the cluster — restore by hand from the
  password manager. This is an inconvenience, not a loss (each secret is reissued in its own
  console), but the right way is to keep them **encrypted in git** next to the manifests: restore =
  `apply` from the repository, the change history is visible. The decryption key — in the password
  manager. ⚠️ The flip side: losing this key makes the encrypted data unreadable, so "harder" ≠
  "safer" automatically. Naturally combines with the GitOps step below.
- **Later, for learning — GitOps (ArgoCD / Flux).** Now the deploy is "pushed" from CI over SSH —
  for a single application that is justified. The next level: an operator **inside** the cluster
  pulls the desired state from git itself. What this gives: no inbound access at all (no CD keys),
  the cluster **fixes drift itself** (someone changed something by hand — it returns to git), git
  becomes the single source of truth with a ready audit and rollback. The price: one more service
  in the node's memory and more moving parts. **We do it for practice** — the natural moment: when
  dev/prod environments appear (Kustomize overlays) and/or a second service.

### Phase 5.5 — Sync with land-scraper: rich card — **closed 2026-10-06**

**What shipped:** the `Listing` contract gained coordinates, seller and `details` (labeled values
filled in by the adapter); both parsers fill them — kufar reads `ad_parameters` as human-readable
labels plus coordinates (order `[lon, lat]`, verified live), realt reads areas, year, floor count,
contact; the card renders all of this in one message with escaping and a truncation that never
cuts the price or the link; delivery sends photos as an album and a map pin, falling back to text
if the media is rejected; the first 30 listings go out as cards, the rest in the same run as a
compact list.

**Decided 2026-09-14: the phase was closed prematurely.** The comparison with the prototype was
made against a list drawn up at the start of the phase, not against the prototype itself, so
"done" means "done what we wrote down back then". A second pass is needed — through the `kufar`
and `telegram` modules in `~/dp/my/land-scraper` in order, field by field and message by message,
checked against what actually goes to the chat from us. Outcome of the pass: either the item is
closed or it becomes a task here. Until this pass is finished the phase is not considered closed.

**Pass done 2026-09-14.** The card and sending were ported correctly: fields, line order, the
1024/4096 limits, escaping, media group, map pin, fallback to text, "delivered → only then
marked". In three places we are stricter than the prototype and should not port it there: it pastes
titles into HTML without escaping (a single `<` and Telegram rejects the message), in the
no-token mode it reports a successful send and marks undelivered items as shown, and it has no
cross-page deduplication. Twelve items turned out to be missed; four were already in the backlog
(partial delivery, "200 and an empty list", the price-change rule, incomplete pagination), the
other eight are below. **State as of 2026-10-06:** of those eight, seven are closed, one was
withdrawn as mistaken (`size`). From the realt comparison (below) all are closed. The phase is
closed.

- ~~**The card does not say which search fired.**~~ **Closed 2026-09-22.** The header of the card
  and of the digest now carries a label: the source plus the path from the search link
  (`kufar · grodno/kupit/dom`). It is derived from the URL rather than set by a person: it works
  immediately, needs neither a DB field nor a dialog, and shows exactly what the user chose on the
  site themselves. Single-character path segments are dropped — `/l/` at kufar and the like tell
  the reader nothing, and such a rule needs no knowledge of a specific source. **Next step if the
  label turns out to be unclear:** let the user name a subscription by hand (Phase 7) — that is
  also the time to show it in `/list`.
- ~~**A month of silence is indistinguishable from a broken bot.**~~ **Closed 2026-10-06.** A user
  who has received nothing for `QUIET_REPORT_DAYS` (7) days gets one message «новых пока нет,
  слежу за: …» with the list of searches. **The counter is per user, not per subscription**,
  unlike the prototype: any delivery already proves the bot is alive, and per-subscription timers
  drift apart, so a person with ten searches would hear "nothing new" almost every day. Only
  searches polled successfully in this run go into the list — «нового нет» about a source that did
  not respond would be untrue; source health goes to the admin through its own channel. The mark
  is set by `WatchService.markDelivered` — every unsolicited delivery passes through it (both the
  daily run and `/check`; «Показать текущие» does not: there the person asked to look
  themselves), and the migration filled it with the current time: otherwise the very first run
  after the deploy would say «нового нет» even to those who got cards yesterday. There is no
  day-of-week binding — the run is daily, and the 7-day threshold itself gives "no more than once
  a week".
- ~~**The run scope is set by the user, not by us.**~~ **Withdrawn 2026-09-14 — the item was
  wrong.** Checked live on three categories and two cities: kufar **ignores** `size`, the page
  always returns 30 listings — with the parameter and without it. So a pasted link does not cut
  the scope, and `size=30` in the prototype's URL is the same default value, i.e. also a dud.
  Lesson: before porting a constant from the prototype, check that it affects anything at all.
- ~~**The alert about a down source repeats every run, and "source is back" never arrives.**~~
  **Closed 2026-09-22.** Now: one message on breakage, a reminder after `OUTAGE_REMINDER_RUNS` (7)
  runs, and a recovery line with the outage duration. Recovery is announced **only on a
  successful poll**, not on the absence of a verdict: the verdict requires three polls, so a
  source that has fewer subscriptions would drop out of the "down" list while still failing — and
  the owner would get a false «починилось» (caught in review). The state is kept in process
  memory: a restart will announce the current outage anew, and such an outage will not survive
  until the weekly reminder. The cost is accepted — a table for two numbers does not pay off; if
  deploys become frequent enough for this to turn into noise, we add a DB row.
- ~~**A stuck run blocks all the following ones forever.**~~ **Closed 2026-09-15.** A slot held
  longer than `POLL_STUCK_AFTER_MS` (6 hours) is taken over by the next contender, and the owner
  gets an alert — otherwise the only symptom is a bot that quietly stopped checking. The slot is
  released by key: our hangs are recoverable (see the backlog on `autoRetry`), and without the key
  a revived run would give away the slot of whoever replaced it — i.e. two runs would go in
  parallel. The prototype's threshold was 15 minutes; we cannot do that: one subscription costs up
  to ~3.5 minutes (pacing, five pages at a 30 s timeout, a minute of sending cards), so 15 minutes
  would cut a live run. Six hours is a ceiling, not a target: recompute when the number of
  subscriptions grows by an order of magnitude.
- ~~**An interrupted first fetch still counts as a taken baseline.**~~ **Closed 2026-09-16, but
  not the way the prototype suggested.** `fetch` now returns not only the listings but also a flag
  of whether the traversal was complete, and this also closes a long-standing `TODO [M]` in
  `paginate.ts`: a break on a late page was visible only in the logs, so a search could silently
  collapse to a single page. **We did not block writing the baseline** — the prototype does, but
  for us it would create a worse disease: a source that stably stumbles on the second page would
  never get the mark, and the subscription would send **nothing, ever**. The current cost of
  incompleteness is one burst of "new", and those are real listings the person has not seen,
  moreover capped by the digest ceiling. So incompleteness is now **loud** (warn + Sentry) rather
  than blocking, and is reported in one place — where the loading itself happens, not in every
  caller: all three suffer (the baseline undercounts, the check leaves unrenewed marks to be
  cleaned up, "show current" presents a part as the whole).
- ~~**Kufar sometimes sends numbers wrapped in a one-element array.**~~ **Closed 2026-09-14.**
  Measured: the wrapping is real (`floor: [11]`, `re_number_floors` — in 27 of 30 listings), but
  it touched only fields we did not read: `rooms`, `size`, `year_built` and the coordinates come
  as plain values. `asNumber` unwraps a one-element array; a longer one still does not count as a
  value.
- ~~**Long-term rental fields are not read.**~~ **Closed 2026-09-14.** The rental card got
  «Этаж», «Этажей», «Ремонт», «Мебель» and «Предоплата» — the last one was not in the prototype's
  list, but it is present in 19 of 30 listings and matters more to a renter than the year of
  construction. Along the way: for an unfurnished flat `false` arrives with the label `-`, so the
  dash was added to the list of placeholders that are not printed (this protects the dictionary
  fields of all sources).

**This pass closed only kufar and telegram** — that is how the phase was framed. The same
comparison, from the prototype to us and with a mandatory reference to our line of code, has to be
done for **realt**: its module in the prototype has lived longer than our adapter, and
`src/config/constants.ts` there records at least one measured discrepancy (`addressV2` overrides
the filter from the path — 1330 listings instead of 18). Then in the same order for the remaining
sources in Phase 5.6.

**The realt comparison was done 2026-09-14** (verified with live requests to realt.by, not only by
reading). Field transfer, pagination, prices, baseline and "notified → then saved" match; we have
escaping, the prototype does not. Four discrepancies were found, and two of them are our defects:

- ~~**realt has coordinates, and we write in a comment that it does not.**~~ **Closed
  2026-09-14.** The parser reads `location: [lon, lat]`, realt cards got a pin. Parsing the pair
  was extracted into the shared `asCoordinates` — a second consumer appeared, and the rule there
  is non-trivial: longitude first, `[0, 0]` is an unfilled field, not a point in the ocean.
- ~~**A silent `'sale'` fallback leads a person to someone else's list.**~~ **Closed 2026-09-14**
  (also closes the backlog item about `linkPath`). Measured: the right slug → 302 to the object
  page, a wrong one → 404, and `realt.by/sale/object/<code>/` → **301 to the search page**, i.e.
  «Подробнее» opened a foreign list while the listing was already marked as shown. Now the slug is
  taken from the search link, with `seoPayload.parentUrl` as the fallback, and if neither works,
  the poll fails honestly. The priority is exactly this because it was measured: on regional
  pages `parentUrl` equals `/` and cannot be trusted first.
- ~~**`addressV2` in the link causes a 302 and widens the search.**~~ **Closed 2026-10-06.**
  Re-measured: now **any** link with `addressV2` gets a 302 to something even wider — to
  `/belarus/<section>` or to `/` altogether, the target floats. We catch not the parameter but the
  symptom itself: for realt a redirect to a different path (other than an added `/`) is a
  `SearchRewrittenError`, and the path is compared with the original, not with the previous step.
  No subscription is created for such a link: the person is told that the site substituted the
  search and how to work around it. It is enabled per source (`pinPath`), not for all: kufar
  legitimately redirects `www.kufar.by/l/…` to `re.kufar.by/listings?…` — a different path, the
  same search. The error is a subclass of `SourceUnavailableError`, so in Sentry it is
  `kind: source`, not our defect. **Before the release:** check whether prod already has
  subscriptions created with `addressV2` — they will stop being polled and after 5 runs will go
  to pause with the generic «проверьте ссылку», and if there are three or more of them and no
  other realt subscriptions (`SOURCE_FAILURE_MIN_POLLS`), the admin will get a false «realt
  лежит», and the pause will stretch to 15 runs.
- ~~**Pagination arithmetic relies on luck.**~~ **Sorted out and closed 2026-10-06.** realt glues
  the first k pages into one: the first page returns 30, 60, 90, 120, 150 or 360 objects
  (measured on eight searches), and `?page=2` it serves as its own page k+1; a page past the end
  of the results comes back as the first one again. The formula `page × pageSize` mixed our number
  with their size and jumped past the end — now the adapter simply counts what was received
  (`received < totalCount`). **Along the way a bug was found that was already hitting users:** the
  window was limited by pages, not by listings, and a large realt search yielded up to 480
  listings per run against a memory of 300 seen ones — about 180 old listings came in every run
  as "new". Now `paginate` takes no more than `MAX_LISTINGS` = 150 of the freshest (as many as
  kufar always has), marks the excess as `capped`, and the overflow signal fires honestly. **The
  cost:** a search in which more than 150 listings appear per day (all of Belarus) sees only the
  freshest 150 — the same as kufar. Subscriptions that already fell into this loop will get up to
  150 "new" once after the deploy. Cutting by result order loses nothing new: measured, there is
  not a single listing newer than the window boundary beyond the 150th position — the "mess" in
  the results is old bumped listings at the top.

The realt results are richer than both parsers. Besides coordinates there are: `createdAt`
separately from `updatedAt` (we show `updatedAt` as a freshness sign), `priceChangeDate` and
`priceChangeDirection` — **realt itself reports that the price changed and in which direction**,
so for it the "both currencies moved" heuristic from Phase 2.4 is not needed at all — as well as
phones, agency versus private seller, price per m², wall material, heating, renovation condition,
the flat's floor. Take as needed, not everything at once.

The `apolloState` gap (backlog) **did not reproduce**: all three checked URL shapes returned a
non-empty `objects`. A concrete URL where it was observed is needed, otherwise there is nothing to
check the task with.

**What we deliberately did not take from the prototype:** on-disk snapshots, the feeds config, the
per-feed summary, the retry on 429 (we have `@grammyjs/auto-retry`), the 3.1 s pacing (it is for
channels, we have personal chats), pre-resolving kufar CDN redirects (in the prototype this is an
unimplemented TODO — instead we have the fallback to text and logging the error code). Price-change
detection with the rule "both currencies moved in the same direction by ≥2 %" was nevertheless
ported later (Phase 2.4, `subscriptions/price-change.ts`, without a `listings` table).

Decided 2026-09-06. In the prototype (`~/dp/my/land-scraper`) the behavior and UX are already
good, while with us a notification is three lines: title, price, link. We **parse the photos and
throw them away** (`kufar.parser.ts` fills `images`, the formatter does not read them), and we do
not parse coordinates at all. The task: go through the prototype and port everything that makes
sense, starting with **kufar** and the **telegram** module. We take behavior, not code: the code
there is weak in places, we have a different contract (`SourceAdapter` instead of a module per
source) and a different scale — many users instead of the owner's single channel.

- **Listing fields.** In the prototype's card: address, object type, area, plot area, rooms, year
  of construction, "amenities", seller, date — and **coordinates** from `ad_parameters`. Our
  `Listing` has only price, address, description, photos. We extend the contract and the kufar
  parser.
- **Photos.** `sendPhoto` for one, a media group for several, the caption on the first element,
  fallback to text on error. The photo caption limit is 1024 characters, not 4096.
- **Map point.** A separate `sendLocation` after the card; a pin failure does not count as a
  delivery failure — the listing itself has already gone out.
- **Sending resilience.** The media group → text fallback is done. The 3.1 s throttling and our
  own retry on 429 turned out not to be needed (see "What we deliberately did not take").

**Decided 2026-09-11: a card per listing, always — with photo and map.** The question was this:
the prototype has a single owner channel, so a separate message with photos per object is no
loss there, while we have a separate delivery per subscriber. The owner chose completeness: a
listing came in — send everything known about it. The volume constraint: a hundred cards is a
hundred messages and minutes of sending to one person, while the run goes over subscriptions
sequentially and holds the polling slot. **Done like this:** the first `CARDS_PER_DELIVERY` = 30
go out as cards, the rest in the same run as a compact list. The former ceiling of 100 and the
promise «…и ещё N — пришлю в следующую проверку» were removed: a deferred tail could slip past the
page window and be lost, so everything found goes out in the same run.

**How this is done generically** (otherwise every new plugin would have to be taught to render):
`Listing` has a typed core — title, link, price, address, date, images, coordinates — plus
`details`, a list of labeled values filled in by the adapter. It alone knows that it has «Участок
12 сот.» while a car would have «Пробег 120 000 км», and it sets the line order. The card renders
the core and the details as they are, knowing nothing about real estate, so a new source gets the
photo, the map and the full card for free. The price of the decision: the detail labels are
Russian text produced by the adapter, i.e. presentation leaks slightly into the sources layer
(take into account at the i18n step, see Phase 7). Numeric post-filters cannot be built on such
strings — they stay on the core (price, keywords), and a typed field will be added when a filter
is actually needed.

The order of steps was: contract and parsers → text card → photos and map point → delivery and
ceiling → tests, docs, PR — all done.

A pitfall recorded in the prototype: the kufar CDN (`rms.kufar.by`) returns a 302 to `rms8…`, and
Telegram handles this unpredictably in `sendMediaGroup` (`WEBPAGE_MEDIA_EMPTY`). The prototype
proposed resolving the redirect (HEAD) before sending — not taken (see above), we fall back to
text.

### Phase 5.6 — Port all sources from the prototype — **after 5.5**

Decided 2026-09-14. The prototype has 13 working source modules, we have two adapters. The logic
there is verified on live data — selectors, pagination, price normalization, fixtures — and there
is no point rewriting it from scratch: only the form changes for us, `SourceAdapter` instead of a
module per source.

**We port one at a time and completely.** A source counts as ported when it has an adapter under
the contract, fixtures and parser tests, a "prototype to us" comparison on the model of Phase 5.5,
and a record of its quirks (its `_DOC.md` in the prototype — not in the code, in the docs). We do
not take them in a batch: every source carries its own measured traps, and ten adapters written in
a row from a template are ten unverified guesses.

**`kufar-rent-long` is already ported** (2026-10-06): it is the same `re.kufar.by` and the same
format, our kufar adapter accepts such links, and the rental fields (floor, renovation, furniture,
prepayment) were added in Phase 5.5. The live comparison found one thing: "rooms" at kufar is a
dictionary code (`6` = «Студия», `5` = «5 и более»), we read the label; this also fixed the cards
of houses for sale. We do not take the prototype's "/ мес." appended to the price: a rental search
already says the price is monthly. `kufar-rent-flat` is a different matter: it is `travel.kufar.by`
(daily rental) with its own format — **ported 2026-10-06** as a separate `kufar-travel` adapter.
Previously the kufar adapter took such a link and saw an empty search — the subscription silently
sent nothing. The live comparison found traps the prototype fell into: the area is the `size`
field, while `area` is a district code; for hotels rooms/area/guests are placeholders 1/1/2; the
prototype sorted by rating, we use "newest first", otherwise the window does not see new ones;
promo hotels with an old date are inserted into the results (slots 2/8/14/20/26) — we drop hotels
older than the page's regular listings, otherwise the promo rotation would send an old hotel as
"new". Already saved travel subscriptions (with `source = kufar`) are moved to `kufar-travel` by
the `MoveTravelSubscriptions` migration with a silent baseline.

**Survey of the remaining 9 modules (2026-10-06, live requests)** — the "plain HTTP first" plan
did not match reality: only vacancies fit the "paste a search link" model together with a plain
request.

| Module                                   | What it is                                              | Plain HTTP                      | Fits "search link"              |
| ---------------------------------------- | ------------------------------------------------------- | ------------------------------- | ------------------------------- |
| `mosty-jobs` → gsz.gov.by, rabota.by     | vacancies, search with filters                          | yes                             | **yes** — gsz and rabota ported |
| `ghb`, `pogorany`, `townhouses`          | developers: one page / catalog API / crawl of complexes | yes                             | no — fixed                      |
| `land-auctions`                          | gcn.by (lots load in the browser) + grodnorik (PDF/DOC) | gcn — no, grodnorik — yes       | no — fixed                      |
| `bamper`, `av-by`, `idriver`, `bid-cars` | search for parts/cars                                   | no (Cloudflare, WAF, geo-block) | **yes** — ported (ladder, §5)   |

Hence the order: vacancies → a decision on the "watch a page" mode for the fixed ones → the "fetch
ladder" for the protected ones.

**`gsz` ported** (2026-10-06): HTML without embedded data, parsed with `node-html-parser`. Live
comparison: the id is a UUID from the title link, not from "Контакты"; the time is only «обновлено
N дней назад» — approximate; the salary is a range, which is why `Listing` gained `priceText`. The
prototype needed its own CA set (the server did not send the intermediate certificate), now the
chain is complete — if the gsz poll starts failing on TLS, that cause is the first suspect.
**2026-10-19:** the site changed the vacancy address (pattern and measurement — `DETAIL_PATH` in
`gsz.parser.ts`), the parser recognized no card at all, and the poll was failing with "no vacancy
cards" in Sentry since at least 2026-10-16 (earlier the pod logs do not reach).
A link is accepted only for the search itself (`/registration/vacancy-search`, a trailing slash
does not matter) — since 2026-10-07, before that a prefix was enough. A broad search (the whole
region) was updating faster than the 150-per-day window; the window is now 500 — overflow is still
possible there.

**`rabota` ported** (2026-10-06): hh puts the search as JSON in `<template
id="HH-Lux-InitialState">`. Without `order_by=publication_time` the results are by relevance; pages
start at 0, up to 100 per page (we pin it — a window of 2 requests); promo vacancies are marked
`@isAdv` — we drop those older than the regular ones on the page (the shared `withoutStalePromos`,
like the travel hotels); `search_session_id` and `hhtm*` are visit junk, not part of the search.
The salary is text with currency (`BYR` = rubles), "в час"/"за смену" and "до вычета налогов".
The prototype saw an anti-bot page from rabota.by on a plain request in prod — for us this is a
source error, not an empty search; whether a proxy from the server is needed has not been measured.

**A source registers itself** (2026-10-07): id, an example link and "what is on the site" — in its
definition; `SourceId`, the list of sites in /help and the contract test are assembled from the
`SOURCES` list — a new site = its folder + one line there. The duplicate check drops **the
parameters of its own source**, not the union of all: a key that is junk for one site may be a
filter for another. Saved links were recomputed by the `RenormalizeSubscriptionUrls` migration
(why without collisions — in it).

**Fixed pages, step 1 — `ghb` and `grodnorik` ported** (2026-10-07). The third kind of
definition — a single page with no paging. The subscription = a link to the page itself, **only
new items** arrive (price change and removal — step 3). The traps of the live comparison (link
kinds and duplicates at ghb, the full cost of offices in the price table, empty links and the
`OBR/` folder at grodnorik) — in the NOTE of the parsers. Next steps: 2 — pages with a drill-down,
3 — price changes/removal for all, 4 — the fetch ladder.

**Step 2a — `prometr` and `gridom` ported** (2026-10-07). Going inside turned out unnecessary: the
prometr complex page already contains the flats of all buildings (the prototype crawled every
building), and pogorany moved off the Tilda showcase (its data is stale) to the gridom.by widget
with open JSON — the subscription is to `gridom.by/<developer>`, flats on sale arrive — free and
shared ("shared"), without reserved and sold ones. The prometr trap is in the parser's NOTE.
**2b — gcn ported** (2026-10-08): the lot list is a separate request with a one-time key from the
page (shared `load`), the price is only on the lot page (shared `enrich`, 2 requests at a time).
No browser needed. All lots are opened on every poll (~27 requests per poll; on subscribe — not);
a lot whose page did not open will arrive on the next poll. "Open only new ones" — in the backlog.

**Step 3 — price change (all sources) and removal from sale (fixed price lists):** the decision
and rules — Phase 2.4; the ghb price — in the backlog.

**Step 4a — the fetch ladder and idriver** (2026-10-13). Measured from a home IP (Poland): all
four protected sites are closed to a plain request — av.by 468, bamper and bid.cars 403
Cloudflare, idriver 403 with a captcha (lets in only Belarusian IPs). **Through a free Belarusian
proxy** (the owner's idea; the public proxifly list, one of three was alive, and that one every
other time) idriver, av.by and bamper returned real pages, idriver even without a stub on the
script; bid.cars (American) did not. Hence the "free country proxies" tier before the paid ones;
the design — in `scraping/ladder.ts`, the limit — "The paid fetch tier" below. idriver was verified live
without keys: 50 listings through a free proxy in 8 s — but **in 1 attempt out of 4 within an
hour**: proxies live for minutes, the lists diverge (which is why there are two — proxifly and
geonode). The free tier saves credits when lucky; only keys give reliability. The owner's feeds
from the prototype (idriver, bamper ×8, av.by ×2, bid.cars) — ~150 credits per day in the worst
case, they fit. Step 4b — av.by, bamper, bid.cars.

**Ladder v3** (2026-10-15, the owner's keys; the figures are a snapshot of that date). From the
server (Hetzner) a direct request is closed everywhere in the same way: bid.cars and bamper 403
Cloudflare, av.by 468, idriver 403 — the ladder is needed in prod too. Free Belarusian proxies
(2 alive of ~8 in the lists): idriver 5/5, av.by 5/5, bamper — a real page, bid.cars — never. A
bug found: a proxy that failed one site was struck off for all, and after bid.cars idriver was
left without a proxy — now the failure is remembered per site. There are no other free lists with
Belarusian proxies (proxyscrape, free-proxy-list.net — 0). Paid: ZenRows and ScrapeOps opened
idriver (38 listings, 11–13 s); ScraperAPI (1000/month, no premium pool and no country selection
on the free plan) and ScrapingAnt (10000/month, no Belarus) opened bid.cars (50 lots, 13–14 s,
with rendering) — they are first for sites without a country and are not enabled for geo-sites.
**ScrapFly — the last tier** (the owner's request): its 1000 credits are one-off and already spent
(`quota_reached`, 429), so right now it is immediately deferred for a day; topping up the account
brings it back without a code change. The keys of Scrape.do (0 of 1000) and ZenRows (2885 of 5000)
are being spent by the still-running prototype.

**Step 4b — av.by, bamper, bid.cars ported** (2026-10-15; measured from a home IP with our
ladder). av.by and bamper — through a free Belarusian proxy (4–11 s) and through ZenRows without
rendering (10 credits each); bid.cars — only paid rendering (ScrapingAnt or ScraperAPI, 13–14 s
from the server; at home ScrapingAnt twice failed to fit its 30 s — ScraperAPI answered), the cards
are drawn by a script: an empty search draws a «ничего не найдено» block, a bare page — nothing.
The traps are in the parsers' NOTE: an empty av.by search is `adverts: null`; av.by can sort only
through its own API, there is no sort in the link — we read the first 25 "relevant" ones (like the
prototype), old paid "tops" are filtered out; bid.cars has no "newest first" order — the first 50
lots with the latest auctions; the bid is text, so as not to send "price changed" on every bid;
bid.cars photos Telegram does not fetch (prototype). A shared fix: av.by's `__NEXT_DATA__` tag
with an extra attribute — `parseNextData` looks for the start of the tag. Not ported from the
prototype: bid.cars sale prices (Ended/Archived pages) — not needed for "new".

**After all sources — the owner's subscriptions into the DB** (the owner's request 2026-10-07):
set up for the owner subscriptions to the same searches and pages the prototype was listening to,
so that the same things arrive. **Transfer (2026-10-15, after the release):** 43 of the
prototype's 50 addresses were set up for the owner by a one-off script in the prod pod (the owner
ran it; 42 added, one already existed): rows with an empty baseline — the first run will silently
write it, as after `MoveTravelSubscriptions`; the duplicate key was computed by our
`normalizeUrl`. The free addresses were preloaded with our code. Pogorany — `gridom.by/pogorany`
(the Tilda showcase is stale). Not transferred: joblab.by, e-rabota.by (Evroopt), mostycrb.by,
e-vacancy.by (fairs) — there are no sources, only gsz and rabota were ported; kufar vacancies for
Mosty — the prototype read their API (1 vacancy), the site's public page for Mosty is empty, kufar
vacancies were not checked by us; a separate ghb page «квартиры» — it is replaced by the price
list. The prototype **is still running** — it spends the same keys, and the daily credit budget
runs out earlier; turn it off (the owner's decision 2026-10-15).

Three constraints to be settled at the start of the phase, not along the way:

- **`SourceId`** — derived from the `SOURCES` list (2026-10-07, see above); in the DB `source` is
  a plain `varchar`, with no enum and no CHECK, so a new source needs no migration.
- **Not every source is real estate.** `mosty-jobs` is vacancies, `bamper` and `av-by` are cars.
  The card will already survive this (`details` is filled by the adapter, §Phase 5.5), but the
  bot's texts («Следить за этим поиском»), `/help` and the label dictionary will not. **Verified
  on gsz (2026-10-06):** the list of sites in /help is assembled from the sources, the card icon is
  📌 instead of 🏠, «с фото, если они есть», the salary as text (`priceText`). «Объявления» was
  kept — it reads fine for vacancies.
- **Photos by URL only.** Telegram cannot download a photo itself from some CDNs ("failed to get
  HTTP URL content") — always so at idriver, at bid.cars too (prototype); the same bytes are
  accepted as an upload. idriver additionally has a geo-block: 403 to any non-Belarusian IP, the
  page is behind a JS gate. **Decided 2026-10-19 for a single photo** (`photo-upload.ts`): a
  refusal by URL → the bot downloads the photo itself from the source's domain and uploads it as a
  file, otherwise a text card. **2026-10-25 — albums too:** at kufar the CDN answers with a 302 to
  a shard (`rms.kufar.by` → `rms2…`), and Telegram sometimes fails on it (`WEBPAGE_CURL_FAILED`,
  one photo of an album sank the whole card into text) — the upload follows a single redirect
  within the site, photos the site did not serve drop out. idriver serves the main photo
  (`leadPhoto`, there too the img77/img55 measurement and why fresh listings give 404 — they go
  out as text). Works from Hetzner (2026-10-20). bid.cars is not hooked up — TODO in
  `bid-cars.parser.ts`.

Porting each source is also its `_DOC.md` next to the module in the prototype: the reasons for the
decisions are there, not in the code.

### Phase 5.7 — Pick up the remainder from the prototype — **after 5.6**

Decided 2026-09-14. A full sweep of the prototype was done on 2026-09-11 (§5, "all 127 files
outside the source modules were reviewed"). Today it was repeated independently — without checking
§5 first — and what is recorded there held up: nothing was "recorded wrong". The remainder that §5
did not have is collected here. It is small, so we don't start a separate big phase: the items are
done the next time the relevant code is touched, except the ladder — it arrives with the first
protected source in 5.6.

- **An external fetch has three different outcomes, not one "failed":** the plan can't do this kind
  of request, the quota is exhausted, the bypass failed. Mixing them up is expensive: the
  prototype's ScraperAPI on the free plan answered 403 to **every** anti-bot request, and the chain
  kept re-asking it in every feed of every run. The cure is per-run memory: a tier that failed on
  plan or quota is not called again until the end of the run.
- **An intermittent failure is not a dead link.** For ZenRows, 422 is documented as a failed
  bypass: the same feed returned 422 four runs in a row, and on the fifth — 690 KB with the same
  parameters. Before moving to the next tier, give it a couple of retries with a pause, otherwise
  such sources will be written off as «обнови ссылку».
- **404 on the last page is the normal end of pagination, not a failure.** One prototype source has
  exactly five pages, and the sixth is always 404. For us any non-`ok` is a
  `SourceUnavailableError`, so the very first such source would start raising a false alarm every
  day. Needs a `NOTE` and a way for an adapter to declare this as expected.
- **Rules for HTML sources** (both of ours are still on `__NEXT_DATA__`, but 5.6 will change that):
  the parser anchor is the link path (`a[href*="/lot/"]`), not a CSS class, otherwise a markup
  rebrand breaks the adapter; and the class name also occurs **inside** `<style>`, so searching by
  the bare name yields phantom rows — split by the opening tag and pin it with a test.
- **`_DOC.md` next to the adapter** with a section "got 0 listings — check this". The prototype has
  five such files, and they pay off exactly at the moment of a breakage. Start them together with
  the first Phase 5.6 adapter, while there are few.
- **Cadence guard as a separate concept.** A single `WATCH_CRON` is not the right knob for a source
  with a request limit: the prototype has its own minimum interval for such a source (47 hours).
  Not needed now; knowing in advance is cheaper than learning from the bill.
- **Normalization for cross-source dedup**, if it gets that far: strip quotes, the trailing
  parenthesis and the legal form (`ООО`, `ЧУП`, …) — otherwise one listing on two platforms won't
  merge.
- **Losing `seen_listings` looks like a quiet market, not an incident.** In the prototype, snapshot
  file corruption re-baselined 34 feeds at once, and it was noticed after the fact. Our equivalent
  is `baselinedAt`: a subscription with an empty seen-set silently starts from a clean slate. At
  minimum we need an alert to the owner on a mass reset.
- **Test coverage threshold** (the prototype has branches 50 / lines 70 in `package.json`). We run
  `test:cov` in CI without a threshold. The owner decides whether we add one.

**Our proxy is the free tier of the ladder** (owner's decision 2026-10-07): plain request → our
proxy (`SCRAPE_PROXY_URL`, Oracle) → paid. Modest expectation: it is a datacenter IP in the EU, so
Cloudflare (bamper, bid.cars) and the WAF (av.by) will probably not let it through, and idriver
admits only Belarusian IPs — but the probe is free, and every site that passes through it saves
paid quota. Check from the server (the proxy is open only to it) before connecting the paid ones.

**The paid fetch tier is a decision with arithmetic.** We take the ladder mechanics, they are
useful and free: the order of tiers, the predicate "this is the right page, not a stub", the first
real error surfaced, a local browser as the second tier. But we add a paid provider **not in
reserve, but for a specific source** — because the numbers don't add up. **Refined 2026-10-05:**
the prototype has three live free providers, all renewed monthly: ZenRows (5000 credits, a
protected page costs 10 without rendering and 25 with rendering, i.e. ~500 or ~200 pages), Scrape.do
(1000, 10/25 — ~100 or ~40 pages) and ScrapeOps, added 2026-09-29 (1000, 10/25, only 200/404
responses are billed — a failed bypass is free). In total **~280–700 protected pages a month, 9–23
a day**, depending on whether the site needs rendering. One subscription run is up to 5 pages, so
this is a few subscriptions to protected sources per day, not a service for many users. That is why
the question "what do we do when the pages run out" is decided together with the first such source:
a limit on subscriptions to protected sources, or refusing them.
**Decided 2026-10-13 (step 4a):** a limit in credits, one rule for all — `DAILY_CREDIT_BUDGET` =
200 per day, exactly the free ZenRows + Scrape.do (6000 per month / 30); a subscription costs the
worst price of its poll — 10 credits, 25 with rendering (`paidPoll`), one request per poll.
ScrapeOps (another 1000) is not in the sum: it is a reserve for baselines and `/check`, which poll
on top of the daily run, and the last tier (2 min of its own retries — it gets time only when the
tiers before it failed quickly). Free Belarusian proxies (a tier before the paid ones) make the
real spend lower than the worst case. ScrapFly is a one-off reserve, outside the sum.
**Refined 2026-10-15 (bid.cars for the company, free only):** there are two budgets, by sets of
providers that do not overlap (`poolOf`): sites with a country — ZenRows, Scrape.do, ScrapeOps,
ScrapFly, budget 200 as above; sites without a country — only ScrapingAnt and ScraperAPI
(bid.cars has not been on the ladder since 2026-10-19 — Copart+IAAI, backlog "bid.cars for free and
at scale"), budget 300 = (10000 ScrapingAnt − ~1000 reserve for baselines and `/check`) / 30, a
page costs 10 credits with a browser (per the price list), **1 without a browser** (measured
2026-10-20, `ant-credits-cost` on a Copart POST; ScraperAPI — also 1, rendering ~21 of its 1000 —
a reserve outside the sum). A Copart and bid.cars poll costs 6 (`paidPoll`: 500 Copart lots = 6
pages because of repeats), i.e. ~50 different searches per bot. Previously bid.cars fell through
to ZenRows after them and spent someone else's budget; now ScrapingAnt gets the whole minute
instead of 30 s. Unique searches are counted, not subscriptions: a run downloads an identical
search once (`SharedFetches`) — subscribing to a search someone is already watching is free. The
per-run source summary also counts a search once, otherwise one dead search for three users would
read as a site outage.

From the same place, two measured flag traps, so we don't pay for them a second time: page
rendering is **not included** in the anti-bot plan and is billed separately — enabled together
with it, it moves every call from the 10-credit bucket to the 25-credit one (the prototype burned
almost a monthly plan for nothing this way); and conversely, after rendering an explicit pause is
needed — without it the source returned 254 KB and **zero** lots, with a ten-second pause — 764 KB
and 53 lots.

Operational lessons of the ladder — from the third pass of 2026-10-05 (file by file with a verdict
on each, all files of the prototype's working copy except `data/`, generated husky hooks, IDE
settings and the lock file, plus all its commits after 2026-09-10 — the prototype changed after the
previous sweeps). The earlier conclusions held up; the rest of what is new is spread across: 2.4,
3.4, 5.6, Phase 7, the backlog and §5. Take together with the ladder:

- **The paid tier — only in prod** (or a separate account for local). In the prototype dev and
  prod shared keys: the dev run on 28.09 burned ScrapFly, and on 29.09 prod failed on all feeds.
  **Owner's decision 2026-10-14:** locally the same keys — they have to be tested somehow; the
  rule — one-off checks, no active local subscriptions to protected sites (`.env.example`).
- **Tier timeout > its render + pause.** 30 s cut ZenRows off — and our `FETCH_TIMEOUT_MS`
  (`http.ts`) is exactly 30 s. ScrapeOps retries the target itself for up to 2 minutes — it needs a
  timeout ≥150 s and strictly one request at a time (429 = concurrency limit); that is 5 pages ≈
  12.5 min per subscription. The run watchdog `POLL_STUCK_AFTER_MS` (6 h, Phase 5.5) has been
  **recalculated**: the ladder is bounded by `LADDER_BUDGET_MS`, a protected site is read as one
  page — ~5 min per subscription, the threshold hits a live run at about 70 subscriptions (the
  arithmetic is at the constant itself, `watch.status.ts`).
- **We take the Scrape.do call price from the response** (`scrape.do-request-cost`): it enables the
  residential proxy and rendering itself where they are needed, and our own calculation is wrong.
- **ScrapingAnt can't do geo-Belarus** (`proxy_country=by`), and a geo-block (403 "request
  blocked" by IP) looks like a failed challenge — tell them apart by the response body.
- **After a challenge — a fixed pause, not `waitForSelector`:** a page reload destroys the
  context. A JSON API opened by a browser arrives inside `<pre>` with escaping — the second
  consumer of `decodeHtmlEntities` (§5).
- **A local browser in our runtime.** The image (`node:24-alpine`) has no browser: we need a system
  Chromium with its dependencies, `PUPPETEER_SKIP_DOWNLOAD=true` in CI and the build (otherwise
  every `npm ci` downloads Chrome), the Chromium flags `--no-sandbox`, `--disable-dev-shm-usage`
  and `--disable-blink-features=AutomationControlled`, lazy launch with re-creation of a crashed
  browser. The 512Mi pod limit is probably too small for a browser — **not measured**, measure
  before deploy. Record it in PRODUCT_TECH/DEPLOY together with the image change.
- **An operations section in DEPLOY.md** when a provider is connected: quota reset dates (ZenRows —
  the 3rd, Scrape.do — around the 16th), checking the balance (Scrape.do `/info`, ZenRows
  `/v1/subscriptions/self/details`) and a code table per provider — each has its own meaning: for
  ScrapeOps 401 — the quota ran out, 403 — a wrong key; for Scrape.do 401 "rejected the token"
  actually means "out of credits" (`/info` → `IsActive:false`); 423 for ScrapingAnt — the site
  detected it, not a quota.

### Phase 6 — Unsupported link → GitHub Issue → LLM adapter — **request done 2026-10-20**

Turns "we don't support this" into a request: before, an unfamiliar link was a dead end both for the
user and for us (we did not even learn what was asked for).

- **Done 2026-10-20 (owner's decision: "a link we can't handle arrived — an issue, I run the LLM,
  it adds the parser").** A link from an unknown site immediately, with no button and no questions,
  becomes a GitHub issue «Source request: <site>» with the `source-request` label
  (`SourceRequestsService`): one issue per site, later links as comments, up to 5 samples; no more
  than 10 new issues and 50 links per day (anyone can write to the bot); an issue closed by the
  owner = a refusal, the site is no longer requested. The user gets «передал заявку».
  **The link is published in full**, except the login/password in it and `#…`, and as code — so
  that `@name` does not ping people on GitHub (owner's decision: the LLM needs the search filters;
  the repository is public — the owner closes anything personal sent by accident by hand), **the
  requester is not** (neither id nor name: the repository is public — this cancels the
  "requester's telegram_id" from the original plan). Token — `GITHUB_ISSUES_TOKEN`, without it the
  link is only rejected.
- Tell a search link from a link to a specific listing. **Decided otherwise 2026-10-19 (owner):** a
  link to a listing is not an error but watching it (Phase 7, "Favorites"); the refusal «пришлите
  поиск» remains only for sites where this is not done yet.
- TODO: recognize "bare" domains without `http://` (currently — «пришлите ссылку»).
- **We tell the requester when the site is added** (2026-10-20): the link "who asked — which link"
  is stored by us in the DB (`source_requests`), not in the public issue; the daily run checks the
  links against the sources and writes «✅ Хорошая новость: теперь я умею следить за …» once, then
  deletes the request. Not tied to the issue number: a site counts as added when a source reads
  its link.

### Phase 7 — UX upgrades

- **A «Показать ещё» button for «Показать текущие»** — delivering the digest in batches itself is
  done (see `telegram.deliver.ts`), this button remains.
- **Manual check run for everyone (decided 2026-08-19).** Right now `/check` in prod is available
  only to the owner; make it a user command — "check my searches now", no more than once a day,
  no limit for the admin. It closes the main weakness: waiting until morning. What it needs:
  **decouple the poll from the handler** (grammY processes updates one by one, otherwise one user
  freezes the bot for everyone; **since Phase 5.5 it is no longer ~15 s but minutes**: `/check`
  sends up to 5 × (30 cards + a tail), each message with a one-second pause), **a
  `users.lastManualRunAt` column** (an in-memory limit would reset on every deploy), a command in
  the menu and in `/help` — and say honestly there that it **consumes** new listings (what is shown
  today will not arrive tomorrow). We keep the name `/check`, the menu label — «Проверить сейчас».
  Manual-run errors still do not go into the "dead link" counter. The shared poll slot already
  prevents two runs going at the same time.
- **Feedback:** a command/button «Написать в поддержку» and «Предложить идею» (the message goes to
  the owner / to the issue tracker); this is also the data-deletion channel (§ 2 "Privacy").
- Refine the baseline copy: «сейчас N (это база, не шлю); новые буду присылать».
- Choosing event types per subscription.
- Frequency per subscription: instant (~15–30 min) / daily digest; **quiet hours** (don't send at
  night).
- Post-filters per subscription: min/max price, keywords, "photo only"; **keywords done
  2026-10-20** (PRODUCT.md § Keyword filter; the trigger was idriver, whose link can't be narrowed
  to a detail) — together with the new `/list` (short names, the subscription menu). The rest —
  later; price triggers («цена ниже X / упала на N%»). Rules from the prototype: a listing without
  a value for the field **passes** the filter (a missed one costs more than an extra card);
  keywords are searched in the title, description and address; `\b` and `\w` in JS are ASCII-only,
  even with the `u` flag — for Cyrillic use explicit classes or a substring; source health is
  measured before the filter (backlog, "200 and an empty list").
- **One object — one card (duplicates across sources).** Our "seen" is per subscription, so a
  house listed on both kufar and realt arrives twice — and more often further on. In the prototype
  (`townhouses.service.ts`) the fingerprint is "area to 0.1 m² + price in a ~1000 bucket", and
  matching is **only across different sources**: within one feed identical layouts normally match
  in price and area, and collapsing them would hide real listings. The main caveat: dedup decides
  **what to send**, and never what to store. The key depends on the price, which sites recalculate
  on their own (realt: 185014 → 185491 with no edit), so an unstored "twin" would surface as new
  every day.
- "Favorites": watch a specific listing (price/removal); buttons on the notification card —
  «⭐ избранное» / «🙈 скрыть».
  **A link to a single listing — step 1 (kufar) done 2026-10-19** (behavior — PRODUCT.md
  § «Одно объявление»). Design: such a subscription is a "search" of one listing (`item` in the
  source definition), so the price goes through the existing Phase 2.4 rule; no column or
  migration, the link is stored in canonical form (`re.kufar.by/vi/<id>`). "Removed" — **only on
  the site's explicit word** (for kufar a 404 with "Ad is not found", measured 2026-10-19), never
  on a failure or emptiness: the prototype's rule "disappeared ≠ removed". After "removed" the
  subscription is paused. Not verified: whether a sold (not deleted) kufar listing goes to 404.
  **Step 2 — realt, done 2026-10-19.** A removed realt object answers with its own 404 page under
  any section (measured: of 40 old prototype objects 8 are removed, all 404, with the `archive`
  flag not a single one was found), so "removed" = realt 404. The price of the decision: a live
  object under a wrong section answers with the same 404, so renaming realt's sections would
  "remove" all its objects at once (a NOTE at `isGoneItem`); the section is stored in the canonical
  link. **Step 3 — the other sites, one by one** (the "One item or a list" decision, §2): 3a kufar
  daily rentals done 2026-10-19 — the object page is the same as kufar's (parsing and 404 are
  shared); a link to a hotel gets an honest refusal (`UnwatchableItemError`: a hotel page has no
  listing, the price depends on dates). Next gridom, gcn/prometr/gsz, iaai; protected ones (av.by,
  bamper, idriver, copart) — through the paid tiers, the owner's decision; grodnorik (no listing
  pages) and bid.cars (a bid, not a price) — we don't do them. ⭐ on the card — by the same
  mechanism.
  **3b rabota done 2026-10-19:** a closed vacancy stays on the site (200) with `status.archived`
  (11 of the prototype's 15 old vacancies), so page parsing can itself answer "removed" (`GONE` in
  the `item` contract); an unknown one — 404 with `errorCode: 404`. For watching, the salary also
  goes as a number, so that its change is a «💸»; in the card it is still text. The vacancy search
  does not do this — a salary change does not arrive in it (deliberately: we don't change the
  behavior of existing subscriptions in passing).
- Health indicator in `/list`: «проверено сегодня 09:00, новых: 2» on a subscription.
- Privacy: `/delete_me` (delete all of one's data) + subscription export.
- Currency preference BYN/USD per user.
- **Deep-links** (`t.me/bot?start=…`): a «Поделиться поиском» button (subscribe in 1 tap),
  referral tracking of users' sources; tie-in with channel posts.
- **Monthly confirmation**: one message with a list of subscriptions, «✅ Оставить все» /
  selectively; no reply for N days → auto-pause + one-button restore (saves scraping).
  Later — ask only the inactive ones.
- **Delivery target per subscription** (`deliveryTarget`): DM | own channel | group+topic (the bot
  admin creates a topic per subscription itself). The same mechanism — for curated channels.
- **Public curated channels** (owner): auto-posting a selection by a fixed link to a public channel
  (e.g. «Участки Гродно») → gaining subscribers → monetization through ads (Phase 9). In parallel
  with personal subscriptions.
- Telegram Mini App.
- **i18n / translations:** the bot's messages are translated into Russian for the beta audience
  (the strings live right in the code, `users.language` is already written on subscribe). **Plus,
  since Phase 5.5, part of the user-facing text is produced by adapters** — the card detail labels
  («Участок», «Год постройки») are set in `sources/*/`, because only the adapter knows the
  vocabulary of its vertical. This is a conscious price of the generic contract, but at this step
  it will have to be accounted for: user-facing strings do not live in one place. Next — profile
  language: gather the strings in one place, keys instead of literals, add English. A `NOTE` sits
  in `telegram.format.ts` above the `PROMPT` constant. Take into account here: specs are currently
  checked against the prose itself (~20 places in three files), so any wording change breaks tests,
  and a bulk replace across files has already once spoiled test names and number agreement. At this
  step the right order is — first move the strings into named constants and import them in the
  tests, then change the texts themselves. A key is not for every string but by reader (the io-proxy
  approach, `docs/services/translations/`): a human reads it and can react to it → a key;
  diagnostics, logs and text for machines stay English with no key — translating them would only
  take away our ability to search for a message by its text.

### Phase 8 — AI in chat

- NL queries over the user's data (statistics etc.) through tool-calling over the DB, current Claude
  models.
- Weekly summary as a retention hook: «по твоему поиску: N новых, медиана цены X,
  −3% за месяц» (based on price history).

### Phase 9 — Monetization

- Public channels → **1000+ subscribers → official Telegram Ads** (50% revenue share; real estate
  has CPM $12+) + selling posts/affiliate deals.
- Isolating the owner's channels: a limit of ~10 public usernames per account (Premium 20) → a
  separate "business" account as the owner, posts made by the bot; folders+archive+mute.
- Ads in notifications/digest, plans/limits.

### Phase 10 — Admin dashboard (React/Next.js)

A read-only admin panel for an overview of the whole service (not for users — for the
owner/operator). Depends only on Phase 3 (DB) + the HTTP API — can be pulled forward if needed.

- A separate Next.js/React application (in this repo, e.g. `apps/admin`, or a separate service) on
  top of a read API from the backend (NestJS controllers, protection — token/basic-auth, read-only
  at the start).
- Screens: users (profile, subscriptions, activity), subscriptions (URL, source, baseline/"dead"
  status, last run), runs/deliveries, scrape errors, product-metric charts (reuse Prometheus/OTel
  from Phase 4).
- Later: actions (pause/delete a subscription, retry a run, ban-abuse), viewing price
  history/snapshots, audit.

### Phase 11 — Repo description for the product (final)

- Final proofreading of the llm docs. `package.json`, the first README paragraph and the user
  section of the README are already about the product.

## 4. Cross-cutting tasks

- Keep `PRODUCT.md` and this plan up to date with changes.
- Tests for adapters (fixtures), e2e for bot flows.
- Secrets — through k8s Secrets / env, not in the repo.
- Anti-abuse: limits (subscriptions per user, no duplicates), URL validation, spam protection.
- Keep it free/cheap: look for free/cheap proxies; a ceiling on the scraping budget.
- Legality/ToS of scraping for a public service — be aware of the risks.

### Tech backlog

Deferred on purpose — do it the next time the relevant code is touched.

- **Full review 2026-10-21 — deferred [M/L].** Fixed in the same PR: silent empty parse of HTML
  sources (`cardListings`), e2e on a fresh database (migrations via glob), the jest pool, a link to
  a known site that is not a search no longer becomes a request, a startup failure now reaches
  Sentry (`abortOnError: false`). What remains:
  - **[M] «Следить» and «Показать текущие» hold up the update queue.** grammY's built-in polling
    handles updates one at a time, while baseline/current wait for a source crawl (up to 3–4 min)
    — all other users wait. Move the crawl out of the handler, or use `@grammyjs/runner` +
    `sequentialize` per chat (same as the `/check` item above).
  - Behavior [L]: a keyword matches inside a word («кот» → «скотч») although the hint promises
    «начало слова»; `http://` and `https://` of one search are two subscriptions (needs a
    re-normalization migration); when the request `upsert` fails the bot promises to notify but did
    not remember it; a quiet report can name a watch that this same run paused; ▶️ on a listing
    taken down before baseline sends «снято» every time; `revive()` does not reset `baselinedAt`,
    so a failed baseline after a repeat link will deliver the whole pause backlog; the
    `unsupportedSearchNotice` text is about bid.cars while the error is generic; run-only texts
    (`sourceAddedNotice`, `deadSubscriptionNotice`, `quietReport`) live in `bot/`.
  - Code [L]: object parameters for `fetchSearch`, `scrape`, `freeProxyRung`, `watchedItem`;
    unread response bodies in `http.ts`/`providers.ts` (`body.cancel()`); `finishPolling` without a
    key frees someone else's slot (make the key required); `ListHandlers.prompts` has no per-user
    cap — merge it with `PendingLinks` into one store with a TTL; `source-requests`: narrow
    `as Issue[]`.
  - Tests [L]: guards without a test — combinations of `protection`, `paidIds`, provider failures
    (`minMs`, empty/large/unreadable body, ScrapFly status), copart `criteriaOf`,
    `FACT_CHECK_MIN_LOTS`, the link cap / day rollover / expiry in `source-requests`, `findGone`
    branches, TTL and cleanup of filter prompts, the `/list` character budget; shared spec helpers
    (`press`, `blockedError`, typed mocks).
  - Structure [D]: shared JSON helpers from `next-data.ts` into `json.ts`; one options type and
    one fetch with `post` in `http.ts`; a shared `Rung` type; `deliveryOrigin(sub)` for the bot and
    the run.
  - Second pass [L/D]: `PaidRungsUnavailableError` in `/check` and on subscribe is reported as a
    bug for every subscription (the run collapses it into one alert); a test for a "hung" check in
    `/check`; fold the rejection branches in `onSubscribe` into one; bid.cars silently falls back
    to auctions with no log; `after()` (gcn) and `toListing()` (grodnorik) — same-shaped lines in a
    row; auction URLs are built only for the parser to take them apart right away (the Copart
    filter is in two places), an extra `limit` on `copartLots`, the `extractPage` wrapper in gsz;
    an untyped `undiciFetchMock` — hence the `as` in specs; `/${apiPrefix}/v${apiVersion}` in three
    places; flush-then-exit in `main.ts` (`reportAndExit`) and `telegram.service.ts` (see
    "The place of `report.ts`"); `as` in `bot-sim.ts`; tests for the `TELEGRAM_API_ROOT`/`SENTRY_ENABLED`
    guards; three identical digest loops in `notify-test.ts`; the dump size in DEPLOY and in the
    backup cronjob disagree — measure it.
  - Security [D]: the tunnel runs as root by default — a separate user only for the port forward
    would let us close root login.

- **Full review no. 2 2026-10-21 — deferred [M/L].** Fixed in the same PR: e2e ran locally as
  `development` (it started a real bot), a request's expiry was counted from the first ask, «115
  ноября» was read as a date, bid.cars swallowed a layout break of one auction and a shortage of
  paid keys, a search that returns 404 on subscribe was born dead, e2e could `TRUNCATE` a
  non-local database from `DATABASE_URL`. What remains:
  - **[M] kufar, kufar-travel and realt without `searchPath`:** the home page or a listing page
    (not `re.`) is accepted as a search and dies within 5 runs. Set a search-path template — after
    measuring the real paths, so as not to break live subscriptions.
  - Behavior [L]: `SearchRewrittenError` in the run is an ordinary failure (5 events and «перестал
    отвечать»), not an instant pause with `searchRewrittenNotice`; the dead-link notice says
    «Поиск» even for a single listing; deleting a subscription in the middle of a run with a filter
    gives an FK error reported as a polling bug; the price of a watched listing is written
    separately from baseline (not in one transaction); `pinPath` + `load` in one source silently
    drops `pinPath`.
  - Code [L/D]: `fact()` is repeated in `stockOf`, an extra `limit` on `copartLots`, `bound`/`range`
    — same-shaped lines in a row, the Copart lot id is read twice, "is there a year in the title"
    is in three places, lot labels (`VIN`, `Аукцион`…) are literals in three parsers, a `Listing`
    round-trip through JSON in the bid.cars fallback, seven identical `TODO [M]: no proxy` — one
    measurement task; in `subscriptions` — the seen-row mapping three times, `settle()` for two
    identical writes, `SourceRegistry.require()`; in the bot — one button-press reply helper, one
    "not found" line and one rejection block on subscribe (five copies now); `SourceRequest.createdAt`
    means "last ask" — rename it to `askedAt` with a migration.
  - Tests [L]: guards without a test — the `protection` and `paidIds` branches, the time bounds of
    the ladder, queue/limits/day rollover in `source-requests`, the `23505` race and
    `seedPastWindow`, 429 in `tellRequesters`, a failure of the `unwatchable` pause, the bid.cars
    proxy rung, copart `criteriaOf`, `FACT_CHECK_MIN_LOTS`; shared spec helpers (`nextDataPage`, a
    `wait` stub, `makeListing`).

- **Docs: duplicates and the log [L].** The `.md` audit of 2026-10-21 fixed wrong facts but did not
  rewrite history; duplicates between docs and closed backlog items were merged in a second pass on
  2026-10-21. What remains: the closed Phases 0–5.6 are history that could be collapsed into a
  couple of lines with a link to git. Not checked and not fixed: `migration:revert` and `psql`
  with the prod `DATABASE_URL` in DEPLOY (§ «Восстановление») may need
  `NODE_EXTRA_CA_CERTS` / `PGSSLROOTCERT` because of `sslmode=verify-full`.

- **ghb.by does not respond [M].** Since 2026-10-22 every run is a `SourceUnavailableError` (Sentry
  NODE-NESTJS-7): the TCP connection cannot be established either from prod (Hetzner) or from the
  owner's machine (checked 2026-10-25), DNS is alive. Either the site is down, or it admits only
  Belarusian IPs, like idriver. ghb has no `protection` — only a direct request. Step: check ghb
  through a Belarusian proxy; if it opens — give ghb a ladder like idriver's (`idriver.parser.ts`
  `PROTECTION`).

- **ghb price change [L].** Step 3a: the rule compares only numbers, while ghb's price is text
  «от–до руб./м²», so ghb price changes do not arrive. The prototype noticed them via a page hash.
  Option: the ghb parser also puts `priceByn` (the lower price per m²) — the rule starts working,
  the card does not change (text wins over the number).

- **`enrich` opens all items on every poll [L].** gcn (2026-10-08): ~25 lot pages per day per
  subscription. Tolerable with a daily poll of a short list; when a long list or frequent polling
  appears — open only the new ones (needs a set of already-seen items at load time).

- **Daily-rental price without «/ сутки» [L].** Review of Phase 5.6 step 2 (2026-10-06). The price
  is per night, but the card just says «250 BYN» (for monthly rent we deliberately do not write
  «/ мес.»). The site is already shown by host in the bot texts (`siteName`, 2026-10-07).

- **The search label does not distinguish two subscriptions on one path [M].** Raised by the label
  review (2026-09-22); at gsz all filters are in the query, so any two of its subscriptions look
  the same. The label is built from the link path, while the filters (price, area, type) live in
  the query string, which we deliberately discard — utm tails and other junk settle there too. So
  two searches on `grodno/kupit/dom` — one up to $60k, the other from $200k — get an identical
  header, which means exactly the most active users, for whom the label was made, get no answer.
  Cured by a subscription name set by hand (Phase 7); a cheap interim option — append one
  differing parameter when active subscriptions share a path.

- **A broken pagination block looks like the "last page" [M].** Found by the review of the
  completeness flag (2026-09-16). `complete` honestly catches a page **failure**, but if a source
  changes the markup of the pagination block itself, the link to the next page is simply not found
  — the crawl normally ends on the first page and reports completeness. This is exactly the "search
  silently collapsed to one page" scenario the flag was introduced for. A checkable signal: the
  page returned a full `pageSize` of listings and there is no next one — a real single-page search
  never looks like that.

- **Unlimited `autoRetry` is the root cause of hung runs [M].** Found by the watchdog review
  (2026-09-15), verified against the plugin code: `autoRetry()` is wired in without options, so the
  number of attempts and the delay are unbounded, and a network error (`HttpError`) spins in an
  **inner** loop that `maxRetryAttempts` does not limit at all — the pause grows up to an hour. So
  when `api.telegram.org` is unreachable, a send hangs for as long as it takes and then
  **comes back to life**. Two consequences: a run can hang for a long time but not forever (hence
  the slot is released by key — otherwise a resurrected run would give away someone else's slot),
  and it is cured not by the watchdog but by a bound on the retry itself. Careful: `rethrowHttpErrors`
  also affects long-polling, so it is a separate task with its own check.
- **A hang is noticed only by the next run [L].** The watchdog fires when trying to take the slot,
  not on a timer, and `WATCH_CRON` is daily by default. So a hang at 09:05 will be noticed at 09:00
  the next day: the silence shrank from "forever" to "up to a day", but not to six hours. We do
  not add an independent timer until this gets in the way.

- **A subscription with an unsupported link shape is born dead [M].** Found by the review of the
  realt link fix (2026-09-14). Previously such a link silently got the `sale` fallback and led the
  reader to someone else's search page; now polling fails honestly — but it fails on **every**
  run, is marked as a source failure (`report.ts`, `kind: 'source'`) and after five runs the user
  gets an auto-pause and the advice «проверьте ссылку» for a link they cannot fix. The right moment
  to refuse is the subscription: the person is there and can send another link. The mechanism
  already exists (`UnsupportedSearchError` — a refusal on subscribe, an immediate pause in the
  run): throw it. Also stop counting such a case
  against the source's health — realt is not down, this particular link is unusable.

From the end-to-end review of all of `src/` on **2026-09-14** (`/review-code` + `/logic-review` over
the whole codebase, not a diff; no `[H]`, each finding below was re-checked against the code):

- **A mass "taken down" among watched listings is invisible to the admin [L].** Review of step 2
  (2026-10-19). If a site changes its addresses (at realt a 404 is also returned for a live
  object under a wrong section), all its watched listings get «🚫 снято» and a pause in one run,
  while the "more than half at once" guard (`isMass`) works inside a single subscription, where
  there is one listing. Cured by a run summary: all of a source's watched listings "taken down" at
  once — an alert to the admin. Do it when watches become noticeably many.
- **The size threshold on the actually downloaded body is not covered by a test [M].** `fetchHtml`
  has two barriers: by the `Content-Length` header and by the length of the already received body.
  The test covers only the first, i.e. the weaker one — a site may not send the header at all, and
  then the second works. Removing the second check leaves the suite green. Do it together with the
  streaming size cap below — it is one place in the code.
- **`as` instead of narrowing: error code `23505` in `subscriptions.service.ts` [L].** (Ids without
  a key are already loud — `withIds` in `next-data.ts`; `pagination` in realt is narrowed — both
  closed.)
- **realt images go to Telegram without a host check [L].** For kufar a link from the source data
  is validated precisely because the source controls it; for realt it is not. The worst case
  today: a send refusal and a fallback to text.
- **The last card-truncation branch can produce an empty `<b></b>` [L].** The two branches above
  are guarded by a `room > 1` check, the last one is not (`listing-card.ts`). It takes a link that
  almost eats the limit; cosmetic, but contradicts the comment next to it.
- **Tests repeat limit numbers as literals [L].** `MAX_CHECK_SUBSCRIPTIONS` (not exported,
  `check.handlers.ts:37`) is written as a number in specs: raise the constant and the spec keeps
  checking the old value. The technique already exists in the repo (an export "for specs", like
  `MAX_PENDING_PER_USER`). Also `describe('notifyCard')` does not restore real timers.

From the port review **2026-09-14** (substantive fixes are already in, what is left here is
the remainder):

- **Three card-truncation steps are three copies of one arithmetic** (`listing-card.ts`):
  description, title, minimal block, and each recomputes `budget = block.length - (composed.length - limit)`
  with a rebuild. A loop over an ordered list of droppable blocks would collapse them, and a
  fourth block would then cost nothing. We are not doing it now: we have just fixed a bug in
  exactly this logic, and rewriting it in the same pass is a sure way to introduce the next one.
- **Partial delivery in the daily run tells the user nothing.** In `/check` it is reported, in the
  scheduled run only logged: the person sees «🆕 12/30» and silence. One line after the run would
  close it; deferred as a product decision, not tech debt.

Deferred major dependency versions — results of the update on **2026-11-28** (everything else
was raised to the latest versions, including NestJS 12, `@sentry/nestjs@11`, OpenTelemetry `0.301`,
`dotenv@18`, `@willsoto/nestjs-prometheus@7`; verified against the actual peer ranges and a full
run of the checks, not from memory). **NestJS 12 is ESM-only, but migrating the project to ESM was
not needed:** the CommonJS app loads it through Node 24's `require(esm)` (a production start with
`node dist/main` was verified), and Jest with the `--experimental-vm-modules` flag (see
[testing.md](llm/rules/testing.md)). `@nestjs/cli` and `@nestjs/schematics` were raised to `12`
on 2026-11-29 together with `engines.node >=24.15`: `@nestjs/cli@12` pulls in
`@angular-devkit/core@22` (Node `^24.15`), and with `engine-strict=true` in `.npmrc` `npm install`
fails on an older Node. Held back:

- **`cron` stays at `4.4.0` while latest is `4.4.2`.** `@nestjs/schedule` pins `cron` exactly
  (`6.1.3` and `12.0.4` — both `4.4.0`). A second copy at the root gives two incompatible
  `CronJob` types and `tsc` fails in `watch.scheduler.ts` (`addCronJob`). Raise it only together
  with `@nestjs/schedule`, once that itself moves to the new version.
- **TypeScript 7 — blocked by the toolchain, not by our code.** `ts-jest` holds a peer `<7`,
  `typescript-eslint` — `<6.1.0`. The only version accepted by all, including
  `@nestjs/schematics@12` (`>=6`), is `6.0.x`; that is what we moved to. TS 7 can be raised only
  after ts-jest and typescript-eslint ship support. Because of typescript-eslint's `<6.1.0` a caret
  would be wider than what is really supported, so `typescript` has the range `~6.0.3` (takes
  6.0.x patches, does not go to 6.1) and an entry in `PINNED_ALLOWLIST`
  (`scripts/lint/check-package-versions.js`) — the only exception to the "all dependencies via `^`"
  rule. Bring the caret back together with support in ts-jest and typescript-eslint.
- **`@types/node` stays on `^24` while latest is `26`.** The types must match the runtime, and the
  runtime is Node 24 (`.nvmrc`, `node:24-alpine` in the `Dockerfile`, `engines.node >=24.15`). On
  26 the compiler would start letting through calls to APIs that Node 24 does not have — the error
  would move from the build to prod. Raise it together with the base image, as one task.

Findings of the end-to-end review of all other project files (root configs, `.github/`,
`scripts/`, `k8s/`, `deploy/`, `test/`, `src/__tests__/`, docs) of **2026-09-09**:

- **`LICENSE` contradicts the decision to make the repository public.** The file says «proprietary
  and **confidential**» and forbids copying and distribution — yet the "public" visibility was
  chosen deliberately (§ Repository visibility above), and a public GitHub repository, by GitHub's
  own ToS, gives everyone the right to fork. "All rights reserved" on its own is consistent, but
  the word «confidential» for published code is simply wrong. **Owner's decision**: remove
  «confidential» and keep all-rights-reserved, or take a real license. This is a legal choice, not
  a review fix.
- ~~**`npm audit` in CI is set to `continue-on-error: true`.**~~ **Closed 2026-10-21:** all
  critical/high issues were fixed within version ranges (`npm audit fix`; the `overrides` on
  `multer` was removed — it downgraded the fixed `2.4.0` from `platform-express` to `2.3.0`), the
  step blocks on `high`. For the remainder see the closure below (2026-11-28).
- ~~**`overrides` in package.json — remove when upstream catches up [L].**~~ **Closed 2026-11-28:**
  `@nestjs/platform-express@12` and `@nestjs/swagger@12` now install `multer 2.5.0` and
  `js-yaml 5.5.0` themselves, both `overrides` were removed. `npm audit` is left with 21 moderate,
  no high: the `jest` chain and `gaxios`/`gcp-metadata` (transitively through
  `@opentelemetry/resource-detector-gcp`).
- **CI is slow although the work itself takes 1–2 minutes [M].** Found 2026-10-06. `build-and-test`
  takes ~1.2 min, the image build 1–2 min; everything else is waiting:
  1. **The GitHub runner queue.** On 2026-10-05 jobs on `ubuntu-latest` waited for a runner four
     times for 15 minutes each and were cancelled («The job was not acquired by Runner of type
     hosted»), each restart goes back into the queue. All we can influence is the number of jobs
     per run.
  2. **"Branch must be up to date" in the `dev` protection.** Every merge makes the other open PRs
     stale, and each of them reruns the whole CI — sequentially, through the same queue.
  3. **Extra jobs.** Three per PR (tests and two image builds), even for a one-`.md` edit. And for
     every merge into `dev` another run that publishes an image nobody deploys (deploy is only from
     `main`, and it builds its own image).

  What to do: (a) drop "branch freshness" from `dev`, keep it on `main` — the combination of two
  separately green PRs is still checked by the push run on `dev`, and prod is reached only through
  `main`; a repository setting, the owner's decision. (b) On PRs (only there: on `main`, without
  the image `publish-image` breaks, and the deploy with it) skip the image builds and e2e when only
  `*.md` changed: with a condition on the **steps**, not `paths-ignore` (then the required checks
  never arrive and the PR is blocked) and not `if:` on a matrix job (when skipped, it reports under
  the unexpanded name `build-image (${{ matrix.arch }})`, and the `build-image (amd64)` check
  hangs). (c) On push to `dev`, do not build or publish the image.

- **«Объявлений сейчас: N» is a window, not the search [L].** On subscribe and in «Показать
  текущие», N is how many the bot sees (at most 500), not how many are on the site (6589 for
  «квартиры, вся РБ»). It was like this before (480); write «500+» when the window overflows.
- **`ubuntu-latest` moves to Ubuntu 26 on 2026-10-19** (GitHub warning in the CI annotations).
  Watch the first run after that date closely; if it breaks, pin `ubuntu-24.04`, as already done
  for arm64. On 2026-10-19 the jobs were still running on `ubuntu-24.04` — the move is rolled out
  gradually.

Findings from the full review of `common/`, `config/`, `database/`, `health/`, `metrics/`
**2026-09-09**:

- **`DATABASE_URL` is the only critical variable without a production guard, and that is
  intended.** `TELEGRAM_BOT_TOKEN`, `ADMIN_TELEGRAM_ID`, `HEARTBEAT_URL` and `SCRAPE_PROXY_URL`
  have guards because their absence is **silent**: the app runs and just stops doing something.
  A missing `DATABASE_URL` is never silent — the default points to localhost, the migrations
  initContainer fails immediately, and the deploy rolls back. Checked and left as is on purpose,
  so that next time nobody adds a guard "for symmetry".
- **`@IsNumber()` where `@IsInt()` is meant** (`PORT`, `THROTTLE_*`, `WATCH_*_MS`): a fractional
  value passes validation. Harmless (`PORT=3000.5` makes `listen` fail, a fractional pause just
  works), but the schema says something other than what it means. Fix on the next touch of the
  file.

Findings from the full review of the bootstrap (`main.ts`, `app.module.ts`, `app.setup.ts`,
`sentry.ts`, `tracing.ts`) **2026-09-08**:

- **Swagger UI does not work — decide whether to fix or remove it.** By default `helmet()` sends
  `script-src 'self'` and `script-src-attr 'none'`, while `@nestjs/swagger` inserts its config in
  an **inline** `<script>` — the browser blocks it, and `/api/docs` opens blank everywhere it is
  enabled (dev and staging; off in prod). Verified against the actual helmet header and the
  template in `@nestjs/swagger`, not live. Two ways out, and it is a **product decision**:
  (a) narrow the CSP exception to a single route — we weaken a security header for a dev tool;
  (b) **remove Swagger entirely** — the app is a bot, its HTTP surface is exactly two health
  endpoints and metrics, and `addBearerAuth` documents authorization that does not exist. That
  drops a dependency and ~10 lines in `main.ts`. Leaning towards (b). The marker is in `main.ts`.
- ~~**Sentry has no `release`.**~~ **Closed:** the release is the image commit (`GIT_SHA` →
  `SENTRY_RELEASE` in `Dockerfile` → `src/sentry.ts`), see PRODUCT_TECH.md § "How we learn about
  errors".
- **`tracing.ts` installs its own `SIGTERM`/`SIGINT`** — registering a listener cancels the
  default process termination on a signal. The missing wait for `sdk.shutdown()` is already
  recorded below in the line «OTel: wait for flush in the shutdown hook»; this adds the second
  half of the same fix. Harmless for now: tracing is enabled only when
  `OTEL_EXPORTER_OTLP_ENDPOINT` is set (not set in prod), and Nest's shutdown hooks bring the
  process to a finish anyway.

Findings from the full review of the `telegram` module **2026-09-07**:

- **`npm test` crashes a worker roughly once in 7 runs.** Signature:
  `A jest worker process (pid=…) was terminated by another process: signal=SIGSEGV, exitCode=null`.
  A random spec crashes (`next-data.spec.ts` and `telegram.deliver.spec.ts` were seen), so the
  problem is in the worker pool, not in a test. The treacherous part is that **there are no failed
  tests**: the suite simply does not run, and the result looks like `Tests: 232 passed` — so a
  green run may mean a whole spec did not execute. **Workaround:** the pool is removed —
  `maxWorkers: 1` in `jest.config.js` (2026-10-21; before, `--runInBand` was set only in CI and
  pre-push, while `npm test` from `/verify-task-result` ran with the pool). A single-process run
  takes ~5 s. The cause itself was not investigated — it remains open.

- **Mutation testing — decide whether to adopt it.** The check "remove the guard, the tests must
  go red" currently rests on discipline alone (recorded in `testing.md`), and it has already
  failed us. Coverage thresholds are useless here: a guard line is executed by a happy-path test
  and counts as covered although no assert depends on it — every guard removed during the review
  would have passed a 100% gate. A text script in `scripts/lint/` will not help either: the
  question is semantic. Mechanically only Stryker catches it. Cost: one dev dependency, a config
  and a separate CI job (not in the common run); a per-module run is cheap — 223 tests run in
  1.5 s. Risk — a noisy first run, so start with `--incremental` on `modules/telegram`.

- **▶️ and re-sending a link behave differently.** ▶️ (`resume` → `revive`) writes only
  `{pausedAt: null, consecutiveFailures: 0}`: it does not touch `seen` or the baseline.
  Everything that appeared during the pause was not delivered, so it did not land in `seen` — and
  `check` hands it out on the nearest run: the whole pause backlog arrives. Re-sending the same
  URL goes through `add` → `revive`, and then the subscription handler takes the baseline again
  (`watch.baseline` → `seedBaseline`) — the same backlog is marked as seen and silently dropped.
  Result: two paths to the same action give opposite outcomes. We need one consistent semantics;
  which one is a **product decision**, not just a code fix (probably the ▶️ behavior: a pause
  must not mean losing everything that appeared in the meantime).
- **More than 500 new per day are still lost — but no longer silently.**
  **Clarified 2026-09-11:** delivery no longer defers anything (the cap of 100 and the
  announcement «пришлю в следующую проверку» were removed along with the move to cards), so
  there is no longer a promise we do not keep. The cause itself remains: a run looks only at the
  500 freshest listings (`MAX_LISTINGS`), and whatever appeared beyond this window between two
  runs we will never see. The cure is the same — stop-on-seen / lookback window (Phase 2.3 and
  §5). **Added 2026-10-05:** the prototype (idriver) has a cheap loss signal: the subscription has
  a baseline, the window hit the page ceiling, and none of the fetched listings has been seen —
  so the results were refreshed entirely and part of them went past us. **Signal done
  2026-10-06:** `paginate` returns `capped`, and `WatchService.check`, when `capped` and the
  overlap with seen is zero, writes a warn and a Sentry warning «Page window overflowed for
  <source>». Delivery does not change; the loss itself stays open until the cure above.
  **Window widened 2026-10-15** (owner: «все должно детектить новые… лучше 500, ко всем
  наблюдаемым»): `MAX_LISTINGS` 150 → 500, `MAX_PAGES` 5 → 20, memory
  `MAX_SEEN_PER_SUBSCRIPTION` 300 → 1000 (twice the window, as before). The cost is time, not
  money: 6 s pause between pages (measured 2026-10-16 on a 500 window: with a 1.5 s pause kufar
  answered 429 on the 5th page, with 3 s — on the 7th, with 6 s — never; about ten requests per
  minute), a full kufar window is 17 pages, about 2 minutes; a walk longer than 3 minutes does not
  start new pages (`capped`), so that the run does not hit `POLL_STUCK_AFTER_MS`. So that
  existing subscriptions do not get up to 350 old listings as "new" when the window widens, the
  migration sets `widenedFrom` = 150 on already running subscriptions, and the first check after
  it silently records everything below the old window (new ones arrive on top) — once. A
  permanent rule "unshown below the last seen is old" was rejected in review: a bumped listing at
  the top of the window would become a false anchor and silently swallow genuinely new ones.
  Protected sites (av.by, idriver, bamper) read one page — every next one is paid. bid.cars is
  not one of them since 2026-10-19 (backlog). Measured 2026-10-15 through free Belarusian proxies: the av.by
  make/model page `?page=2` returns the same 25 (only its API paginates further), idriver and
  bamper have no pager on the page, and free proxies failed already on the second request. So
  instead of pages — a signal: a protected-site page without a single seen listing is considered
  overflowed («Page window overflowed» in Sentry). If it starts firing — then a second page for
  that site. The user does not see the overflow (Sentry only) — say it with a line «новых больше 500
  за сутки — сузьте фильтр» [L].
- **The Sentry tag vocabulary is incomplete on "on-demand" paths.** **Partly closed 2026-09-08:**
  «Показать текущие» now reports through `reportCheck` with `op:'poll'` and `details` (id +
  source), like the daily run. Remaining: a polling error inside `/check` still goes out without
  `op` — its `catch` covers both `watch.poll` and the `ctx.reply` of the baseline branch, so a
  single tag for both cases would be inaccurate; the `try` needs to be narrowed around the poll
  itself. Also, a DB failure inside `onSubscribe` propagates outward and is classified by
  `bot.catch` as `action:'bot-update'` instead of `action:'subscribe'`.
- **Tests cover the happy path but not the guards.** About ten guards, ceilings and ordering
  rules can be deleted and `npm test` stays green. The most valuable of what is missing, by
  priority: (1) ~~the guard in `recordFailure` against a failure of the bookkeeping itself~~
  (closed 2026-09-08); (2) ~~`/check` polls at most 5 subscriptions~~ (closed 2026-09-08);
  (3) ~~eviction in the pending map~~ (closed 2026-09-08); (4) ~~`bot.catch` reports the unwrapped
  cause, not the grammY wrapper~~ (closed 2026-09-08); (5) digest batches fit within
  `MAX_MESSAGE_BUDGET_CHARS` (currently the specs check against 4096, so the whole reserve can be
  deleted and stay green) — **remaining**; (7) the `/list` character budget — in "Full review
  2026-10-21"; (8) the guard in `WatchScheduler.onModuleInit` against a missing token — the only
  test that calls it passes the token, so `|| !telegramBotToken` can be deleted unnoticed. The
  shape of the problem itself matters — it repeats: today a 403 from Telegram could be taken out
  from under Sentry and the whole run would stay green.

- **The character-budget invariant is hand-written in two places with different reserves.**
  `digest()` (header only) and `newListingsBatches` (a fixed 120); `/list`
  (`list.format.ts`) already counts the header and footer.
  The measured worst case today is 3515 of 4096, so it does not overflow, but the margin is
  accidental, not guaranteed. One shared helper would make the invariant provable.

Findings from the full review of the `telegram` module **2026-09-08** (second pass, after the
split into `bot/` and `watch/` and after PR #108):

- **The streak and the pause decision are read from a snapshot taken before the increment
  [L].** `pauseDead` works on rows loaded at the start of the run, while `revive` (▶️ or
  re-sending a link) resets `consecutiveFailures`. Pressing ▶️ during a run makes both the number
  in the alert and the verdict itself stale: a just-resumed subscription will be paused anyway at
  the end of that run, and now with a specifically wrong counter. Fixed by re-reading the row
  before pausing; not urgent — the window is minutes once a day.

Findings **2026-09-06**:

- **The source answers 200 with an empty list — we stay silent [M].** Found while studying the
  prototype (`common/source-health.service.ts`). Our "dead link" detection counts only polling
  **errors**: the site did not respond, returned 5xx, the parser threw. The case "the page came,
  the markup is intact, but there are zero listings" is not an error — and that is right for a
  narrow search, but it is exactly what a broken filter or a URL scheme change looks like. For the
  user this is indistinguishable from a quiet market, and for us from the norm. In the prototype
  this class of failure has been measured: four sources at once, three of which were silent for 3,
  4 and 12 days, and the fourth since the feature launched, and every time Telegram got «ничего
  нового». Its heuristic: count empty runs in a row, alert after the third and repeat no more
  often than once per seven runs, **and only if the source has ever returned data** (otherwise a
  new subscription screams on its first quiet day) — we already have that knowledge in
  `seen_listings` and `baselinedAt`. The cost is a counter column, i.e. a separate step, not a
  fix on the way. **Added 2026-10-05:** two refinements from the prototype. Count zeros per whole
  source, not per subscription: a narrow search is normally empty almost every day, and a
  "ever returned" flag at the subscription level would raise a false alarm. And count before the
  Phase 7 post-filters: an empty remainder after a filter is the norm, an empty page is a
  breakage.
- **A bumped kufar listing arrives as "new" again [M].** Found 2026-10-05. kufar sorts by
  `list_time`, which is the time of publication **or bump**. We store the last 1000 seen ids; a
  listing that went deeper than the window and was evicted from them will, after the seller bumps
  it, return to the top and go to the user once more. The prototype does not see this because it
  stores seen items by age (90–180 days). The cure is pruning by `seenAt` age instead of a counter
  or together with it. Before fixing, measure the frequency on live data: how often a bumped
  listing manages to fall out of the 1000 — not measured. A product fork nearby: whether to show a
  bump as an event.
- **Contract ("learning") tests of adapters against the live source.** Right now a change in
  markup or API at kufar/realt surfaces only in prod: the run fails, the admin gets an alert,
  users get no notifications that day. The idea is from `~/dp/enneo/enneo/ops-fe`
  (`/run-learning-tests`) and io-proxy (`__tests__/learning/`): a separate suite that goes to the
  real source and compares the shape of the response with a recorded one — the contract breaks in
  a test, not for the user. Not in the common CI run (network, flakiness) — a separate command and
  on a schedule. The price is reviewing the diff on every harmless markup change; do it when there
  are more than two sources.
- **Run orchestration lives in the `telegram` module.** `watch.scheduler.ts` (the daily cron),
  `watch.status.ts` (the shared poll slot) and `watch.pacing.ts` sit in
  `src/modules/telegram/watch/` not by meaning, but because that is how the DI dependency cycle
  was untangled: `WatchScheduler` depends on `TelegramService`, which depends on
  `TelegramHandlers`, which needs the poll slot. The right shape is a separate `modules/watch`,
  with `TelegramService` exported from `TelegramModule` as the delivery transport. It does not
  affect behavior, so it is not urgent: do it when a second delivery channel (email/web push) or a
  second scheduled run appears — that is when the current shape starts to get in the way.

Findings of the check **2026-08-18**:

- **A missed daily run is not replayed.** If `/check` holds the slot at cron time, the run is
  cancelled — a day without notifications for everyone, and there is nothing to bring it back
  (`/check` looks only at its own subscriptions). The choice "give up and alert" rests on the
  window being tiny: the slot is taken only by those who write `seen` (the run itself and
  `/check`, which in prod is only the owner's). **Clarified 2026-09-07:** the «Показать текущие»
  button goes to the source live, but did not interact with the slot at all. The obvious fix —
  close it with the same slot, i.e. _take_ it — would break that premise: `runDaily` cancels the
  run when the slot is busy, so any user could cancel the shared run with one press. So the
  button only _peeks_ at the slot. The rule is now explicit — the slot is held exclusively by
  polls that write `seen`; any new reading path must peek. A cheap safeguard — one retry after a
  minute. Decide when the cron becomes more frequent than daily.
- **`/help` promises "once a day" although the frequency is configurable.** `WATCH_CRON` is a
  variable; the day a run becomes more frequent, the text becomes a lie. Substituting the
  schedule into the text is not worth it yet (a cron does not translate into a human-readable
  form in one line) — fix together with raising the frequency.
- **The test "all menu commands are in the help" cannot fail.** The help itself is built from
  `BOT_COMMANDS`, so the check reproduces its own expectation. It guards only a future
  hardcoded list. Replace with a check of the rendered string on the next touch.
- **The "heartbeat" confirms only a live process.** If long-polling or the daily run stop while
  the HTTP server stays alive, the watchdog stays calm. `PRODUCT_TECH.md` describes this honestly
  ("The whole application died"), but the gap exists. Closed by a second check with a daily period,
  which the run itself pings — do it together with raising the check frequency.
- **`import-x/no-cycle` does not work.** It is silent on both a real cycle and a trivial
  two-file one in an isolated config — the cause is the eslint 10 / eslint-plugin-import-x
  combination, not our settings. The rule is kept (it will work after a plugin bump); meanwhile
  its role is performed by `src/__tests__/di-wiring.spec.ts` — the incident itself is analyzed
  there. Sort out on the next update of the linter dependencies.
- **"On-demand" polling has no rate limit.** The «Показать текущие» button now respects the slot
  (closed 2026-09-07), but neither it nor the baseline on subscribe has a counter or pauses: as
  many times as a person pressed, that many requests went to the source. The only limiter is the
  speed of a finger. We need per-user throttling; do it together with the «Показать ещё» button
  (Phase 7).
- **Sentry does not catch everything that gets muted.** `notifyAdmin`, the dead-link notice and
  «Admin alert failed» are logged with `logger.warn` and do not go outward. If the owner stops
  receiving alerts, he will learn about it only from the silence — that is, never.

Earlier findings (review 2026-07):

- **realt: pages with `apolloState`.** Live, some search URLs are rendered by
  `pageProps.apolloState` without `objects` — the parser sees them as empty. Find out which URLs
  respond this way and support that shape (or move to the realt API).
- **`fetchHtml`: streaming size cap.** A chunked response without `Content-Length` is currently
  buffered entirely before the limit check; read it as a stream with an early abort.
- **`listActive()` pulls all active subscriptions at once [L].** Plus an eager `user` join on
  each. At 50 subscriptions per user this is megabytes in memory on tens of thousands of
  subscriptions — far away for now, but fixed with a cursor/batches when the run starts to hit
  memory limits.
- **`markSeen`+`pruneSeen` in one transaction** (like `seedBaseline`) — currently on the base
  manager; a failure between the insert and the prune leaves the table unpruned until the next
  call (self-heals, but inconsistent with the sibling method).
- **Flaky e2e: `getSeen refreshes seenAt` [M].** One failure was observed out of four runs in a
  row (2026-09-06, locally): `after` turned out to be 44 ms **earlier** than `before`
  (`test/watch.e2e-spec.ts`, test `getSeen refreshes seenAt…`). What is already ruled out by
  measurement, not by guess: it is not a regression from the changes (three following runs are
  green, the `getSeen`/`markSeen` logic did not change) and not a clock drift —
  Postgres `clock_timestamp()` against the host gives ±2 ms across five measurements. The
  suspicion remains a mix of time sources: a row is inserted without `seenAt` (the column has
  `DEFAULT now()`, see `InitSchema`), and updated with the JS value `new Date()` from `getSeen`.
  A direct probe ran into the foreign key (a real subscription is needed), so the mechanism is
  not confirmed — fixing blindly is not allowed ([debugging.md](llm/rules/debugging.md) § Iron
  Law). Important: mixing time sources is a property of **production**, not only of the test.
  The insert takes `DEFAULT now()` (DB clock), while `getSeen` writes `new Date()` (app clock),
  so the "keep the N newest" ordering in prune compares readings of two clocks on live data too.
  With a noticeable divergence prune may delete a row that is still in the window, and the
  listing will go out again as new. Until fixed, the test is left as is — without skip and
  without tolerance, i.e. it may turn CI red.
  Next step: reproduce in a loop with a real subscription and write `seenAt` from one time
  source (`now()` on the DB side in both paths).
- **`WATCH_CRON`: real cron validation** in the env schema (currently only "5 fields"; garbage
  breaks boot later, in the CronJob constructor).
- **e2e for the throttler (429).**
- **CI:** a coverage threshold; a smoke test of the built Docker image (`docker run` +
  health-check); pinning the `node`/`postgres` base images (we update by hand — Dependabot is
  off); pinning GitHub Actions by commit SHA instead of a major tag (`@v7`, `@v3`) — a tag is
  movable, and the `build` job pushes the image with registry rights.
- **OTel:** wait for flush in the shutdown hook (currently `void sdk.shutdown()`).
- **OTel tracing on Nest 12: Nest-layer spans are gone [L].** Checked 2026-11-29 (locally, an
  OTLP collector stub): HTTP, Express router, `pg`, `net`/`dns` spans flow, but there are no
  controller and handler spans (`@opentelemetry/instrumentation-nestjs-core`) — its range is
  `@nestjs/core >=4 <12` (`0.72.1`), it does not patch Nest 12. Tracing is off by default, so
  left as is. Come back when an instrumentation version with Nest 12 support is released. Sentry
  is not affected.
- **`onModuleInit` order changed in Nest 12 (2026-11-28).** Before, hooks of one module ran in
  parallel; now they run by dependency levels (dependencies before dependents), and
  `onModuleDestroy` in reverse order. Safe for us: `WatchScheduler` depends on `TelegramService`,
  and the bot now starts before the cron is registered.
- **The comparison base is hardcoded as `dev`.** The review and check commands compare with
  `origin/dev`, but one PR in the project goes to `main` — the `dev → main` promotion. On the
  `dev` branch such a comparison gives an empty diff, so all four commands would silently report
  "no changes". Set the base as "the branch this PR goes to", defined once in
  `github.md § Branch Flow`.
- **Finish the runbook for moving to a new host.** The «Переезд» section does not say that
  `setup-server.sh` must not be run from `$REPO_DIR` itself — its force-checkout would rewrite the
  file that bash is reading. For now this lives only in a comment in the script.
- **The one-time `db-ca` transition.** On the current cluster the ConfigMap was created by hand;
  the first `apply -k` takes it over and overwrites it, and the mounted certificate is picked up
  only on a pod restart. The content matches byte for byte, so nothing needs to be done — but the
  fact of the transition is not described anywhere.
- **GitHub environments exist but are unused.** `development` and `production` exist without
  protection rules and without branch binding; each holds a copy of `SCRAPER_API_KEY` (the code
  reads it from the k8s Secret, not from here). Decide: if the key is live, it is dangling access
  (nobody uses it, nobody watches it) — delete or put to use. Environments are also a way to
  strengthen the gate before a prod deploy: the gate itself now exists (prod ships only from
  `main`, the `dev → main` merge is manual), but binding the `deploy` job to the `production`
  environment with a "required reviewer" rule and a branch restriction would add a second pair of
  eyes and protection against an accidental push to `main`. CD secrets do not need to be moved for
  this: a job with `environment:` sees both repository and environment secrets; the environment
  overrides only on a name match.
- **The place of `report.ts` [M].** It lives in `modules/telegram/` but imports
  `SourceUnavailableError` from `modules/sources/`. A second consumer already exists — move it to
  a shared layer (together with `modules/watch`, below). The move closes: 5xx from
  `AllExceptionsFilter` without the `kind` tag (`common/` cannot import `modules/`); two identical
  reporters, `CheckHandlers.reportCheck` and `WatchScheduler.report`; a bare
  `Sentry.captureException` in `source-requests`. `SENTRY_FLUSH_MS` in `sentry.ts` was tried
  2026-09-09 and rolled back: `import-x/order` requires moving `./sentry` below
  `./config/configuration`, while it must load first.
- **ConfigMap via `configMapGenerator`.** Currently the ConfigMap has a fixed name, so `apply -k`
  edits it in place, and the deploy auto-rollback (`rollout undo`) does not restore the config —
  only the pod template rolls back. With `configMapGenerator` the name carries a hash of the
  content, the config version travels inside the pod template and rolls back with it.
- **The health path is hardcoded in two files.** `/api/v1/health/{live,ready}` is written in the
  image's `HEALTHCHECK` (`Dockerfile`) and in three probes of `k8s/deployment.yaml`, while it is
  actually assembled from `API_PREFIX`/`API_VERSION` in the ConfigMap. Desync → the probes knock
  on a 404, k8s considers a live pod dead and restarts it in a loop. Currently held up by warning
  comments. (`docker-compose.yml` does not duplicate the path — it inherits the image's
  `HEALTHCHECK`.)
- **The password database copy lives only on the owner's laptop.** The lowest priority in the
  list. Secrets and the SSH key are duplicated in KeePassXC (the entry's contents —
  [DEPLOY.md](DEPLOY.md) § «Где владелец хранит секреты»), but the `.kdbx` itself sits next to the
  originals, so the "laptop drowned" scenario is not covered. **Decided 2026-09-06: leave it as
  is** — six of the seven values are revocable by the table inside the entry itself, the recovery
  cost is an evening of fiddling, not the loss of the project. Closed by moving the `.kdbx` to a
  synced folder (iCloud): the file is encrypted with a master password, the provider sees only
  ciphertext.

## 5. From land-scraper: what to take / keep in mind

The reference lives locally: `~/dp/my/land-scraper`. It holds **13 working source modules** in
`src/modules/` (kufar ×3, realt, av-by, bamper, bid-cars, ghb, idriver, land-auctions, mosty-jobs,
pogorany, townhouses) — selectors, pagination, price normalization, fixtures. Every new adapter here
starts by reading its counterpart there: the logic is already proven live, and only the shape
changes — the `SourceAdapter` contract instead of one module per source. The full list of
reference repos and what to go to each one for — [docs/llm/ENTRY_POINT.md](llm/ENTRY_POINT.md)
§ Reference Repos.

The module itself is not all there is to read: the reasons for its decisions live in the `_DOC.md`
next to it (six of them), the search links with their limitations are in `src/config/constants.ts`
(there, for example, realt's `addressV2` overrides the filter from the path: 1330 listings instead
of 18), and `data/` holds 45 snapshots of live runs, 1894 kufar/realt listings with exactly our
set of fields — in other words, a free regression corpus for adapters.

Already ported: the prototype's sources (`sources.ts`) + price normalization (BYN/USD); fixtures in
`__tests__`.

To bring over later:

- **Rich card: fields, photos, a map point, reliable sending** — Phase 5.5 above.
- **kufar: switch to the official search API** (`api.kufar.by`, as in land-scraper) instead of
  HTML — lighter and more stable.
- **Fetch ladder for protected sites** (`common/scraping/`, 10 code files): a plain request →
  a local browser (`rebrowser-puppeteer`) → a chain of paid providers, where each source declares
  only the rungs that measurably work for it (the browser does not get through the av.by WAF — so
  that rung is simply not declared there). Two hard-learned lessons come from the same place: a rung
  counts as successful only if the body passes a predicate "this is the right page, not a stub", and
  the chain's **first real** error must be surfaced, not the last one — three days of bamper downtime
  were blamed on "the quota ran out", although the cause was a 422 from a different provider two
  links earlier. We will need this with the first source behind Cloudflare (bid-cars); the paid
  rungs contradict the "free tiers only" rule, so from the ladder we take the free ones — the
  suitability predicate and the local browser.
  **How well-founded the free bet is — measured, and the answer is "depends on the site":** from
  the very same datacenter addresses, bid.cars served 51 listings, while bamper.by refused
  outright. For our goal the path works, but it may not work for the next site — and then the only
  free option left is to exit from a different address, not to patch the browser. And the
  suitability predicate there is stricter than "not a stub": on sold-lot pages their browser passed
  the challenge and **rendered not a single lot**, whereas a provider from a regular address served
  all 50 — "challenge passed, list empty" is also not proof of an empty search.
- **Measured economics of the providers' free tiers** — the header of
  `common/scraping/scraping.module.ts`. If a source behind Cloudflare does end up needing a
  provider, this comment saves a day of research: the chain order there is built by cost, not by
  capability, and every number was measured live. In short: ScraperAPI counts requests
  (1000/month), but on the free tier cannot target Belarus (403); ZenRows — 5000 credits/month at
  10 per protected page (25 with rendering); Scrape.do — 1000/month with renewal, but Cloudflare
  requires `super=true` (residential), otherwise 502; ScrapeOps — 1000/month, failures are free
  (added 2026-09-29; the arithmetic of all three — Phase 5.7); ScrapingAnt is detected immediately
  (423) and ~22 s is spent on the failure; ScrapFly is the strongest, but its 1000 credits are
  granted once at sign-up and were spent long ago. The price is determined not only by the
  provider but by the set of flags: on bamper it was measured that `asp` alone costs 40 credits and
  returns the page, `asp` together with rendering — 80 for the same result, and rendering without
  `asp` is free and returns a stub.
- **All of the prototype's sources** — Phase 5.6 above. On top of them: Onliner / Domovita /
  Hata.by (top by traffic in Belarus after kufar/realt) — the prototype doesn't have them, write
  from scratch.
- **Knowledge about kufar itself, gathered by the prototype** (`_DOC.md` next to its module) — not
  written down anywhere on our side, and the user will run into it: the category is spelled
  `kvartiru`, the variants `kvartira`/`kvartiry` give 404; separate "dacha" and "cottage"
  categories do not exist — everything is inside `kupit/dom`, distinguished by the
  `house_type_for_sell` parameter; `kupit/taunhaus` returns zero listings, while some townhouses are
  sold as "an apartment in a semi-detached house" («квартира в блокированном доме»). A link built
  "by logic" will return nothing, and that will look like a breakage of our adapter.
  realt has the same trap: there is no path for Grodno itself — `/grodno/sale/flats/` gives 404,
  only `grodno-region` works.
- **kufar's `list_time` is not the last-modified time.** A price edit does not move it (of 56 price
  changes, none had a `list_time` fresher than 48 hours; for realt `updatedAt` does move), so we
  look for changes with a full diff against the snapshot, not a time window; a currency change is
  also a price change (103 500 USD → 207 000 BYN). We show it on the card as a freshness signal
  without mentioning this anywhere. The same source has the measurements that justify the
  price-change rule: exchange-rate drift gives the same signature on unrelated listings (−2.58 % /
  +0.69 %), while a single currency fluctuates by ~0.08 % on an untouched lot — so "both numbers
  moved" is not enough as a rule. A methodological trap from the same place: you can't measure a
  time window on an old snapshot — the window is applied daily, and an "old today" stamp could have
  been fresh on the day of the run.
- **One listing under two subscriptions — two messages.** In the prototype, zone overlap is
  deliberate (a narrow feed inside a regional one), because a wide feed dilutes the narrow zone and
  may hit the page cap before it does. In our case the same effect will arise on its own, and it is
  more likely right — but it has not been discussed anywhere.
- **Lookback window** as a pagination optimization (instead of only a page cap).
- **Cross-source dedup** (one listing on several sites) — if it becomes necessary.
- **`decodeHtmlEntities`** (`common/utils/html-entities.ts`) — for a source that serves embedded
  JSON with escaped quotes (`&#34;`): in the prototype hh.ru does this, and `JSON.parse` fails on
  the first character. kufar and realt serve a clean `__NEXT_DATA__`, so this isn't needed until
  the third source. A second consumer is the ladder's browser rung: a JSON API opened by a browser
  arrives in a `<pre>` with the same escaping.
- **Per-subscription keywords** — the filter is done (Phase 7, `subscriptions/keyword-filter.ts`).
  Not ported: the prototype's `TOWNHOUSE_KEYWORDS` list — terms verified on live data for
  townhouses that are sold as apartments («блокированный жилой дом»).

**The prototype was fully reviewed on 2026-09-11** (everything except the source modules — those
are a separate step). So that it isn't audited again, here is what was deliberately not taken and
why:

- File snapshots and age-based cleanup (`snapshot.service.ts`, `prune-stale.ts`) — we have Postgres
  and count-based cleanup.
- `ApiKeyGuard`, `TransformInterceptor` — meant for a public HTTP API, which we don't have: only
  probes and metrics are exposed, behind a ClusterIP.
- The global exception filter, `sleep`, Telegram limits, escaping and truncation (`utils/`) — we
  have them, and stricter (Sentry and OTel in the filter; truncation doesn't split an HTML entity).
  Likewise `locale.ts` (we have our own `common/locale.ts`) and the shared browser User-Agent (ours
  is in the transport); `price-change.ts` was carried over (Phase 2.4).
- Joi config with defaults in three places — we have a typed class-validator schema with a single
  source of truth and fail-fast.
- Tooling (ESLint, knip, `.editorconfig`, husky) — our rule set is broader; the PR template,
  CODEOWNERS and issue templates we already have.
- `docs/llm` and `.claude` — a generic starter set; ours has the same rules in fuller form plus
  five documents that aren't there, and a stricter list of forbidden commands.
- One-off backfill scripts (forward a snapshot to a channel, reseed a feed), a CLI "run one
  module" for Actions, a launchd trigger, prod via `docker-compose.prod.yml` and a daily workflow
  that commits data back to the repository — in our case the run lives in a k3s pod on a cron, and
  the state is in Postgres.
- A memory check in the health endpoint (`@nestjs/terminus`, thresholds 1 GB heap / 2 GB RSS) —
  their own `NOTE` admits the thresholds are unconfirmed, and our probes are split deliberately:
  liveness is cheap and dependency-free (otherwise restart loops), readiness pings the DB. Our pod
  already has resource limits, so the orchestrator will handle an OOM.
- Dependabot update grouping (majors separate from patches — two of their PRs turned out
  unmergeable because of mixing) — the same conclusion as ours, but we have disabled Dependabot.

**Completeness of the walkthrough.** All 127 files outside the source modules were reviewed, plus
`health` and `telegram` (they are not sources): code, tests, configs, tooling, CI, Docker,
`docs/llm`, `.claude`, scripts and root files. Two were not opened: `.env` — it holds real secrets,
and the repository is public — and `.claude/settings.local.json` — local machine state. The source
modules themselves (12 of them) are a separate step. The third pass on 2026-10-05 closed all files
including the modules and `.github/` (results — Phase 5.7, "Operational lessons of the ladder");
from the prototype's `.gitignore` we took the ignoring of all `.env.*`.
