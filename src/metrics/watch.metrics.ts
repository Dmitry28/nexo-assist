import { Injectable } from '@nestjs/common';
import type { Counter, Gauge } from '@prometheus-io/client';
import { InjectMetric } from '@willsoto/nestjs-prometheus';

// Product metric names — kept together so the scheduler stays free of metric plumbing.
export const DELIVERIES_TOTAL = 'nexo_deliveries_total';
export const POLL_ERRORS_TOTAL = 'nexo_poll_errors_total';
export const SUBSCRIPTIONS_PAUSED_TOTAL = 'nexo_subscriptions_paused_total';
export const PHOTO_FALLBACKS_TOTAL = 'nexo_photo_fallbacks_total';
export const USERS = 'nexo_users';
export const ACTIVE_SUBSCRIPTIONS = 'nexo_active_subscriptions';

/** Why a subscription was auto-paused — a label on SUBSCRIPTIONS_PAUSED_TOTAL. */
export type PauseReason = 'blocked' | 'dead' | 'unwatchable';

/** Thin facade over the product Prometheus metrics — semantic methods, one place for names. */
@Injectable()
export class WatchMetrics {
  constructor(
    @InjectMetric(DELIVERIES_TOTAL) private readonly deliveries: Counter<string>,
    @InjectMetric(POLL_ERRORS_TOTAL) private readonly pollErrors: Counter<string>,
    @InjectMetric(SUBSCRIPTIONS_PAUSED_TOTAL) private readonly paused: Counter<string>,
    @InjectMetric(PHOTO_FALLBACKS_TOTAL) private readonly photoFallbacks: Counter<string>,
    @InjectMetric(USERS) private readonly users: Gauge<string>,
    @InjectMetric(ACTIVE_SUBSCRIPTIONS) private readonly activeSubscriptions: Gauge<string>,
  ) {}

  recordDelivery(source: string): void {
    this.deliveries.inc({ source });
  }

  recordPollError(source: string): void {
    this.pollErrors.inc({ source });
  }

  /**
   * A card whose photos Telegram refused and which went out as text instead. Counted rather than
   * only logged: one occurrence is a third-party hiccup nobody acts on, while a rate climbing to
   * every card is a broken image source — and a pod's log cannot tell those apart.
   */
  recordPhotoFallback(): void {
    this.photoFallbacks.inc();
  }

  recordPause(reason: PauseReason, count = 1): void {
    this.paused.inc({ reason }, count);
  }

  /** Snapshot of current totals — set once per run. */
  setTotals({ users, activeSubscriptions }: { users: number; activeSubscriptions: number }): void {
    this.users.set(users);
    this.activeSubscriptions.set(activeSubscriptions);
  }
}
