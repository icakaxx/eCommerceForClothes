import 'server-only';

import { supabaseAdmin } from '@/lib/supabase/admin';
import { shipmentOrderEmbed } from '@/lib/econt/supabase-relations';
import { toE164 } from '@/lib/phone/phone-utils';
import {
  buildPaymentBlock,
  formatMoneyEur,
  renderTemplate,
  type TemplateContext,
} from '@/lib/sms/template-render';
import { getSmsSettings, ensureSmsTemplatesSeeded } from '@/lib/sms/settings';
import { DEFAULT_TEMPLATE_BODIES } from '@/lib/sms/template-defaults';
import type { SmsEventType } from '@/lib/sms/config';

export type ShipmentSmsContext = {
  shipmentId: string;
  orderId: string | null;
  shipmentNumber: string | null;
  normalized: string | null;
  receiverSnapshot: Record<string, unknown> | null;
  officeName: string | null;
  officeDwellStartedAt: string | null;
  phoneE164: string | null;
  customerName: string | null;
  productsLine: string;
  codAmount: number | null;
  shippingAmount: number | null;
  totalDue: number | null;
  receiverPaysShipping: boolean;
  isOfficeDelivery: boolean;
};

function compactProductsFromOrder(order: Record<string, unknown> | null): string {
  const items = (order?.order_items as Array<Record<string, unknown>>) ?? [];
  const lines = items.map((it) => {
    const product = it.products as { name?: string } | null;
    const name = product?.name ?? 'Продукт';
    const qty = Number(it.quantity ?? 1);
    return qty > 1 ? `${name} x${qty}` : name;
  });
  return lines.length ? lines.join(', ') : 'Поръчка';
}

export async function loadShipmentSmsContext(shipmentId: string): Promise<ShipmentSmsContext | null> {
  const { data: row, error } = await supabaseAdmin
    .from('econt_shipments')
    .select(
      `id, order_id, shipment_number, normalized_delivery_status, receiver_snapshot,
       office_dwell_office_name, office_dwell_started_at, receiver_due_amount, sender_due_amount,
       collected_cod_amount, ${shipmentOrderEmbed('orderid, total, econtoffice, customerid, order_items(quantity, products(name))')}` as '*'
    )
    .eq('id', shipmentId)
    .maybeSingle();

  if (error || !row) return null;
  const order = (row.orders ?? null) as Record<string, unknown> | null;
  const snap = (row.receiver_snapshot ?? {}) as Record<string, unknown>;
  const phones = snap.phones;
  const phoneFromSnap = Array.isArray(phones)
    ? String(phones[0] ?? '')
    : String(snap.phone ?? phones ?? '');
  let customerName = String(snap.name ?? '').trim() || null;
  let phoneRaw = phoneFromSnap;
  if (order?.customerid) {
    const { data: cust } = await supabaseAdmin
      .from('customers')
      .select('firstname, lastname, telephone')
      .eq('customerid', order.customerid)
      .maybeSingle();
    if (cust?.telephone) phoneRaw = cust.telephone;
    if (cust) customerName = `${cust.firstname ?? ''} ${cust.lastname ?? ''}`.trim() || customerName;
  }

  const receiverDue = row.receiver_due_amount != null ? Number(row.receiver_due_amount) : null;
  const senderDue = row.sender_due_amount != null ? Number(row.sender_due_amount) : null;
  const cod = row.collected_cod_amount != null ? Number(row.collected_cod_amount) : receiverDue;
  const shipping =
    receiverDue != null && cod != null && receiverDue > cod ? receiverDue - cod : senderDue;
  const receiverPaysShipping = (receiverDue ?? 0) > 0;
  const officeFromOrder = order?.econtoffice ? String(order.econtoffice) : null;
  const officeName =
    row.office_dwell_office_name ??
    (String(snap.officeName ?? snap.econtOffice ?? officeFromOrder ?? '').trim() || null);

  const isOfficeDelivery = Boolean(officeFromOrder || snap.officeName || snap.econtOffice);

  return {
    shipmentId: row.id,
    orderId: row.order_id,
    shipmentNumber: row.shipment_number,
    normalized: row.normalized_delivery_status,
    receiverSnapshot: snap,
    officeName,
    officeDwellStartedAt: row.office_dwell_started_at,
    phoneE164: toE164(String(phoneRaw)) ?? toE164(String(snap.phone ?? '')),
    customerName,
    productsLine: compactProductsFromOrder(order),
    codAmount: cod,
    shippingAmount: shipping,
    totalDue: receiverDue,
    receiverPaysShipping,
    isOfficeDelivery,
  };
}

export async function renderSmsForEvent(
  event: SmsEventType,
  ctx: ShipmentSmsContext,
  templateOverride?: string
): Promise<{ body: string; templateType: string; version: number }> {
  await ensureSmsTemplatesSeeded();
  const templateType = event === 'test' ? 'accepted' : event;
  let body = templateOverride ?? DEFAULT_TEMPLATE_BODIES[templateType];
  const { data: tpl } = await supabaseAdmin
    .from('sms_templates')
    .select('body, version')
    .eq('template_type', templateType)
    .maybeSingle();
  if (tpl?.body) body = tpl.body;
  const version = tpl?.version ?? 1;

  const pay = buildPaymentBlock({
    codAmount: ctx.codAmount,
    shippingAmount: ctx.shippingAmount,
    totalDue: ctx.totalDue,
    shippingKnown: ctx.shippingAmount != null && ctx.shippingAmount > 0,
    receiverPaysShipping: ctx.receiverPaysShipping,
  });

  const templateCtx: TemplateContext = {
    products: ctx.productsLine,
    office_name: ctx.officeName ?? 'Еконт',
    cod_amount: formatMoneyEur(ctx.codAmount ?? 0),
    shipping_amount: formatMoneyEur(ctx.shippingAmount ?? 0),
    total_due: formatMoneyEur(ctx.totalDue ?? 0),
    total_due_line: pay.totalDueLine,
    payment_block: pay.paymentBlock,
    customer_name: ctx.customerName ?? '',
    shipment_number: ctx.shipmentNumber ?? '',
    order_id: ctx.orderId ?? '',
  };

  return { body: renderTemplate(body, templateCtx), templateType, version };
}

export async function renderReportTemplate(
  ctx: TemplateContext
): Promise<{ body: string; version: number }> {
  await ensureSmsTemplatesSeeded();
  let body = DEFAULT_TEMPLATE_BODIES.report;
  const { data: tpl } = await supabaseAdmin
    .from('sms_templates')
    .select('body, version')
    .eq('template_type', 'report')
    .maybeSingle();
  if (tpl?.body) body = tpl.body;
  return { body: renderTemplate(body, ctx), version: tpl?.version ?? 1 };
}

export async function getSmsSettingsSnapshot() {
  return getSmsSettings();
}