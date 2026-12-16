import { describe, expect, it } from 'vitest';
import { buildOrdersForDayReport } from '@/lib/admin/orders-for-day';

describe('buildOrdersForDayReport', () => {
  it('aggregates products and sizes for the day', () => {
    const report = buildOrdersForDayReport({
      dayLabel: 'test',
      dayKey: '2026-12-16',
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
});