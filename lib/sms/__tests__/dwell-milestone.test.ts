import { describe, expect, it } from 'vitest';
import { dwellMilestoneForBusinessDay } from '@/lib/sms/dwell-milestone';

describe('dwellMilestoneForBusinessDay', () => {
  it('maps exact business days only', () => {
    expect(dwellMilestoneForBusinessDay(1)).toBe('dwell_day_1');
    expect(dwellMilestoneForBusinessDay(2)).toBe('dwell_day_2');
    expect(dwellMilestoneForBusinessDay(3)).toBe('dwell_day_3');
  });

  it('returns null beyond day 3', () => {
    expect(dwellMilestoneForBusinessDay(0)).toBeNull();
    expect(dwellMilestoneForBusinessDay(4)).toBeNull();
    expect(dwellMilestoneForBusinessDay(12)).toBeNull();
  });
});