import 'server-only';

import { supabaseAdmin } from '@/lib/supabase/admin';
import { loadShipmentSmsContext } from '@/lib/sms/shipment-context';

export async function ensureActiveRecipientCycle(shipmentId: string): Promise<string | null> {
  const { data: existing } = await supabaseAdmin
    .from('sms_recipient_cycles')
    .select('id')
    .eq('econt_shipment_id', shipmentId)
    .eq('status', 'active')
    .maybeSingle();
  if (existing?.id) return existing.id;

  const ctx = await loadShipmentSmsContext(shipmentId);
  if (!ctx) return null;

  const { data: created, error } = await supabaseAdmin
    .from('sms_recipient_cycles')
    .insert({
      econt_shipment_id: shipmentId,
      order_id: ctx.orderId,
      shipment_number: ctx.shipmentNumber,
      phone_e164: ctx.phoneE164,
      office_name: ctx.officeName,
      status: 'active',
    })
    .select('id')
    .single();
  if (error) return null;
  return created.id;
}

/** End active cycle, cancel queued messages, start new cycle (forwarding / recipient change). */
export async function rotateRecipientCycle(shipmentId: string, reason: string): Promise<string | null> {
  const { data: active } = await supabaseAdmin
    .from('sms_recipient_cycles')
    .select('id')
    .eq('econt_shipment_id', shipmentId)
    .eq('status', 'active')
    .maybeSingle();

  if (active?.id) {
    await supabaseAdmin
      .from('sms_recipient_cycles')
      .update({
        status: 'superseded',
        ended_at: new Date().toISOString(),
        pause_reason: reason,
        updated_at: new Date().toISOString(),
      })
      .eq('id', active.id);

    await supabaseAdmin
      .from('sms_messages')
      .update({ status: 'cancelled', updated_at: new Date().toISOString() })
      .eq('recipient_cycle_id', active.id)
      .in('status', ['queued', 'claimed']);
  }

  const ctx = await loadShipmentSmsContext(shipmentId);
  if (!ctx) return null;

  const revision = active ? 2 : 1;
  const { data: created } = await supabaseAdmin
    .from('sms_recipient_cycles')
    .insert({
      econt_shipment_id: shipmentId,
      order_id: ctx.orderId,
      shipment_number: ctx.shipmentNumber,
      phone_e164: ctx.phoneE164,
      office_name: ctx.officeName,
      status: 'active',
      cycle_revision: revision,
      superseded_by: null,
    })
    .select('id')
    .single();

  if (active?.id && created?.id) {
    await supabaseAdmin
      .from('sms_recipient_cycles')
      .update({ superseded_by: created.id })
      .eq('id', active.id);
  }

  return created?.id ?? null;
}

export async function pauseCycleReminders(
  cycleId: string,
  untilIso: string,
  reason: string
): Promise<void> {
  await supabaseAdmin
    .from('sms_recipient_cycles')
    .update({
      reminders_paused_until: untilIso,
      pause_reason: reason,
      updated_at: new Date().toISOString(),
    })
    .eq('id', cycleId);
}