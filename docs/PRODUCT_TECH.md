# Product Tech — what lives where and why

The product's technical passport: what it is assembled from at runtime, which decisions were made
and which constraints apply. How to provision/deploy — in [DEPLOY.md](DEPLOY.md) (a learning guide and
runbook). What the product does — in [PRODUCT.md](PRODUCT.md). Where we are going — in
[PRODUCT_PLAN.md](PRODUCT_PLAN.md).

> **The repository is public.** The current files of the repository contain **no** IP addresses,
> tokens or identifiers (one address remains in git history — see «Учебный инцидент» in
> DEPLOY.md) — only component roles. Real values: provider consoles, `~/.ssh`, cluster Secrets (see
> "Where the real values live").

## Topology

```
Telegram ──long-polling──►┐
                          │   Hetzner (CX23, Ubuntu, k3s)
realt.by ◄────directly────┤   ├─ Pod: initContainer «migrate» → bot container
                          │   └─ ConfigMap + Secret + Service (ClusterIP)
kufar.by ◄─via proxy──────┤              │
   ▲                      │              └──TLS(verify-full)──► Supabase (managed Postgres)
   └── Oracle Always Free (E2.1.Micro) + tinyproxy: egress for sources
       that block hosting providers (which ones — § "Source availability"). Reachable only from our server.

GHCR (ghcr.io) ──image (multi-arch, pinned by sha)──► cluster
```

## Components and why they are built this way

| Component          | What it is                                      | Why                                                                                                                                                                                                                          |
| ------------------ | ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Application**    | Hetzner Cloud CX23, Ubuntu 26.04, **k3s**       | We need a reliable 24/7 host for the beta. Oracle Always Free ARM was not available (no capacity in any AD). k3s is real k8s, but light enough for a single node. ~€6.5/month.                                               |
| **Database**       | **Supabase** (managed Postgres, free), pooler   | Managed = uptime is not on us (backups are — they are ours: see § "Known limitations and what's next"); lives apart from the server (survives a cluster rebuild). Neon did not open from our network. Pool port 5432 (IPv4). |
| **Scraping proxy** | Oracle **Always Free** E2.1.Micro + `tinyproxy` | Some sources block hosting IP ranges (which ones — § "Source availability"; Hetzner is on their list). Oracle's IP is allowed. **Only the sources that require it** go through the proxy. Free, 24/7.                        |
| **Registry**       | **GHCR** (`ghcr.io`), public package            | CI builds the image and pushes it; the cluster needs no pull secret. The image is **multi-arch** (amd64+arm64) — we are not tied to the host architecture.                                                                   |
| **Bot transport**  | grammY, **long-polling**                        | No ingress/domain/TLS cert needed: the bot itself calls out. The price is strictly **one replica** (why — § "Known limitations and what's next").                                                                            |
| **Scheduler**      | in-process (`WatchScheduler`), cron             | A separate k8s CronJob would duplicate the DB and Telegram connections with no benefit at this scale. We introduce it with horizontal scaling.                                                                               |

## Source availability (an important product constraint)

Checked empirically (requesting the same page from different points):

| Source         | From Belarus | Hetzner (EU)               | Oracle (EU)   | GitHub Actions | Conclusion                                                               |
| -------------- | ------------ | -------------------------- | ------------- | -------------- | ------------------------------------------------------------------------ |
| **realt.by**   | 200          | **200**                    | 200           | —              | works directly                                                           |
| **kufar.by**   | 200          | **403** «Доступ ограничен» | **200**       | 200            | blocks **hosting provider ranges**, not the country                      |
| **bid.cars**   | **403**      | 403                        | —             | —              | Cloudflare on the site itself; fallback — Copart+IAAI (home, 2026-10-19) |
| **copart.com** | 200 JSON     | **200 Imperva stub page**  | **stub page** | —              | closed to our IPs (2026-10-20) → POST via the paid rung of the ladder    |
| **iaai.com**   | 200 HTML     | **200 Imperva stub page**  | **200**       | —              | via proxy (from the pod, 2026-10-20: 244 lot links)                      |

**Conclusion:** the kufar block is not by geolocation (Poland via VPN and Azure/GitHub also get
through), but by a blacklist of hosting providers.

**Decision — a proxy at the source level.** An adapter declares `useProxy: true` (currently kufar,
kufar-travel and iaai), and the transport (`sources/scraping/http.ts`) substitutes the address from
`SCRAPE_PROXY_URL`. In prod this variable is **required**: without it kufar would go directly, get
a `403`, and that would look like a source block — an alert to the admin about a failure, and after
the grace period live subscriptions would be paused with a false «проверь ссылку» (`pauseDead` in
`watch.scheduler.ts`). So the app simply does not start. Consequences: adding a proxy to a new
source = `useProxy: true` in its definition; changing the proxy (another VPS, a VPN gateway) = one
variable; the other sources and Telegram go directly. The pod also downloads directly the photos
that Telegram could not fetch by URL (`photo-upload.ts`, [PRODUCT_PLAN.md](PRODUCT_PLAN.md) "Photos
by URL only"): a CDN closed to hosting providers will yield a text card.

**Protected sites — the fetch ladder** (`sources/scraping/ladder.ts`, the order of rungs is there
too). A source with `protection` (idriver.by, bamper.by, cars.av.by) may go through **third-party
free proxies** of its country — only an HTTPS tunnel (the proxy sees the site name but not the
page) and only public IPv4 addresses from the list. The paid rungs are two non-overlapping sets:
sites without a country get only ScrapingAnt and ScraperAPI; sites with a country get ZenRows,
Scrape.do, ScrapeOps, ScrapFly — only when the key is in the Secret; with no keys or with credits
exhausted, subscriptions are not polled (not paused: the link is intact), and the owner gets one
line per run. An identical search from different users is fetched once per run. The limit is a
daily credit budget `DAILY_CREDIT_BUDGET` for each set, counted by unique searches; why —
[PRODUCT_PLAN.md](PRODUCT_PLAN.md) § "The paid fetch tier".

**Paused since 2026-12-27 (owner's decision: save the monthly credits until work on the service
resumes).** The six paid-rung keys were moved from `nexo-assist-secrets` to
`nexo-assist-secrets-paused` in the cluster, so only the free rungs run. To resume (tunnel up), then
delete this note:

```bash
export KUBECONFIG=~/.kube/nexo.yaml
set -o pipefail # a failed read must stop the chain before the delete
kubectl get secret nexo-assist-secrets-paused -o json | jq '{data}' |
  kubectl patch secret nexo-assist-secrets --patch-file /dev/stdin &&
  kubectl rollout restart deployment/nexo-assist &&
  kubectl rollout status deployment/nexo-assist --timeout=180s &&
  kubectl delete secret nexo-assist-secrets-paused
```

## Configuration and secrets (names, not values)

| Where                          | What                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `k8s/configmap.yaml`           | non-secret: `NODE_ENV`, `APP_ENV`, `PORT`, `API_PREFIX`, `API_VERSION`, `WATCH_*`, `THROTTLE_*`, `LOG_LEVEL`, `CORS_ORIGIN`, `NODE_EXTRA_CA_CERTS`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Secret `nexo-assist-secrets`   | `TELEGRAM_BOT_TOKEN` (of the **prod bot**; the dev bot has its own token and it lives only in the local `.env` — [DEPLOY.md §4.3](DEPLOY.md)), `DATABASE_URL`, `SCRAPE_PROXY_URL` (all contain a password → secret), `ZENROWS_API_KEY`, `SCRAPE_DO_API_KEY`, `SCRAPEOPS_API_KEY`, `SCRAPINGANT_API_KEY`, `SCRAPER_API_KEY`, `SCRAPFLY_API_KEY` (optional; paid-rung keys), `GITHUB_ISSUES_TOKEN` (optional; a fine-grained token for this repository only, "Issues: Read and write" — requests for new sites, PRODUCT_PLAN Phase 6), `ADMIN_TELEGRAM_ID` (not a password, but the owner's personal identifier — and the repository is public; required in prod: it is the address of all alerts), `HEARTBEAT_URL` and `BACKUP_HEARTBEAT_URL` (passes: whoever owns them can forge our pings; the first is required in prod), `SENTRY_DSN` (not a password, but it can be used to send events into our project) |
| `k8s/db-ca-configmap.yaml`     | Supabase's root certificate — public, so **in git**; mounted into the app, the migrations initContainer and the backup job                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `src/config/env.validation.ts` | the **source of truth** for the app's variables (those read only by the cluster — for example `BACKUP_HEARTBEAT_URL` in the backup CronJob — are not in the schema): schema, defaults, fail-fast on start                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| GitHub Secrets                 | `CD_SSH_KEY` (deploy key, can only run deploy.sh), `CD_HOST` (address), `CD_HOST_KEY` (the key itself is public, but it lets the server be found in public scans — that is, it would give away the address)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |

**The provider's public API is disabled + RLS.** Supabase also raises an HTTP API over the tables
(PostgREST) on top of the database, which our bot does not use. So there are two independent lines
of defense: the Data API is **turned off** in the project, and **RLS** is enabled on all tables
with no permissive policies (migration `EnableRowLevelSecurity`) — if the API is turned back on, it
will not return a single row. This does not get in the application's way: the connection uses the
role that owns the tables, and an owner is not subject to RLS. How it was discovered and how it was
verified — [DEPLOY.md](DEPLOY.md) § «Учебный инцидент: таблицы были открыты через публичный API
провайдера». Since 2026-10-30 Supabase stops granting Data API privileges on new tables in `public`
by itself (email of 2026-10-20) — we need to do nothing: we do not use the API, a new table is
closed anyway (RLS in its migration), and without the automatic privileges it is also closed at the
privilege level.

**The table list in the migration is not the only protection.** RLS is not part of the entity
description, so `migration:generate` does not create it and does not report its absence: a new
table would arrive unprotected, and no signal would fire. That is why the e2e test
([`test/watch.e2e-spec.ts`](../test/watch.e2e-spec.ts)) asks the database itself: are there tables
in the public schema **without** RLS — and is there at least one access policy. The second matters
just as much: the protection works precisely because there are no policies; a permissive policy
would leave the flag on but open access. An ordinary table without RLS will fail CI, rather than
lead to a letter from the provider half a year later. A gap remains: materialized views have no RLS
in Postgres at all, so there is nothing to check them with — if one appears, close access to it
separately.

**TLS to the database:** certificate verification is enabled via `sslmode=verify-full` in
`DATABASE_URL`. Supabase uses **its own** root CA, which is not in Node's public list → its
certificate lives in the repository ([`k8s/db-ca-configmap.yaml`](../k8s/db-ca-configmap.yaml): it
is public — the server presents it to every client — and in git, recreating the cluster is one
command) and is enabled by the `NODE_EXTRA_CA_CERTS` variable (one variable covers both the
application and the initContainer with migrations — no code). **The CA expires on 2031-04-26.**
Expiry is not a degradation but a failure: the migrations initContainer fails first, the pod never
reaches Running, and the symptom (`SELF_SIGNED_CERT_IN_CHAIN`) is indistinguishable from a
configuration error. The fix — download the new one in the provider's panel.

## How we learn about errors

Four levels, each catching its own kind:

1. **Product events → to the owner in Telegram** (Phase 4): auto-pauses (403 / dead link), a source
   failure. This is what needs a product reaction.
2. **Errors that affect a user → Sentry with context.** Who (telegram-id), where it happened and
   for which link. Sentry counts **unique users per issue** — you see "this error affected N
   people", and can write to a specific one. Three tags, each with a single value:
   - **`kind`** — whose fault: `source` (the site did not return usable HTML — did not respond,
     returned an error or sent too large a response; not our bug, but the volume matters) versus
     `bug` (our defect). Determined by the error type (`SourceUnavailableError`), not by the message
     text, so that the classification does not drift.
   - **`action`** — where: `subscribe` / `check` / `show-current` / `bot-update` / `daily`.
   - **`op`** — which operation failed, when `action` does not say (for example `record`).
3. **Any application error → Sentry** (`SENTRY_DSN`, optional; without it reporting is off). We
   catch: unhandled exceptions and rejections (they are reported by the SDK's own integrations, and
   our handler waits for the send to finish before exiting — otherwise the most important report
   would not make it out), a failure of startup itself (`bootstrap().catch` — the global handlers
   do not see it, the error is caught), HTTP 5xx in the global filter **except for probe and metric
   paths** (a failing readiness probe answers 503, and the orchestrator re-asks every few seconds —
   one DB blip would produce hundreds of events about something the probe already reports) and
   **deliberately swallowed** run errors (a polling/delivery/write failure). The last one is a
   matter of principle: we swallow them so that one broken source does not bring down the run — so
   we are obliged to report them outward. A failure to mark "shown" is found by `op: record`:
   delivery went through, but the listings stayed unmarked — the same digest will go out again on
   the next run. Sentry groups identical errors, so 500 repeats ≠ 500 notifications. The event's
   **Release** is the image commit (`SENTRY_RELEASE`, Dockerfile from `github.sha`): you can see
   which deploy an error arrived with and which one it left with, and one that returns after
   "Resolved" is a regression. Settings on the Sentry side (they are not in the repository): an
   email about high-priority issues (the default rule) and **auto-resolve after 14 days** without
   events — the run is daily, so two weeks of silence mean "fixed", not "rare".
4. **The whole application died** (OOM, node failure, hang) — the **"heartbeat"**: every 5 minutes
   the application pings an external watchdog (`HEARTBEAT_URL`, healthchecks.io), which notices the
   silence itself and sends an alarm to the owner. The only class of failures that Sentry does not
   catch by definition: a dead process does not send a report. In prod the variable is required;
   without it (locally) the mechanism is silently off. Setup and why the watchdog lives outside the
   cluster — [DEPLOY.md §4.3b](DEPLOY.md).

Metrics (Prometheus) are a separate story: they are about "how many", not "what broke".

**NOTE:** the Sentry SDK brings up OpenTelemetry itself, so `SENTRY_DSN` and
`OTEL_EXPORTER_OTLP_ENDPOINT` cannot be enabled at the same time (with both, a warning is written
to the log).

## How code reaches prod

A release is a manual merge `dev → main`, then CD does everything. What matters for the runtime:

- The image is **multi-arch** (amd64+arm64) in GHCR and is pinned **by sha** in the manifests: you
  can see what is running, and a rollback = the previous sha.
- Migrations are applied by the **`migrate` initContainer** before the bot starts — if they fail,
  the pod does not come up.
- The pod did not become ready within 180 s → **automatic rollback** to the previous version. There
  is one replica and the `Recreate` strategy, so without a rollback a failed deploy would leave the
  bot down. The rollback restores the application, **not** the DB schema.
- CD logs in over SSH with a key that can only run [`deploy/deploy.sh`](../deploy/deploy.sh); the
  cluster API is not exposed outward, and no kubeconfig is stored in GitHub.

Step by step, with reasoning and failure analysis — [DEPLOY.md](DEPLOY.md) «Шаг 5a» / «Шаг 5b»; host
preparation and migration — [`deploy/setup-server.sh`](../deploy/setup-server.sh).

## Access and network security

- **SSH** — **key only** (password login is disabled), plus `fail2ban` (5 failures in 10 min → a
  one-hour ban); the settings are in `deploy/setup-server.sh` (step 6). Why —
  [DEPLOY.md](DEPLOY.md) § «Учебный инцидент: адрес сервера попал в публичный репозиторий».
  The provider's firewall lets in **only 22** from outside — it cannot be closed down to a list of
  IPs, because CD from GitHub Actions comes through it (wide runner ranges).
- **The cluster API (6443) is closed to the outside**; management goes through an **SSH tunnel**
  from the local machine (`kubectl` → localhost:6443 → over SSH → cluster; `npm run k8s:tunnel`, see
  [DEPLOY.md](DEPLOY.md) §4.4).
- **The proxy on Oracle** is closed by two lines of defense: a network filter (OCI Security List +
  iptables — port 8888 only from our server's IP) and basic-auth on the proxy itself. An open proxy
  on the internet is found and starts being abused within hours.
- Containers: non-root, read-only rootfs, drop all capabilities, resource limits.

## Where the real values live

| What                    | Where to get it                                               |
| ----------------------- | ------------------------------------------------------------- |
| Application server IP   | Hetzner Cloud Console → Servers                               |
| Proxy IP                | OCI Console → Compute → Instances                             |
| `DATABASE_URL`          | Supabase → Project Settings → Database (the password — owner) |
| Database CA certificate | Supabase → Database → SSL Configuration → Download            |
| Bot token               | @BotFather (`/mybots`); rotation — `Revoke current token`     |
| Cluster access          | `~/.kube/*.yaml` (owner only, not stored in the repo)         |
| SSH key                 | `~/.ssh/*` (owner only)                                       |

## Cost

| Item                       | Price                |
| -------------------------- | -------------------- |
| Hetzner CX23 (application) | ~€6.5/month          |
| Oracle E2.1.Micro (proxy)  | **$0** (Always Free) |
| Supabase (Postgres)        | **$0** (free tier)   |
| GHCR (images)              | **$0** (public)      |
| healthchecks.io (watchdog) | **$0** (free tier)   |
| Paid anti-bot services (6) | **$0** (free tiers)  |

## Known limitations and what's next

- **One replica, no HA** — and there are two reasons, the main one not being the poller.
  `WatchStatus` (the polling slot) is an in-process boolean, so the crons of two replicas start
  simultaneously, both compute "new" from the same `seen` before either has written it, and the user
  gets every listing twice. In addition, long-polling requires a single poller (the second gets a
  409). A node failure = downtime until restart. Scaling → a shared lock per run + webhook.
- **kufar, kufar-travel and iaai work only through the proxy** (Oracle). Proxy down → an alert to
  the admin about a source failure; if all of its polls in a run failed (and there are ≥3 of them —
  a source outage), subscriptions are not paused until `MAX_REPRIEVE_FAILURES` runs, otherwise —
  after 5 failures, like a dead link (`pauseDead`). Sources without `useProxy` work.
- **Supabase free goes to sleep** when idle — the first request after a pause is slower. That is
  why the DB ping in the readiness probe is given an explicit 3 s timeout (terminus's default is
  1 s, which was not enough: one-off 503s in prod on 2026-09-14); why exactly so — in the comment at
  `DB_PING_TIMEOUT_MS` ([`src/health/health.controller.ts`](../src/health/health.controller.ts)).
- **DB backups are our own.** The provider has none on the free tier (checked in the panel on
  2026-09-05). A nightly `pg_dump` from the cluster
  ([`k8s/backup-cronjob.yaml`](../k8s/backup-cronjob.yaml)): the 7 latest dumps on the node's disk,
  a successful dump pings the watchdog's second check. The simultaneous loss of the node and the
  database is not covered — for that the owner keeps a copy (`npm run k8s:backup:fetch`). Why
  exactly so and how to restore — [DEPLOY.md §4.3c](DEPLOY.md).
- **Prod environment only.** We test `dev` by running locally; a separate stand (a second bot + its
  own DB + Kustomize overlays) — later.
- **Traces (OTLP) and alerting rules are not connected** — errors are collected by Sentry (§ "How
  we learn about errors").
