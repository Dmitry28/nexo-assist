import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { SchedulerRegistry } from '@nestjs/schedule';
import * as Sentry from '@sentry/nestjs';
import { CronJob } from 'cron';
import { GrammyError } from 'grammy';

import { TIMEZONE } from '@/common/locale';
import { wait } from '@/common/wait';
import type { AppConfig } from '@/config/configuration';
import configuration from '@/config/configuration';
import { WatchMetrics } from '@/metrics/watch.metrics';
import { SourceRequestsService } from '@/modules/source-requests/source-requests.service';
import {
  PaidRungsUnavailableError,
  UnsupportedSearchError,
  UnwatchableItemError,
} from '@/modules/sources/source-adapter';
import type { SourceId } from '@/modules/sources/source-adapter';
import { siteName, watchedItem } from '@/modules/sources/sources';
import type { Subscription } from '@/modules/subscriptions/entities/subscription.entity';
import { countOf } from '@/modules/subscriptions/findings';
import type { Findings } from '@/modules/subscriptions/findings';
import { SubscriptionsService, searchKey } from '@/modules/subscriptions/subscriptions.service';
import type { PollOutcome, SharedFetches } from '@/modules/subscriptions/watch.service';
import { WatchService } from '@/modules/subscriptions/watch.service';
import { SEND_DELAY_MS, isBotBlocked } from '@/modules/telegram/bot/send-card';
import { deliverAndRecord } from '@/modules/telegram/bot/telegram.deliver';
import {
  deadSubscriptionNotice,
  quietReport,
  sourceAddedNotice,
  searchLabel,
  unwatchableNotice,
} from '@/modules/telegram/bot/telegram.format';
import { TelegramService } from '@/modules/telegram/bot/telegram.service';
import type { ReportOp } from '@/modules/telegram/report';
import { reportUserFacing } from '@/modules/telegram/report';

import { SourceHealth } from './source-health';
import type { SourceSignal } from './source-health';
import { SourceTally } from './source-tally';
import { pace } from './watch.pacing';
import { WatchStatus } from './watch.status';

export const JOB_NAME = 'daily-watch';

// Consecutive failed polls before a subscription is treated as dead: warn the user, auto-pause.
export const MAX_CONSECUTIVE_FAILURES = 5;

// Ceiling on the source-outage reprieve (see pauseDead). A source whose every subscription is
// dead looks exactly like a broken adapter — every poll of it fails — so the reprieve on its own
// would shelter those links for good: such a source can never answer again, because no live link
// is left to answer with. This gives the owner roughly ten more daily runs to fix an adapter
// before the subscription is retired anyway.
export const MAX_REPRIEVE_FAILURES = MAX_CONSECUTIVE_FAILURES * 3;

// Days a user may hear nothing before the quiet report tells them the bot is still watching.
export const QUIET_REPORT_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

// Outcome of processing one subscription — drives the source tally, the 403 pause, the
// deferred dead-link pause (`isDead`: this poll failure was the one that ran the streak out) and
// the quiet report (`poll`: what a successful poll found).
type ProcessResult =
  | { state: 'ok'; poll: PollOutcome['kind'] }
  | { state: 'blocked' }
  | { state: 'poll-failed'; isDead: boolean }
  // A protected source with no paid service to ask — ours to fix, not the link's.
  | { state: 'unpaid' }
  // A link the source cannot watch as sent — paused with its reason, not counted as a failure.
  | { state: 'unwatchable' };

/**
 * What a run did, for its closing log line: without it a failure in the log names no total.
 * Counted per subscription, not per search — N users on one failing search are N failures.
 */
interface RunSummary {
  /** Active subscriptions the run loaded. */
  subscriptions: number;
  /** Ended in an error — the poll or the bookkeeping after it; each has its own error line. */
  failed: number;
  /** Had something new to send. */
  fresh: number;
  /** Not checked: no paid service for a protected source, a link we cannot watch, or skipped after
   *  its user blocked us. */
  unchecked: number;
}

/**
 * The failure streak as of this run. Subscription rows are loaded before the bump, so the row in
 * hand is always one behind the database — every threshold in this file is compared against this,
 * never against `sub.consecutiveFailures` itself.
 */
function streakThisRun(sub: Subscription): number {
  return sub.consecutiveFailures + 1;
}

/** Runs the daily subscription check and pushes new listings to each subscriber. */
@Injectable()
export class WatchScheduler implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(WatchScheduler.name);

  constructor(
    @Inject(configuration.KEY) private readonly appConfig: AppConfig,
    private readonly scheduler: SchedulerRegistry,
    private readonly subscriptions: SubscriptionsService,
    private readonly watch: WatchService,
    private readonly telegram: TelegramService,
    private readonly metrics: WatchMetrics,
    private readonly status: WatchStatus,
    private readonly health: SourceHealth,
    private readonly requests: SourceRequestsService,
  ) {}

  onModuleInit(): void {
    // NOTE: skip under tests, and when the bot is disabled (no token) — polling
    // would fetch sources only to fail on delivery (notify throws without a bot).
    if (this.appConfig.isTest || !this.appConfig.telegramBotToken) return;

    // Catch here so a run-wide failure (e.g. the initial listActive() DB call) is logged
    // and skips the run — an unhandled rejection would trip the fatal handler in main.ts
    // and kill the whole bot.
    // NOTE: bare captureException on purpose — a whole run failing belongs to no single user.
    // NOTE: WATCH_CRON is read in the audience's time zone, not the pod's UTC — «09:00» means
    // a Minsk morning, the same clock the cards' dates are pinned to.
    const job = CronJob.from({
      cronTime: this.appConfig.watchCron,
      timeZone: TIMEZONE,
      onTick: () => {
        void this.runDaily().catch((err: unknown) => {
          this.logger.error({ err }, 'Daily watch run failed');
          Sentry.captureException(err);
        });
      },
    });
    this.scheduler.addCronJob(JOB_NAME, job);
    job.start();
    this.logger.log(`Daily watch scheduled: ${this.appConfig.watchCron} (${TIMEZONE})`);
  }

  onModuleDestroy(): void {
    if (this.scheduler.doesExist('cron', JOB_NAME)) this.scheduler.deleteCronJob(JOB_NAME);
  }

  async runDaily(): Promise<void> {
    // Skip rather than queue: whatever is polling covers the same subscriptions, and a
    // WATCH_CRON firing faster than a run lasts would otherwise stack parallel runs.
    // The owner is told, because a warn stays inside the process (PRODUCT_PLAN.md § Tech backlog).
    const slot = this.status.tryStartPolling();
    if (slot.claim === 'busy') {
      this.logger.warn('Watch run skipped — a poll is already in progress');
      await this.notifyAdmin('⚠️ Суточный прогон пропущен — опрос уже шёл. Проверки не было.');
      return;
    }
    if (slot.claim === 'reclaimed') {
      // The previous run never released the slot, so it never finished either. Reporting it is
      // the whole point of the watchdog: without this the only symptom is a bot that quietly
      // stopped checking, and the run that hung leaves no other trace.
      // NOTE: Sentry as well as Telegram — notifyAdmin's own failure is only a warn, and a hung
      // run is the last thing that should depend on the channel that fails silently.
      this.logger.error('Watch run reclaimed a stuck polling slot — the previous run never ended');
      Sentry.captureMessage('Watch run reclaimed a stuck polling slot', 'error');
      // Not awaited: if the previous run hung on a Telegram send, this send hangs the same way,
      // and awaiting it would stall the very run that came to replace it.
      void this.notifyAdmin('🚨 Предыдущий прогон завис и не завершился. Слот отобран, проверяю.');
    }
    const startedAt = Date.now();
    // Filled as the run goes, so a run that throws midway still logs how far it got.
    const summary: RunSummary = { subscriptions: 0, failed: 0, fresh: 0, unchecked: 0 };
    try {
      await this.pollAll(summary);
    } finally {
      // Logged so the margin under POLL_STUCK_AFTER_MS stays observable as subscriptions grow —
      // the ceiling is sized by arithmetic, and arithmetic drifts. The counts say what the run did.
      this.logger.log(
        summary,
        `Watch run finished in ${Math.round((Date.now() - startedAt) / 1000)}s`,
      );
      this.status.finishPolling(slot.key);
    }
    // NOTE: outside the try/finally on purpose — this records the last *successful* run, which
    // is what /stats now says.
    // TODO [L]: a failed run is still invisible in /stats; surface it alongside this timestamp.
    this.status.markRun(new Date());
  }

  private async pollAll(summary: RunSummary): Promise<void> {
    const subs = await this.subscriptions.listActive();
    summary.subscriptions = subs.length;
    // Users who blocked us this run — skip their remaining subs to avoid re-hitting 403.
    const blockedUsers = new Set<string>();
    // Per-source poll tally — used to alert the admin if a whole source is failing.
    const tally = new SourceTally();
    // Subscriptions whose failure streak ran out this run. Paused only after the loop: whether
    // the source itself is down is not known until every poll is in (see pauseDead).
    const dead: Subscription[] = [];
    // Polled fine with nothing new — the quiet report's candidates — and the users something
    // was sent to this run, who must not then be told «нового нет».
    const quiet: Subscription[] = [];
    const heard = new Set<string>();
    const unpaid = new Set<SourceId>();
    // One fetch per search, whoever watches it (SharedFetches) — and one tally entry: a dead
    // search three users watch is one bad URL, not a failing source.
    // NOTE: the Sentry report and the error metric of a failed poll stay per subscription — one
    // failing search watched by N users is N events. Accepted: the dead-link streak is per
    // subscription too.
    const shared: SharedFetches = new Map();
    const tallied = new Set<string>();
    const recordOnce = (sub: Subscription, failed: boolean): void => {
      const key = searchKey(sub);
      if (tallied.has(key)) return;
      tallied.add(key);
      tally.record({ source: sub.source, failed });
    };
    for (const [i, sub] of subs.entries()) {
      if (blockedUsers.has(sub.userId)) {
        summary.unchecked++;
        continue;
      }
      // Pace between polls (not before the first) so sources aren't hit back-to-back.
      if (i > 0) await pace(this.appConfig);
      let result: ProcessResult;
      try {
        result = await this.processSubscription(sub, shared);
      } catch (err) {
        // Isolation boundary — a subscription's bookkeeping write must not break the run.
        // NOTE: swallowed on purpose, so it must be reported — otherwise it is invisible.
        this.logger.error({ err }, `Processing failed for ${sub.source} subscription ${sub.id}`);
        this.report({ err, sub, op: 'process' });
        // Still count the attempt, or a throw here could push the source below
        // SOURCE_FAILURE_MIN_POLLS and suppress its outage alert. Not a poll failure: everything
        // that throws past processSubscription does so after the fetch already succeeded.
        recordOnce(sub, false);
        summary.failed++;
        continue;
      }
      // Not tallied: the site was never asked, so it is neither down nor up.
      if (result.state === 'unpaid') {
        unpaid.add(sub.source);
        summary.unchecked++;
        continue;
      }
      // Not tallied either: the link, not the site, is what cannot be watched.
      if (result.state === 'unwatchable') {
        summary.unchecked++;
        continue;
      }
      recordOnce(sub, result.state === 'poll-failed');
      if (result.state === 'poll-failed') summary.failed++;
      if (result.state === 'poll-failed' && result.isDead) dead.push(sub);
      if (result.state === 'ok' && result.poll === 'nothing') quiet.push(sub);
      if (result.state === 'ok' && result.poll === 'fresh') {
        heard.add(sub.userId);
        summary.fresh++;
      }
      if (result.state === 'blocked') {
        blockedUsers.add(sub.userId); // record first, so a failed pause still skips the rest
        await this.pauseUser(sub.userId);
      }
    }
    const outages = tally.failedSources();
    await this.alertSourceSignals(
      this.health.update({ down: outages, succeeded: tally.succeededSources() }),
    );
    await this.pauseDead(dead, new Set(outages.map(({ source }) => source)), blockedUsers);
    await this.reportQuiet({ quiet, heard, blockedUsers });
    if (unpaid.size > 0) await this.alertUnpaid([...unpaid]);
    await this.tellRequesters();
    // Last on purpose: the gauges must count the subscriptions this run just paused as paused.
    await this.recordTotals();
  }

  /**
   * Tell the owner what changed about a source's health — not what its state is.
   *
   * Repeating «источник лежит» every run is how an alert channel stops being read, and a fix
   * that lands silently leaves the owner guessing whether it worked. So: once when it breaks,
   * a reminder only every OUTAGE_REMINDER_RUNS runs, and a line when it comes back.
   */
  private async alertSourceSignals(signals: SourceSignal[]): Promise<void> {
    for (const signal of signals) {
      const { source } = signal;
      const text =
        signal.kind === 'down'
          ? `🚨 Источник «${source}»: провалились все опросы в этом прогоне (${signal.attempts}) — возможно, сломан адаптер.`
          : signal.kind === 'still-down'
            ? `🚨 Источник «${source}» не отвечает уже ${signal.runs} прогонов с ошибкой.`
            : `✅ Источник «${source}» снова отдаёт данные — молчал ${signal.runs} прогонов.`;
      await this.notifyAdmin(text);
    }
  }

  /**
   * Protected sources whose paid anti-bot services had nothing to answer with — no key, or the
   * month's credits spent. Every run while it lasts: it is the owner's to fix, and its
   * subscriptions are silent meanwhile (not paused — the link is fine).
   */
  private async alertUnpaid(sources: SourceId[]): Promise<void> {
    const list = sources.map(siteName).join(', ');
    this.logger.warn(`Paid fetch unavailable — not polled: ${list}`);
    Sentry.captureMessage(`Paid fetch unavailable: ${list}`, 'warning');
    await this.notifyAdmin(
      `💳 Платная загрузка недоступна (нет ключа или кончились кредиты) — не опрошены: ${list}.`,
    );
  }

  /**
   * Tell each user whose requested site a source now reads — a parser shipped since they asked.
   * Once: told (or blocked us), the request is forgotten; any other send failure is retried next
   * run. Checked by the daily run rather than at boot: a new source arrives with a deploy, and a
   * day's delay costs nothing. A failure here must not affect the run.
   */
  private async tellRequesters(): Promise<void> {
    try {
      await this.requests.expire();
      for (const [i, request] of (await this.requests.supported()).entries()) {
        // Paced like a delivery: one popular site shipping must not burst into Telegram's limit.
        if (i > 0) await wait(SEND_DELAY_MS);
        try {
          await this.telegram.notify(request.telegramId, sourceAddedNotice(request));
        } catch (err) {
          // Telegram's own refusal (blocked, chat gone) never clears — forget, or the row lives
          // forever; a rate limit or a network failure is retried next run.
          const refused =
            err instanceof GrammyError &&
            err.error_code >= 400 &&
            err.error_code < 500 &&
            err.error_code !== 429;
          if (!refused) {
            this.logger.warn({ err }, `Source-added notice failed for request ${request.id}`);
            continue;
          }
        }
        // Its own guard: one failed delete must not keep the remaining requesters untold.
        await this.requests.forget(request.id).then(
          () => this.logger.log(`Requester told: ${request.host} is supported`),
          (err: unknown) => {
            this.logger.error({ err }, `Forgetting request ${request.id} failed`);
            Sentry.captureException(err);
          },
        );
      }
    } catch (err) {
      this.logger.error({ err }, 'Telling requesters failed');
      // NOTE: bare on purpose — a run-wide step, no single user to attach.
      Sentry.captureException(err);
    }
  }

  /** Send an alert to the owner if configured; a failed alert must not affect the run. */
  private async notifyAdmin(text: string): Promise<void> {
    const adminId = this.appConfig.adminTelegramId;
    if (adminId === undefined) return;
    await this.telegram
      .notify(adminId, text)
      .catch((err: unknown) => this.logger.warn({ err }, 'Admin alert failed'));
  }

  /** Snapshot user/subscription gauges once per run; a metrics failure must not fail the run. */
  private async recordTotals(): Promise<void> {
    try {
      const [users, active] = await Promise.all([
        this.subscriptions.countUsers(),
        this.subscriptions.countActive(),
      ]);
      this.metrics.setTotals({ users, activeSubscriptions: active });
    } catch (err) {
      // Swallowed so the run still finishes, so it must be reported: without it the
      // user/subscription gauges freeze at their last value and Grafana shows a flat healthy
      // line forever.
      // NOTE: bare captureException on purpose — run-wide metrics belong to no single user.
      this.logger.warn({ err }, 'Failed to record totals');
      Sentry.captureException(err);
    }
  }

  /** Poll, then deliver fresh listings. The dead-link streak and the source tally track
   *  POLL (source) failures only — delivery errors are a separate concern. */
  private async processSubscription(
    sub: Subscription,
    shared: SharedFetches,
  ): Promise<ProcessResult> {
    let outcome: PollOutcome;
    try {
      outcome = await this.watch.poll(sub, shared);
    } catch (err) {
      // No streak, no per-subscription report: every protected subscription fails alike, and
      // the owner gets one line for the run (alertUnpaid).
      if (err instanceof PaidRungsUnavailableError) return { state: 'unpaid' };
      if (err instanceof UnsupportedSearchError || err instanceof UnwatchableItemError) {
        await this.pauseUnwatchable(sub, err);
        return { state: 'unwatchable' };
      }
      this.logger.error({ err }, `Watch failed for ${sub.source} subscription ${sub.id}`);
      // The scheduled run — not /check — is where site outages actually land, so this is the
      // path that has to carry `kind: source`; otherwise that split never shows up in practice.
      this.report({ err, sub, op: 'poll' });
      this.metrics.recordPollError(sub.source);
      // Guard the bookkeeping so a DB hiccup can't hide a poll failure from the source
      // tally — otherwise a broken adapter + failing write would suppress the outage alert.
      const isDead = await this.recordFailure(sub).catch((e: unknown) => {
        this.logger.error({ err: e }, `recordFailure failed for ${sub.id}`);
        this.report({ err: e, sub, op: 'record-failure' });
        // The bump never stuck, so the streak is still one short — pausing off a stale count
        // would retire the subscription a run early.
        return false;
      });
      return { state: 'poll-failed', isDead };
    }
    // Successful poll — clear any prior failure streak so a dead-link pause needs N in a row.
    if (sub.consecutiveFailures > 0) await this.subscriptions.resetFailures(sub.id);
    // A pending baseline was just seeded silently — deliver only what a check found.
    if (outcome.kind !== 'fresh') return { state: 'ok', poll: outcome.kind };
    return (await this.deliverFresh(sub, outcome))
      ? { state: 'blocked' }
      : { state: 'ok', poll: 'fresh' };
  }

  /** Send what the check found. Returns true if the user blocked us; other send failures are
   *  logged and retried next run (recorded only after a successful send). */
  private async deliverFresh(sub: Subscription, found: Findings): Promise<boolean> {
    const { delivered, error, failures, recordError } = await deliverAndRecord({
      search: searchLabel(sub),
      site: siteName(sub.source),
      isItem: watchedItem(sub.source, sub.url) !== undefined,
      found,
      send: {
        card: (message) => this.telegram.notifyCard(sub.user.telegramId, message),
        digest: (text) => this.telegram.notify(sub.user.telegramId, text),
      },
      record: (items) => this.watch.markDelivered(sub, items),
    });

    const count = countOf(delivered);
    if (recordError) {
      this.logger.error(
        { err: recordError },
        `Recording failed after delivery for subscription ${sub.id}`,
      );
      this.report({ err: recordError, sub, op: 'record', details: { resending: count } });
    }
    if (count > 0) this.metrics.recordDelivery(sub.source);

    if (!error) return false;
    // A 403 is an expected state (the user blocked us) handled by pausing them, not a defect —
    // reporting every blocked user would flood Sentry with noise.
    if (isBotBlocked(error)) return true;
    // A send that failed part-way must not pass silently: the delivery continues past a refused
    // message, so the user is left with a gap in the numbering and no idea one is missing.
    this.logger.error(
      { err: error, failures },
      `Delivery failed for subscription ${sub.id}: ${failures} message(s) refused`,
    );
    this.report({
      err: error,
      sub,
      op: 'deliver',
      // `failures` alongside the count delivered: only the first error is kept, so without it one
      // refused card and nine read the same in Sentry.
      details: { delivered: count, failures },
    });
    return false;
  }

  /**
   * Tell a user who has heard nothing for QUIET_REPORT_DAYS that the bot is still watching —
   * otherwise a quiet market and a broken bot look the same to them.
   *
   * Per user, not per subscription: any delivery already proves the bot alive, and per-search
   * timers drift apart until someone with many searches hears «нового нет» almost daily. Lists
   * only searches polled fine this run: «нового нет» for a source that did not answer is false.
   * A failed send stamps nothing, so it is retried next run.
   */
  private async reportQuiet({
    quiet,
    heard,
    blockedUsers,
  }: {
    quiet: Subscription[];
    heard: Set<string>;
    blockedUsers: Set<string>;
  }): Promise<void> {
    // Half a day of slack: the stamp is taken at the end of a run, and a run that ends a minute
    // sooner than last week's would otherwise push the «weekly» note to day eight.
    const dueBefore = Date.now() - QUIET_REPORT_DAYS * DAY_MS + DAY_MS / 2;
    const byUser = new Map<string, Subscription[]>();
    for (const sub of quiet) {
      if (heard.has(sub.userId) || blockedUsers.has(sub.userId)) continue;
      const { lastNotifiedAt, createdAt } = sub.user;
      if ((lastNotifiedAt ?? createdAt).getTime() > dueBefore) continue;
      byUser.set(sub.userId, [...(byUser.get(sub.userId) ?? []), sub]);
    }
    // TODO [L]: a subscription removed mid-run still polls as «nothing» and gets listed here.
    let sent = 0;
    for (const [userId, subs] of byUser) {
      const { telegramId } = subs[0].user;
      try {
        await this.telegram.notify(telegramId, quietReport(subs));
      } catch (err) {
        if (isBotBlocked(err)) {
          blockedUsers.add(userId);
          await this.pauseUser(userId);
          continue;
        }
        this.logger.error({ err }, `Quiet report failed for user ${userId}`);
        reportUserFacing(err, { userId: telegramId, action: 'daily', op: 'quiet-report' });
        continue;
      }
      sent++;
      // Delivered either way; a failed stamp only means the same note again next run.
      await this.subscriptions.markNotified(userId).catch((err: unknown) => {
        this.logger.error({ err }, `Quiet report sent but not stamped for user ${userId}`);
        reportUserFacing(err, { userId: telegramId, action: 'daily', op: 'quiet-report' });
      });
    }
    if (byUser.size > 0) this.logger.log(`Quiet report sent to ${sent}/${byUser.size} user(s)`);
  }

  /** Report a swallowed per-subscription failure — same who/where for every operation. */
  private report({
    err,
    sub,
    op,
    details,
  }: {
    err: unknown;
    sub: Subscription;
    op: ReportOp;
    details?: Record<string, string | number>;
  }): void {
    reportUserFacing(err, {
      userId: sub.user.telegramId,
      action: 'daily',
      url: sub.url,
      op,
      details: { id: sub.id, source: sub.source, ...details },
    });
  }

  /** Count a failed poll. Returns true when this failure ran the streak out — the pause itself
   *  waits for the run's source verdict (see pauseDead). */
  private async recordFailure(sub: Subscription): Promise<boolean> {
    await this.subscriptions.bumpFailures(sub.id);
    return streakThisRun(sub) >= MAX_CONSECUTIVE_FAILURES;
  }

  /**
   * Retire the subscriptions whose failure streak ran out — unless their whole source failed
   * this run.
   *
   * A broken adapter fails every poll of its source, and pausing on that would tell each of its
   * subscribers «Проверьте ссылку» — false, since the link is fine — and leave every one of them
   * to press ▶️ by hand. Only the owner can fix an adapter, and the outage alert already reaches
   * him. The streak keeps counting, so a dead link is retired on the first run that source answers
   * for somebody — and, past MAX_REPRIEVE_FAILURES, even if it never does.
   *
   * NOTE: the source verdict needs SOURCE_FAILURE_MIN_POLLS polls, so a source with fewer
   * subscriptions than that is still mass-paused (source-tally.ts carries that marker).
   */
  private async pauseDead(
    dead: Subscription[],
    outages: Set<SourceId>,
    blockedUsers: Set<string>,
  ): Promise<void> {
    for (const sub of dead) {
      // Already paused wholesale by the 403 path, and undeliverable anyway — pausing again
      // would double-count the metric and earn a second 403 for the notice. (The pause write
      // itself is idempotent; this guard is about the metric and the message.)
      if (blockedUsers.has(sub.userId)) continue;
      if (outages.has(sub.source) && streakThisRun(sub) < MAX_REPRIEVE_FAILURES) {
        this.logger.warn(
          `Kept subscription ${sub.id} — source ${sub.source} is down, not the link`,
        );
        continue;
      }
      // Isolated per subscription: one failing write must not strand the remaining pauses.
      await this.pauseDeadSubscription(sub).catch((err: unknown) => {
        this.logger.error({ err }, `Failed to retire dead subscription ${sub.id}`);
        this.report({ err, sub, op: 'pause' });
      });
    }
  }

  /** Pause one dead subscription and tell the user (and the owner) why. */
  private async pauseDeadSubscription(sub: Subscription): Promise<void> {
    // NOT MAX_CONSECUTIVE_FAILURES — a subscription held back by the source-outage reprieve is
    // retired at up to MAX_REPRIEVE_FAILURES, and quoting the threshold would report 5 for a
    // link that failed 15 times, in exactly the case the owner is trying to diagnose.
    const failures = streakThisRun(sub);
    // Pause first — only tell the user it's paused if the write actually stuck.
    await this.subscriptions.pause(sub.id);
    this.metrics.recordPause('dead');
    this.logger.log(`Paused dead subscription ${sub.id} after ${failures} failures`);
    // TODO [L]: the notice and the admin alert fan out one message per subscription, so a user at
    // the 50-subscription cap gets 50 near-identical notices in one run and the admin gets 50 too,
    // likely tripping Telegram's per-chat rate limit. Aggregate them per user and per run.
    await this.telegram
      .notify(sub.user.telegramId, deadSubscriptionNotice({ source: sub.source, url: sub.url }))
      .catch((err: unknown) => this.logger.warn({ err }, `Dead-link notice failed for ${sub.id}`));
    await this.notifyAdmin(
      `⏸ Подписка «${sub.source}» на паузе — неудачных опросов подряд: ${failures}.\n${sub.url}`,
    );
  }

  /**
   * Pause a link the source cannot watch as sent (one kept from before subscribe refused it, or
   * by an outage at subscribe) and tell the user why. At once, not after a failure streak: every
   * poll would answer the same, and «Проверьте ссылку» would be false — the link works.
   */
  private async pauseUnwatchable(
    sub: Subscription,
    err: UnsupportedSearchError | UnwatchableItemError,
  ): Promise<void> {
    // NOTE: bid.cars raises this only on its Copart/IAAI fallback, i.e. while bid.cars itself
    // answers 403 (PRODUCT_TECH.md). Should it open again, such a link becomes watchable — revisit.
    // Guarded: thrown, the failure would reach pollAll's catch and be tallied as a source success.
    // A pause that did not stick tells nobody «на паузе»; the next run retries it.
    try {
      await this.subscriptions.pause(sub.id);
    } catch (e) {
      this.logger.error({ err: e }, `Failed to pause unwatchable subscription ${sub.id}`);
      this.report({ err: e, sub, op: 'pause' });
      return;
    }
    this.metrics.recordPause('unwatchable');
    this.logger.log(`Paused unwatchable subscription ${sub.id}: ${err.message}`);
    await this.telegram
      .notify(
        sub.user.telegramId,
        `⏸ ${unwatchableNotice(err, sub)}\n\nПодписку поставил на паузу.`,
      )
      .catch((e: unknown) =>
        this.logger.warn({ err: e }, `Unwatchable notice failed for ${sub.id}`),
      );
    await this.notifyAdmin(`⏸ Подписка «${sub.source}» на паузе — ${err.name}.\n${sub.url}`);
  }

  /** Pause a user's subscriptions after a 403; a write failure must not abort the run. */
  private async pauseUser(userId: string): Promise<void> {
    try {
      const paused = await this.subscriptions.pauseAllForUser(userId);
      this.metrics.recordPause('blocked', paused);
      this.logger.log(`Paused ${paused} subscriptions for user ${userId} — undeliverable (403)`);
      await this.notifyAdmin(
        `⏸ Поставлено на паузу подписок: ${paused} (пользователь ${userId} заблокировал бота).`,
      );
    } catch (err) {
      this.logger.error({ err }, `Failed to pause user ${userId} after 403`);
      // NOTE: bare on purpose — `userId` here is our internal uuid, not a telegram id. Feeding
      // it to setUser would mix two id spaces and corrupt the affected-user counts.
      Sentry.captureException(err);
    }
  }
}
