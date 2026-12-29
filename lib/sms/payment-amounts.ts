import { computeProductCodFromOrder } from '@/lib/econt/validation';

function computeCodFromOrder(order: Record<string, unknown>): number {
  const items = (order.order_items as Array<{ price: number; quantity: number }>) ?? [];
  const discountAmount = Number(order.discountamount ?? 0);
  return computeProductCodFromOrder({ items, discountAmount });
}

function num(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export function resolveShipmentPaymentAmounts(params: {
  shipment: {
    collected_cod_amount?: unknown;
    expected_cod_amount?: unknown;
    computed_cod_amount?: unknown;
    receiver_due_amount?: unknown;
    sender_due_amount?: unknown;
    merchant_delivery_cost?: unknown;
  };
  order: Record<string, unknown> | null;
}): {
  codAmount: number | null;
  shippingAmount: number | null;
  totalDue: number | null;
  receiverPaysShipping: boolean;
} {
  const collected = num(params.shipment.collected_cod_amount);
  const expected = num(params.shipment.expected_cod_amount);
  const computed = num(params.shipment.computed_cod_amount);
  const receiverDue = num(params.shipment.receiver_due_amount);
  const senderDue = num(params.shipment.sender_due_amount);
  const merchantShip = num(params.shipment.merchant_delivery_cost);

  const order = params.order;
  const orderTotal = num(order?.total);
  const orderDelivery = num(order?.deliverycost);
  const orderSubtotal = num(order?.subtotal);
  const orderDiscount = num(order?.discountamount) ?? 0;

  let orderCod: number | null = null;
  if (order) {
    const fromItems = computeCodFromOrder(order);
    if (fromItems > 0) orderCod = fromItems;
    else if (orderSubtotal != null) orderCod = Math.max(0, orderSubtotal - orderDiscount);
    else if (orderTotal != null && orderDelivery != null) orderCod = Math.max(0, orderTotal - orderDelivery);
    else if (orderTotal != null) orderCod = orderTotal;
  }

  // For customer-facing SMS, prefer declared/order COD — tracking "collected" is often still null at send time.
  let codAmount =
    expected ??
    computed ??
    orderCod ??
    (collected != null && collected > 0 ? collected : null) ??
    (receiverDue != null && receiverDue > 0 ? receiverDue : null);

  let shippingAmount: number | null = merchantShip ?? orderDelivery;
  if (receiverDue != null && codAmount != null && receiverDue >= codAmount) {
    const implied = Math.round((receiverDue - codAmount) * 100) / 100;
    if (implied > 0) shippingAmount = implied;
  } else if (shippingAmount == null && senderDue != null && senderDue > 0) {
    shippingAmount = senderDue;
  }

  let totalDue = receiverDue;
  if (totalDue == null && codAmount != null && shippingAmount != null) {
    totalDue = Math.round((codAmount + shippingAmount) * 100) / 100;
  }
  if (totalDue == null && orderTotal != null && orderTotal > 0) {
    totalDue = orderTotal;
  }

  const receiverPaysShipping =
    (receiverDue != null && codAmount != null && receiverDue > codAmount + 0.009) ||
    (totalDue != null && codAmount != null && totalDue > codAmount + 0.009) ||
    (shippingAmount != null && shippingAmount > 0.009);

  if (codAmount == null && totalDue != null && !receiverPaysShipping) {
    codAmount = totalDue;
  }

  return { codAmount, shippingAmount, totalDue, receiverPaysShipping };
}

export function isLikelyZeroAmountSms(body: string): boolean {
  if (!body) return false;
  return (
    /Дължима сума:\s*0,00\s*€/.test(body) ||
    /Общо:\s*0,00\s*€/.test(body) ||
    /Дължима сума:\s*\+ доставка/.test(body)
  );
}