import 'server-only';

import { supabaseAdmin } from '@/lib/supabase/admin';
import { SMS_MILESTONE_TYPES, type SmsEventType } from '@/lib/sms/config';

export type MilestoneState = 'pending' | 'queued' | 'sent' | 'failed' | 'delivered';

export type ShipmentSmsIndicators = {
  shipmentId: string;
  sentCount: number;
  milestones: Record<
    string,
    { state: MilestoneState; messageId?: string; sentAt?: string | null }
  >;
};

const EVENT_ORDER: SmsEventType[] = [...SMS_MILESTONE_TYPES];

function mapStatus(dbStatus: string): MilestoneState {
  if (dbStatus === 'delivered') return 'delivered';
  if (dbStatus === 'sent' || dbStatus === 'submitted') return 'sent';
  if (dbStatus === 'failed') return 'failed';
  if (dbStatus === 'queued' || dbStatus === 'claimed') return 'queued';
  return 'pending';
}

export async function getIndicatorsForShipments(
  shipmentIds: string[]
): Promise<Record<string, ShipmentSmsIndicators>> {
  if (!shipmentIds.length) return {};
  const { data: cycles } = await supabaseAdmin
    .from('sms_recipient_cycles')
    .select('id, econt_shipment_id')
    .in('econt_shipment_id', shipmentIds)
    .eq('status', 'active');

  const cycleByShipment = new Map<string, string>();
  for (const c of cycles ?? []) cycleByShipment.set(c.econt_shipment_id, c.id);

  const cycleIds = [...cycleByShipment.values()];
  type MsgRow = {
    id: string;
    recipient_cycle_id: string;
    econt_shipment_id: string | null;
    event_type: string;
    status: string;
    sent_at: string | null;
    mode: string;
  };

  let messages: MsgRow[] = [];
  if (cycleIds.length) {
    const { data } = await supabaseAdmin
      .from('sms_messages')
      .select('id, recipient_cycle_id, econt_shipment_id, event_type, status, sent_at, mode')
      .in('recipient_cycle_id', cycleIds)
      .in('event_type', EVENT_ORDER)
      .neq('mode', 'test');
    messages = (data ?? []) as MsgRow[];
  }

  const byCycleEvent = new Map<string, MsgRow>();
  for (const m of messages) {
    const key = `${m.recipient_cycle_id}:${m.event_type}`;
    byCycleEvent.set(key, m);
  }

  const out: Record<string, ShipmentSmsIndicators> = {};
  for (const shipmentId of shipmentIds) {
    const milestones: ShipmentSmsIndicators['milestones'] = {};
    let sentCount = 0;
    const cycleId = cycleByShipment.get(shipmentId);
    for (const ev of EVENT_ORDER) {
      const row = cycleId ? byCycleEvent.get(`${cycleId}:${ev}`) : undefined;
      const state = row ? mapStatus(row.status) : 'pending';
      if (state === 'sent' || state === 'delivered') sentCount += 1;
      milestones[ev] = {
        state,
        messageId: row?.id,
        sentAt: row?.sent_at,
      };
    }
    out[shipmentId] = { shipmentId, sentCount, milestones };
  }
  return out;
}