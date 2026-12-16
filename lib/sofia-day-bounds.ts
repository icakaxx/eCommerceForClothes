const SOFIA = 'Europe/Sofia';

function formatYmdInZone(date: Date, timeZone: string): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    })
      .formatToParts(date)
      .map((p) => [p.type, p.value])
  );
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function addCalendarDays(ymd: string, days: number): string {
  const [y, m, d] = ymd.split('-').map((x) => parseInt(x, 10));
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** UTC instant of 00:00 on `ymd` in the given IANA zone. */
export function startOfCalendarDayInZone(ymd: string, timeZone: string): Date {
  let t = Date.parse(`${ymd}T00:00:00Z`) - 12 * 3600_000;
  for (let i = 0; i < 96; i++) {
    const localYmd = formatYmdInZone(new Date(t), timeZone);
    const hour = parseInt(
      new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', hour12: false }).format(new Date(t)),
      10
    );
    if (localYmd === ymd && hour === 0) return new Date(t);
    if (localYmd > ymd || (localYmd === ymd && hour > 0)) t -= 30 * 60_000;
    else t += 30 * 60_000;
  }
  return new Date(t);
}

export function sofiaDayBounds(reference = new Date()) {
  const dayKey = formatYmdInZone(reference, SOFIA);
  const labelBg = reference.toLocaleDateString('bg-BG', {
    timeZone: SOFIA,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  const from = startOfCalendarDayInZone(dayKey, SOFIA);
  const to = startOfCalendarDayInZone(addCalendarDays(dayKey, 1), SOFIA);
  return { from: from.toISOString(), to: to.toISOString(), dayKey, labelBg, timeZone: SOFIA };
}

export function sofiaHourFromIso(iso: string): number {
  return parseInt(
    new Intl.DateTimeFormat('en-GB', { timeZone: SOFIA, hour: '2-digit', hour12: false }).format(
      new Date(iso)
    ),
    10
  );
}