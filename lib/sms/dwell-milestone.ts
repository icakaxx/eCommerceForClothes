import type { SmsEventType } from '@/lib/sms/config';

/** Mutually exclusive dwell reminders: exact business day 1→SMS3, 2→SMS4, 3→SMS5. */
export function dwellMilestoneForBusinessDay(dwell: number): SmsEventType | null {
  if (dwell === 1) return 'dwell_day_1';
  if (dwell === 2) return 'dwell_day_2';
  if (dwell === 3) return 'dwell_day_3';
  return null;
}