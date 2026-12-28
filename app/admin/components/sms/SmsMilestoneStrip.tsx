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

export function SmsMilestoneStrip({ shipmentId }: { shipmentId: string }) {
  const [data, setData] = useState<{ sentCount: number; milestones: Record<string, { state: MilestoneState }> } | null>(
    null
  );

  const load = useCallback(async () => {
    const res = await fetch(`/api/admin/sms/indicators?shipmentIds=${encodeURIComponent(shipmentId)}`, {
      headers: await adminAuthHeaders(),
    });
    const json = await res.json();
    if (json.success && json.indicators?.[shipmentId]) {
      setData(json.indicators[shipmentId]);
    }
  }, [shipmentId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!data) return <span className="text-xs text-gray-400">…</span>;

  return (
    <a
      href="/admin/sms"
      className="inline-flex flex-col items-start gap-0.5"
      title="СМСи — виж таб СМСи"
    >
      <span className="flex gap-0.5">
        {EVENT_KEYS.map((key, i) => {
          const st = data.milestones[key]?.state ?? 'pending';
          return (
            <span
              key={key}
              className={`inline-flex h-5 min-w-[1.25rem] items-center justify-center rounded px-1 text-[10px] font-semibold ${STATE_CLASS[st]}`}
            >
              {LABELS[i]}
            </span>
          );
        })}
      </span>
      <span className="text-[10px] text-gray-500">{data.sentCount}/5</span>
    </a>
  );
}