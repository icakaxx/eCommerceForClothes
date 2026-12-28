import 'server-only';

import { SMS_MILESTONE_TYPES, type SmsEventType } from '@/lib/sms/config';
import type { MilestoneDetail } from '@/lib/sms/indicators';
import { scheduleForDwellReminder, scheduleForImmediateMilestone } from '@/lib/sms/scheduling';

const LABELS: Record<SmsEventType, string> = {
  accepted: 'SMS 1 — Предадена на Еконт',
  arrived_office: 'SMS 2 — Пристигнала в офис',
  dwell_day_1: 'SMS 3 — 1 ден престой',
  dwell_day_2: 'SMS 4 — 2 дни престой',
  dwell_day_3: 'SMS 5 — 3 дни престой',
  report: 'Дневен отчет',
  test: 'Тест',
};

export type NextSmsPreview = {
  eventType: SmsEventType | null;
  label: string | null;
  expectedAt: string | null;
  source: 'queued' | 'predicted' | 'none';
};

export function deriveNextSmsPreview(params: {
  milestones: Record<string, MilestoneDetail>;
  remindersPausedUntil: string | null;
  now?: Date;
  sendWindowStart: string;
  sendWindowEnd: string;
  reminderTime: string;
}): NextSmsPreview {
  const now = params.now ?? new Date();
  if (params.remindersPausedUntil && new Date(params.remindersPausedUntil) > now) {
    return { eventType: null, label: 'Напомнянията са паузирани', expectedAt: params.remindersPausedUntil, source: 'none' };
  }

  for (const ev of SMS_MILESTONE_TYPES) {
    const m = params.milestones[ev];
    if (!m) continue;
    if (m.state === 'queued' && m.scheduledAt) {
      return {
        eventType: ev,
        label: LABELS[ev],
        expectedAt: m.scheduledAt,
        source: 'queued',
      };
    }
    if (m.state === 'sent' || m.state === 'delivered' || m.state === 'failed') continue;
    if (m.state === 'pending') {
      const predicted =
        ev === 'accepted' || ev === 'arrived_office'
          ? scheduleForImmediateMilestone(now, params.sendWindowStart, params.sendWindowEnd)
          : scheduleForDwellReminder(now, params.reminderTime, params.sendWindowStart, params.sendWindowEnd);
      return {
        eventType: ev,
        label: LABELS[ev],
        expectedAt: predicted.toISOString(),
        source: 'predicted',
      };
    }
  }

  return { eventType: null, label: null, expectedAt: null, source: 'none' };
}