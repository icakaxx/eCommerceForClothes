import { isWithinSendWindow, sofiaLocalTime } from '@/lib/sms/business-calendar';

const SOFIA = 'Europe/Sofia';

function parseHm(hm: string): { h: number; m: number } {
  const [h, m] = hm.split(':').map(Number);
  return { h: h || 0, m: m || 0 };
}

function sofiaWallToUtc(dateKey: string, hm: string): Date {
  const { h, m } = parseHm(hm);
  const [y, mo, d] = dateKey.split('-').map(Number);
  const guess = new Date(`${dateKey}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00+02:00`);
  if (!Number.isNaN(guess.getTime())) return guess;
  return new Date(Date.UTC(y, mo - 1, d, h - 2, m));
}

/** SMS 1/2: as soon as confirmed, but respect send window (defer to window start). */
export function scheduleForImmediateMilestone(
  now: Date,
  sendWindowStart: string,
  sendWindowEnd: string
): Date {
  if (isWithinSendWindow(sendWindowStart, sendWindowEnd, now)) return now;
  const local = sofiaLocalTime(now);
  const { h, m } = parseHm(sendWindowStart);
  let targetKey = local.dateKey;
  const { hours, minutes } = sofiaLocalTime(now);
  if (hours > h || (hours === h && minutes >= m)) {
    const [y, mo, d] = targetKey.split('-').map(Number);
    const utc = new Date(Date.UTC(y, mo - 1, d));
    utc.setUTCDate(utc.getUTCDate() + 1);
    targetKey = `${utc.getUTCFullYear()}-${String(utc.getUTCMonth() + 1).padStart(2, '0')}-${String(utc.getUTCDate()).padStart(2, '0')}`;
  }
  return sofiaWallToUtc(targetKey, sendWindowStart);
}

/** Dwell SMS 3–5: at reminder_time or later same day, within send window. */
export function scheduleForDwellReminder(
  now: Date,
  reminderTime: string,
  sendWindowStart: string,
  sendWindowEnd: string
): Date {
  const local = sofiaLocalTime(now);
  if (local.dayOfWeek === 0) {
    const [y, mo, d] = local.dateKey.split('-').map(Number);
    const utc = new Date(Date.UTC(y, mo - 1, d));
    utc.setUTCDate(utc.getUTCDate() + 1);
    const monKey = `${utc.getUTCFullYear()}-${String(utc.getUTCMonth() + 1).padStart(2, '0')}-${String(utc.getUTCDate()).padStart(2, '0')}`;
    return sofiaWallToUtc(monKey, reminderTime);
  }

  const slot = sofiaWallToUtc(local.dateKey, reminderTime);
  if (now < slot) return slot;

  if (isWithinSendWindow(sendWindowStart, sendWindowEnd, now)) return now;

  const { h, m } = parseHm(sendWindowStart);
  if (now < sofiaWallToUtc(local.dateKey, sendWindowStart)) {
    return sofiaWallToUtc(local.dateKey, sendWindowStart);
  }
  void h;
  void m;
  const [y, mo, d] = local.dateKey.split('-').map(Number);
  const utc = new Date(Date.UTC(y, mo - 1, d));
  utc.setUTCDate(utc.getUTCDate() + 1);
  const nextKey = `${utc.getUTCFullYear()}-${String(utc.getUTCMonth() + 1).padStart(2, '0')}-${String(utc.getUTCDate()).padStart(2, '0')}`;
  return sofiaWallToUtc(nextKey, sendWindowStart);
}

export function isAfterActivation(
  eventIso: string | null | undefined,
  watermarkIso: string | null | undefined
): boolean {
  if (!watermarkIso) return true;
  if (!eventIso) return false;
  return new Date(eventIso) >= new Date(watermarkIso);
}