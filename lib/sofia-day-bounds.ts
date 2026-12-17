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

export function formatYmdSofia(date: Date): string {
  return formatYmdInZone(date, SOFIA);
}

function formatRangeLabelBg(startYmd: string, endYmd: string): string {
  const fmt = (ymd: string) => {
    const [y, m, d] = ymd.split('-').map((x) => parseInt(x, 10));
    const ref = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
    return ref.toLocaleDateString('bg-BG', {
      timeZone: SOFIA,
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  };
  if (startYmd === endYmd) {
    const [y, m, d] = startYmd.split('-').map((x) => parseInt(x, 10));
    const ref = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
    return ref.toLocaleDateString('bg-BG', {
      timeZone: SOFIA,
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  }
  return `${fmt(startYmd)} – ${fmt(endYmd)}`;
}

export type OrdersReportWindowMode = 'last24h' | 'singleDay' | 'multiDay';

export type OrdersReportWindow = {
  from: string;
  to: string;
  /** Use with `.gte(from)` and `.lt(to)` for calendar ranges; `.lte(to)` when `inclusiveEnd` is true. */
  inclusiveEnd: boolean;
  labelBg: string;
  rangeKey: string;
  mode: OrdersReportWindowMode;
  startDate: string | null;
  endDate: string | null;
  timeZone: string;
};

export function resolveOrdersReportWindow(params: {
  range?: string | null;
  start?: string | null;
  end?: string | null;
  day?: string | null;
  now?: Date;
}): OrdersReportWindow {
  const now = params.now ?? new Date();
  const ymdRe = /^\d{4}-\d{2}-\d{2}$/;

  const start = params.start?.trim();
  const end = params.end?.trim();

  if (start || end) {
    if (!start || !end || !ymdRe.test(start) || !ymdRe.test(end)) {
      throw new Error('INVALID_RANGE');
    }
    if (start > end) throw new Error('INVALID_RANGE_ORDER');

    const fromDate = startOfCalendarDayInZone(start, SOFIA);
    const toDate = startOfCalendarDayInZone(addCalendarDays(end, 1), SOFIA);
    const mode: OrdersReportWindowMode = start === end ? 'singleDay' : 'multiDay';

    return {
      from: fromDate.toISOString(),
      to: toDate.toISOString(),
      inclusiveEnd: false,
      labelBg: formatRangeLabelBg(start, end),
      rangeKey: `${start}_${end}`,
      mode,
      startDate: start,
      endDate: end,
      timeZone: SOFIA,
    };
  }

  if (params.day && ymdRe.test(params.day)) {
    const bounds = sofiaDayBounds(new Date(`${params.day}T12:00:00Z`));
    return {
      from: bounds.from,
      to: bounds.to,
      inclusiveEnd: false,
      labelBg: bounds.labelBg,
      rangeKey: bounds.dayKey,
      mode: 'singleDay',
      startDate: bounds.dayKey,
      endDate: bounds.dayKey,
      timeZone: SOFIA,
    };
  }

  if (params.range === 'last24h' || !params.range) {
    const toDate = now;
    const fromDate = new Date(now.getTime() - 24 * 3600_000);
    return {
      from: fromDate.toISOString(),
      to: toDate.toISOString(),
      inclusiveEnd: true,
      labelBg: 'Последните 24 часа',
      rangeKey: 'last24h',
      mode: 'last24h',
      startDate: formatYmdSofia(fromDate),
      endDate: formatYmdSofia(toDate),
      timeZone: SOFIA,
    };
  }

  throw new Error('INVALID_RANGE');
}