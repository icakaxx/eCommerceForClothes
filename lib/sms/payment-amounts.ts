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

function roundMoney(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Customer-facing SMS amounts:
 * - codAmount = наложен платеж за стоката (от поръчка / expected_cod, не cdCollected преди получаване)
 * - shippingAmount = транспорт, който получателят плаща на Еконт (от receiverDue или total_price − НП)
 * - totalDue = НП + транспорт (никога само courier fee, когато НП е отделно по-голямо)
 */
export function resolveShipmentPaymentAmounts(params: {
  shipment: {
    collected_cod_amount?: unknown;
    expected_cod_amount?: unknown;
    computed_cod_amount?: unknown;
    receiver_due_amount?: unknown;
    sender_due_amount?: unknown;
    merchant_delivery_cost?: unknown;
    total_price?: unknown;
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
  const totalPrice = num(params.shipment.total_price);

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

  const codAmount =
    expected ??
    computed ??
    orderCod ??
    (collected != null && collected > 0 ? collected : null);

  let shippingAmount: number | null = null;
  let totalDue: number | null = null;

  if (codAmount != null && receiverDue != null && receiverDue > 0) {
    if (receiverDue >= codAmount - 0.01) {
      // Econt: общо дължимо от получателя (НП + транспорт)
      totalDue = receiverDue;
      const implied = roundMoney(receiverDue - codAmount);
      shippingAmount = implied > 0 ? implied : null;
    } else {
      // receiverDue < НП → поле е само транспортна такса от Еконт (не „Общо“)
      shippingAmount = receiverDue;
      totalDue = roundMoney(codAmount + receiverDue);
    }
  }

  if (shippingAmount == null && codAmount != null && totalPrice != null && totalPrice > codAmount + 0.01) {
    const delta = roundMoney(totalPrice - codAmount);
    // totalPrice е цена на услугата; delta е смислено само ако е по-малко от НП (транспорт, не втори НП)
    if (delta > 0 && delta < codAmount) {
      shippingAmount = delta;
    }
  }

  if (shippingAmount == null) {
    shippingAmount = merchantShip ?? orderDelivery;
  }

  if (totalDue == null && codAmount != null && shippingAmount != null && shippingAmount > 0) {
    totalDue = roundMoney(codAmount + shippingAmount);
  }
  if (totalDue == null && orderTotal != null && orderTotal > 0 && codAmount != null && !shippingAmount) {
    totalDue = orderTotal;
  }

  const receiverPaysShipping =
    (shippingAmount != null && shippingAmount > 0.009) ||
    (receiverDue != null && codAmount != null && receiverDue > codAmount + 0.009);

  if (codAmount == null && totalDue != null && !receiverPaysShipping) {
    return {
      codAmount: totalDue,
      shippingAmount: null,
      totalDue,
      receiverPaysShipping: false,
    };
  }

  if (!receiverPaysShipping && shippingAmount != null && shippingAmount <= 0.009) {
    shippingAmount = null;
    if (totalDue != null && codAmount != null) totalDue = codAmount;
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

/** SMS where „Общо“ is far below НП + доставка (стара грешна логика). */
export function isInconsistentAmountSms(body: string): boolean {
  const codMatch = body.match(/Дължима сума:\s*([\d,]+)\s*€/);
  const shipMatch = body.match(/\+\s*([\d,]+)\s*€\s*доставка/);
  const totalMatch = body.match(/Общо:\s*([\d,]+)\s*€/);
  if (!codMatch || !totalMatch) return false;
  const cod = Number(codMatch[1].replace(',', '.'));
  const ship = shipMatch ? Number(shipMatch[1].replace(',', '.')) : 0;
  const total = Number(totalMatch[1].replace(',', '.'));
  if (!Number.isFinite(cod) || !Number.isFinite(total)) return false;
  const expected = roundMoney(cod + ship);
  return total < cod - 0.5 || Math.abs(total - expected) > 1;
}