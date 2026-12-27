import 'server-only';

export type OrderItemLine = {
  productvariantid?: string | null;
  quantity?: number | string | null;
};

export function orderLinesFingerprint(items: OrderItemLine[]): string {
  const lines = items
    .map((item) => {
      const vid = String(item.productvariantid ?? '').trim();
      if (!vid) return '';
      const qty = Number(item.quantity ?? 0);
      return `${vid}:${Number.isFinite(qty) ? qty : 0}`;
    })
    .filter(Boolean)
    .sort();
  return lines.join('|');
}

export function fingerprintsMatch(a: string, b: string): boolean {
  return Boolean(a && b && a === b);
}