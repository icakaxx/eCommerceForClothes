/**
 * Business dwell days: Mon–Sat count, Sun excluded. Uses Europe/Sofia local dates.
 */

const SOFIA = 'Europe/Sofia';

function localDateParts(iso: Date | string, tz = SOFIA): { y: number; m: number; d: number; dow: number } {
  const date = typeof iso === 'string' ? new Date(iso) : iso;
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const parts = fmt.formatToParts(date);
  const y = Number(parts.find((p) => p.type === 'year')?.value);
  const m = Number(parts.find((p) => p.type === 'month')?.value);
  const d = Number(parts.find((p) => p.type === 'day')?.value);
  const weekday = new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short' }).format(date);
  const map: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return { y, m, d, dow: map[weekday] ?? 0 };
}

function dateKey(p: { y: number; m: number; d: number }): string {
  return `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`;
}

function addLocalDays(anchor: Date | string, days: number, tz = SOFIA): string {
  const start = localDateParts(anchor, tz);
  const utc = new Date(Date.UTC(start.y, start.m - 1, start.d));
  utc.setUTCDate(utc.getUTCDate() + days);
  return dateKey({ y: utc.getUTCFullYear(), m: utc.getUTCMonth() + 1, d: utc.getUTCDate() });
}

function isCountableDay(key: string, holidays: Set<string>): boolean {
  if (holidays.has(key)) return false;
  const [y, m, d] = key.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  if (dow === 0) return false;
  return true;
}

/** Days since arrival (day 0 = arrival date). Mon–Sat count toward dwell; Sun and holidays do not advance. */
export function businessDwellDaysSince(
  arrivalIso: string,
  now: Date = new Date(),
  holidayDates: string[] = []
): number {
  const holidays = new Set(holidayDates);
  const arrivalKey = dateKey(localDateParts(arrivalIso));
  const nowKey = dateKey(localDateParts(now));
  if (nowKey < arrivalKey) return 0;

  let cursor = arrivalKey;
  let dwell = 0;
  const guard = 400;
  let steps = 0;
  while (cursor < nowKey && steps < guard) {
    const next = addLocalDays(cursor, 1);
    if (isCountableDay(next, holidays) && next <= nowKey) {
      dwell += 1;
    }
    cursor = next;
    steps += 1;
  }
  return dwell;
}

export function sofiaLocalTime(now = new Date()): {
  hours: number;
  minutes: number;
  dateKey: string;
  dayOfWeek: number;
} {
  const parts = localDateParts(now);
  const timeFmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: SOFIA,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const [hours, minutes] = timeFmt.format(now).split(':').map(Number);
  return { hours, minutes, dateKey: dateKey(parts), dayOfWeek: parts.dow };
}

export function isWithinSendWindow(
  start: string,
  end: string,
  now = new Date()
): boolean {
  const { hours, minutes } = sofiaLocalTime(now);
  const current = hours * 60 + minutes;
  const [sh, sm] = start.split(':').map(Number);
  const [eh, em] = end.split(':').map(Number);
  const startM = sh * 60 + sm;
  const endM = eh * 60 + em;
  return current >= startM && current <= endM;
}