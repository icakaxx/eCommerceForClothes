const ALLOWED_KEYS = new Set([
  'products',
  'order_amount',
  'cod_amount',
  'shipping_amount',
  'total_due',
  'total_due_line',
  'payment_block',
  'office_name',
  'dwell_days',
  'pickup_deadline',
  'report_date',
  'report_time',
  'sent_today',
  'received_today',
  'cod_delivered_today',
  'cod_pending',
  'cod_collected_unpaid_today',
  'dwell_day_1',
  'dwell_day_2',
  'dwell_day_3',
  'customer_name',
  'shipment_number',
  'order_id',
]);

export type TemplateContext = Record<string, string>;

export function sanitizeTemplateBody(body: string): string {
  return body.replace(/\{\{([^}]+)\}\}/g, (_m, key: string) => {
    const k = key.trim();
    if (!ALLOWED_KEYS.has(k)) return '';
    return `{{${k}}}`;
  });
}

export function renderTemplate(body: string, ctx: TemplateContext): string {
  return body.replace(/\{\{([^}]+)\}\}/g, (_m, key: string) => {
    const k = key.trim();
    if (!ALLOWED_KEYS.has(k)) return '';
    return ctx[k] ?? '';
  });
}

export function formatMoneyEur(amount: number | null | undefined): string {
  if (amount == null || Number.isNaN(amount)) return '';
  return `${amount.toFixed(2).replace('.', ',')} €`;
}

export function buildPaymentBlock(params: {
  codAmount: number | null;
  shippingAmount: number | null;
  totalDue: number | null;
  shippingKnown: boolean;
  receiverPaysShipping: boolean;
}): { totalDueLine: string; paymentBlock: string } {
  const cod = params.codAmount ?? 0;
  const codFmt = formatMoneyEur(cod);

  if (!params.receiverPaysShipping) {
    const line = cod > 0 ? `Дължима сума: ${codFmt}.` : 'Няма наложен платеж за плащане.';
    return { totalDueLine: line, paymentBlock: line };
  }

  if (!params.shippingKnown) {
    const line = cod > 0 ? `Дължима сума: ${codFmt} + доставка.` : 'Дължима сума: + доставка.';
    return { totalDueLine: line, paymentBlock: line };
  }

  const shipFmt = formatMoneyEur(params.shippingAmount ?? 0);
  const totalFmt = formatMoneyEur(params.totalDue ?? cod + (params.shippingAmount ?? 0));
  const block = `Дължима сума: ${codFmt} + ${shipFmt} доставка.\n\nОбщо: ${totalFmt}.\n`;
  return {
    totalDueLine: `Дължима сума: ${codFmt} + доставка.`,
    paymentBlock: block,
  };
}