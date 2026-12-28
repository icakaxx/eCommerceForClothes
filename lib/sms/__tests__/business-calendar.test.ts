import { describe, expect, it } from 'vitest';
import { businessDwellDaysSince, isWithinSendWindow } from '@/lib/sms/business-calendar';

describe('businessDwellDaysSince', () => {
  it('does not count Sunday between arrival and now', () => {
    const arrival = '2025-12-26T10:00:00+02:00';
    const now = new Date('2025-12-28T12:00:00+02:00');
    const dwell = businessDwellDaysSince(arrival, now, []);
    expect(dwell).toBe(1);
  });

  it('respects send window defaults', () => {
    const midday = new Date('2025-06-01T12:00:00+03:00');
    expect(isWithinSendWindow('09:00', '20:00', midday)).toBe(true);
  });
});