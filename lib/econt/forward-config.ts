import 'server-only';

export { FORWARD_INTERNAL_STATUSES, type ForwardInternalStatus } from '@/lib/econt/forward-labels';

export function forwardDwellThresholdHours(): number {
  const raw = process.env.ECONT_FORWARD_DWELL_HOURS;
  const n = raw ? Number(raw) : 72;
  if (!Number.isFinite(n) || n < 1) return 72;
  return Math.min(24 * 30, Math.floor(n));
}

export function forwardModuleEnabled(): boolean {
  return process.env.ECONT_FORWARD_ENABLED !== 'false';
}