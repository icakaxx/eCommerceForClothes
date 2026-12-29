/** Scheduling and office-wait rules. Pure functions — no Econt calls. */

/** Keep each Vercel invocation under ~50s (DB + Econt + dwell refresh). */
export const TRACKING_SYNC_MAX_PER_RUN = 8;

export const SYNC_INTERVALS_MS = {
  active: 5 * 60 * 1000,
  deliveredIncomplete: 10 * 60 * 1000,
  deliveredComplete: 6 * 60 * 60 * 1000,
  paymentReport: 30 * 60 * 1000,
  /** Stale if sync did not finish (e.g. Vercel timeout); real runs should complete in under ~60s. */
  lockLease: 2 * 60 * 1000,
} as const;

const ACTIVE = new Set(['prepared', 'accepted', 'in_transit', 'in_office', 'out_for_delivery', 'returning']);

export type SyncCandidate = {
  id: string;
  normalizedStatus: string | null;
  lastSuccessfulSyncAt: string | null;
  createdAt?: string | null;
  collectedCod: number | null;
  paidCod: number | null;
};

const YOUNG_LABEL_MS = 21 * 24 * 60 * 60 * 1000;

function isYoungLabel(row: SyncCandidate, now: Date): boolean {
  if (!row.createdAt) return false;
  const created = new Date(row.createdAt).getTime();
  if (Number.isNaN(created)) return false;
  return now.getTime() - created <= YOUNG_LABEL_MS;
}

/** Labels often stay `unknown` until the next Econt poll — treat recent ones as high priority. */
export function isStaleUnknownLabel(row: SyncCandidate, now: Date): boolean {
  if (row.normalizedStatus !== 'unknown') return false;
  if (!row.lastSuccessfulSyncAt) return isYoungLabel(row, now);
  const last = new Date(row.lastSuccessfulSyncAt).getTime();
  if (Number.isNaN(last)) return isYoungLabel(row, now);
  return isYoungLabel(row, now) || now.getTime() - last >= 2 * 60 * 60 * 1000;
}

export function financialDataComplete(row: Pick<SyncCandidate, 'collectedCod' | 'paidCod'>): boolean {
  return row.collectedCod !== null && row.paidCod !== null;
}

export function syncIntervalMs(row: SyncCandidate): number {
  if (row.normalizedStatus === 'delivered' && financialDataComplete(row)) {
    return SYNC_INTERVALS_MS.deliveredComplete;
  }
  if (row.normalizedStatus === 'delivered') {
    return SYNC_INTERVALS_MS.deliveredIncomplete;
  }
  if (row.normalizedStatus && ACTIVE.has(row.normalizedStatus)) {
    return SYNC_INTERVALS_MS.active;
  }
  if (isStaleUnknownLabel(row, new Date())) {
    return SYNC_INTERVALS_MS.active;
  }
  return SYNC_INTERVALS_MS.deliveredIncomplete;
}

export function isSyncDue(row: SyncCandidate, now: Date): boolean {
  if (!row.lastSuccessfulSyncAt) return true;
  const last = new Date(row.lastSuccessfulSyncAt).getTime();
  if (Number.isNaN(last)) return true;
  return now.getTime() - last >= syncIntervalMs(row);
}

export function isPaymentReportDue(lastStartedAt: string | null, now: Date): boolean {
  if (!lastStartedAt) return true;
  const last = new Date(lastStartedAt).getTime();
  if (Number.isNaN(last)) return true;
  return now.getTime() - last >= SYNC_INTERVALS_MS.paymentReport;
}

/** Labels from the last few days (e.g. bulk 28.12) must sync often or SMS never sees `in_office`. */
export function isRecentUndeliveredLabel(row: SyncCandidate, now: Date): boolean {
  if (!row.createdAt) return false;
  const created = new Date(row.createdAt).getTime();
  if (Number.isNaN(created)) return false;
  if (now.getTime() - created > 7 * 24 * 60 * 60 * 1000) return false;
  const s = row.normalizedStatus;
  if (s === 'delivered' || s === 'returned' || s === 'cancelled') return false;
  return true;
}

export function priorityRank(row: SyncCandidate, now: Date): number {
  const status = row.normalizedStatus;
  if (isRecentUndeliveredLabel(row, now)) return -1;
  if (isStaleUnknownLabel(row, now)) return 0;
  if (status && ACTIVE.has(status) && status !== 'returning') return 0;
  if (status === 'returning') return 1;
  if (status === 'delivered') return 2;
  return 3;
}

export function selectDueShipmentIds(rows: SyncCandidate[], now: Date, limit = 40): string[] {
  return rows
    .filter((row) => isSyncDue(row, now))
    .sort((a, b) => {
      const pr = priorityRank(a, now) - priorityRank(b, now);
      if (pr !== 0) return pr;
      const la = a.lastSuccessfulSyncAt ? new Date(a.lastSuccessfulSyncAt).getTime() : 0;
      const lb = b.lastSuccessfulSyncAt ? new Date(b.lastSuccessfulSyncAt).getTime() : 0;
      return la - lb;
    })
    .slice(0, limit)
    .map((row) => row.id);
}

export function officeWaitDays(arrivalIso: string | null, now: Date): number | null {
  if (!arrivalIso) return null;
  const arrival = new Date(arrivalIso).getTime();
  if (Number.isNaN(arrival)) return null;
  const ms = now.getTime() - arrival;
  if (ms < 0) return 0;
  return Math.floor(ms / (24 * 60 * 60 * 1000));
}

export function officeWaitPriority(days: number | null): 'unknown' | 'ok' | 'watch' | 'contact' | 'high' {
  if (days === null) return 'unknown';
  if (days >= 4) return 'high';
  if (days >= 3) return 'contact';
  if (days >= 2) return 'watch';
  return 'ok';
}

export function csvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const safe = /^[=+\-@]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}
