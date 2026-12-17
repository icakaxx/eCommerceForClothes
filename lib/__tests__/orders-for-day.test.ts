import { describe, expect, it } from 'vitest';
import { buildOrdersForDayReport } from '@/lib/admin/orders-for-day';
import { resolveOrdersReportWindow } from '@/lib/sofia-day-bounds';

describe('buildOrdersForDayReport', () => {
  it('aggregates products and sizes for the day', () => {
    const window = resolveOrdersReportWindow({ day: '2026-12-16' });
    const report = buildOrdersForDayReport({
      dayLabel: 'test',
      dayKey: '2026-12-16',
      window,
      orders: [
        { orderid: 'A', createdat: '2026-12-16T08:00:00.000Z', total: 50 },
        { orderid: 'B', createdat: '2026-12-16T10:00:00.000Z', total: 30 },
      ],
      items: [
        {
          orderid: 'A',
          quantity: 1,
          products: { name: 'Shirt' },
          selected_size: 'L',
        },
        {
          orderid: 'B',
          quantity: 2,
          products: { name: 'Shirt' },
          selected_size: 'M',
        },
      ],
    });

    expect(report.orderCount).toBe(2);
    expect(report.totalUnits).toBe(3);
    expect(report.tableRows).toHaveLength(2);
    const shirtL = report.tableRows.find((r) => r.size === 'L');
    expect(shirtL?.units).toBe(1);
    expect(report.productBars[0]?.name).toBe('Shirt');
    expect(report.productBars[0]?.units).toBe(3);
  });

  it('uses daily buckets for multi-day ranges', () => {
    const window = resolveOrdersReportWindow({ start: '2026-12-15', end: '2026-12-16' });
    const report = buildOrdersForDayReport({
      dayLabel: 'range',
      dayKey: '2026-12-15_2026-12-16',
      window,
      orders: [
        { orderid: 'A', createdat: '2026-12-15T12:00:00.000Z', total: 10 },
        { orderid: 'B', createdat: '2026-12-16T12:00:00.000Z', total: 20 },
      ],
      items: [
        { orderid: 'A', quantity: 1, products: { name: 'Hat' } },
        { orderid: 'B', quantity: 2, products: { name: 'Hat' } },
      ],
    });
    expect(report.timelineKind).toBe('daily');
    expect(report.hourly).toHaveLength(2);
    expect(report.hourly[0]?.orders).toBe(1);
    expect(report.hourly[1]?.orders).toBe(1);
  });
});