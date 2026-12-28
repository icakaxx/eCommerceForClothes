'use client';

import { useCallback, useEffect, useState } from 'react';
import { adminAuthHeaders } from '@/lib/admin-auth-headers';

const LABELS = ['1', '2', '3', '4', '5'] as const;
const EVENT_KEYS = [
  'accepted',
  'arrived_office',
  'dwell_day_1',
  'dwell_day_2',
  'dwell_day_3',
] as const;

type MilestoneState = 'pending' | 'queued' | 'sent' | 'failed' | 'delivered';

const STATE_CLASS: Record<MilestoneState, string> = {
  pending: 'bg-gray-200 text-gray-600',
  queued: 'bg-amber-200 text-amber-900',
  sent: 'bg-green-600 text-white',
  delivered: 'bg-blue-600 text-white',
  failed: 'bg-red-600 text-white',
};

export type SmsStripData = {
  sentCount: number;
  milestones: Record<string, { state: MilestoneState; messageId?: string }>;
};

export function SmsMilestoneStrip({
  shipmentId,
  data: preloaded,
  onOpenMessage,
  linkToSmsAdmin,
}: {
  shipmentId: string;
  data?: SmsStripData | null;
  onOpenMessage?: (messageId: string, eventKey: string) => void;
  /** @default true for forward queue backward compatibility */
  linkToSmsAdmin?: boolean;
}) {
  const [data, setData] = useState<SmsStripData | null>(preloaded ?? null);

  const load = useCallback(async () => {
    if (preloaded) return;
    const res = await fetch(`/api/admin/sms/indicators?shipmentIds=${encodeURIComponent(shipmentId)}`, {
      headers: await adminAuthHeaders(),
    });
    const json = await res.json();
    if (json.success && json.indicators?.[shipmentId]) {
      setData(json.indicators[shipmentId]);
    }
  }, [preloaded, shipmentId]);

  useEffect(() => {
    if (preloaded) {
      setData(preloaded);
      return;
    }
    void load();
  }, [load, preloaded]);

  if (!data) return <span className="text-xs text-gray-400">…</span>;

  const strip = (
    <>
      <span className="flex gap-0.5">
        {EVENT_KEYS.map((key, i) => {
          const st = data.milestones[key]?.state ?? 'pending';
          const messageId = data.milestones[key]?.messageId;
          const pill = (
            <span
              className={`inline-flex h-5 min-w-[1.25rem] items-center justify-center rounded px-1 text-[10px] font-semibold ${STATE_CLASS[st]}`}
            >
              {LABELS[i]}
            </span>
          );
          if (messageId && onOpenMessage) {
            return (
              <button
                key={key}
                type="button"
                className="cursor-pointer"
                title={`SMS ${i + 1}: ${st}`}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onOpenMessage(messageId, key);
                }}
              >
                {pill}
              </button>
            );
          }
          return (
            <span key={key} title={`SMS ${i + 1}: ${st}`}>
              {pill}
            </span>
          );
        })}
      </span>
      <span className="text-[10px] text-gray-500">{data.sentCount}/5</span>
    </>
  );

  if (linkToSmsAdmin !== false && !onOpenMessage) {
    return (
      <a href="/admin/sms" className="inline-flex flex-col items-start gap-0.5" title="СМСи — виж таб СМСи">
        {strip}
      </a>
    );
  }

  return <span className="inline-flex flex-col items-start gap-0.5">{strip}</span>;
}