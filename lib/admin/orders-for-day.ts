import { orderItemProductName } from '@/lib/order-item-display';
import { orderItemSizeLabel } from '@/lib/econt/shipment-product-filter';
import { sofiaHourFromIso } from '@/lib/sofia-day-bounds';
import { sortSizeValues } from '@/lib/variant-stock';

export type OrdersForDayLineInput = {
  orderid: string;
  quantity?: number | null;
  price?: number | null;
  products?: { name?: string | null } | Array<{ name?: string | null }> | null;
  product_variants?: unknown;
  selected_size?: string | null;
};

export type OrdersForDayOrderInput = {
  orderid: string;
  createdat: string;
  total?: number | null;
  status?: string | null;
};

export type OrdersForDayTableRow = {
  key: string;
  productName: string;
  size: string;
  units: number;
  orderIds: string[];
};

export type OrdersForDayProductBar = {
  name: string;
  units: number;
  sizes: { size: string; units: number; pct: number }[];
};

export type OrdersForDayHourBucket = {
  hour: number;
  label: string;
  orders: number;
  units: number;
};

export type OrdersForDayReport = {
  dayLabel: string;
  dayKey: string;
  orderCount: number;
  totalUnits: number;
  totalRevenue: number;
  uniqueProducts: number;
  hourly: OrdersForDayHourBucket[];
  productBars: OrdersForDayProductBar[];
  tableRows: OrdersForDayTableRow[];
};

const SIZE_PALETTE = ['#0f172a', '#334155', '#475569', '#64748b', '#94a3b8', '#cbd5e1'];

export function sizeBarColor(index: number): string {
  return SIZE_PALETTE[index % SIZE_PALETTE.length];
}

export function buildOrdersForDayReport(params: {
  dayLabel: string;
  dayKey: string;
  orders: OrdersForDayOrderInput[];
  items: OrdersForDayLineInput[];
}): OrdersForDayReport {
  const orderMeta = new Map(
    params.orders.map((o) => [String(o.orderid), { createdat: o.createdat, total: Number(o.total ?? 0) }])
  );

  const tableMap = new Map<string, OrdersForDayTableRow>();
  const productTotals = new Map<string, number>();
  const productSizeTotals = new Map<string, Map<string, number>>();
  const hourOrders = new Map<number, Set<string>>();
  const hourUnits = new Map<number, number>();

  let totalUnits = 0;
  let totalRevenue = 0;

  for (const order of params.orders) {
    totalRevenue += Number(order.total ?? 0);
    const hour = sofiaHourFromIso(order.createdat);
    if (!hourOrders.has(hour)) hourOrders.set(hour, new Set());
    hourOrders.get(hour)!.add(String(order.orderid));
  }

  for (const item of params.items) {
    const orderId = String(item.orderid);
    if (!orderMeta.has(orderId)) continue;

    const productName = orderItemProductName(item);
    const size = orderItemSizeLabel(item) || '—';
    const qty = Math.max(1, Number(item.quantity ?? 1));
    totalUnits += qty;

    const meta = orderMeta.get(orderId)!;
    const hour = sofiaHourFromIso(meta.createdat);
    hourUnits.set(hour, (hourUnits.get(hour) ?? 0) + qty);

    const rowKey = `${productName}\0${size}`;
    const existing = tableMap.get(rowKey);
    if (existing) {
      existing.units += qty;
      if (!existing.orderIds.includes(orderId)) existing.orderIds.push(orderId);
    } else {
      tableMap.set(rowKey, {
        key: rowKey,
        productName,
        size,
        units: qty,
        orderIds: [orderId],
      });
    }

    productTotals.set(productName, (productTotals.get(productName) ?? 0) + qty);
    if (!productSizeTotals.has(productName)) productSizeTotals.set(productName, new Map());
    const sizeMap = productSizeTotals.get(productName)!;
    sizeMap.set(size, (sizeMap.get(size) ?? 0) + qty);
  }

  const tableRows = [...tableMap.values()].sort((a, b) => {
    if (b.units !== a.units) return b.units - a.units;
    const name = a.productName.localeCompare(b.productName, 'bg');
    if (name !== 0) return name;
    if (a.size === '—' || b.size === '—') return a.size.localeCompare(b.size, 'bg');
    return sortSizeValues([a.size, b.size])[0] === a.size ? -1 : 1;
  });

  const productBars: OrdersForDayProductBar[] = [...productTotals.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .map(([name, units]) => {
      const sizeMap = productSizeTotals.get(name) ?? new Map();
      const sizeKeys =
        sizeMap.size > 0 && ![...sizeMap.keys()].every((s) => s === '—')
          ? sortSizeValues([...sizeMap.keys()].filter((s) => s !== '—'))
          : [...sizeMap.keys()];
      if (sizeMap.has('—') && !sizeKeys.includes('—')) sizeKeys.push('—');

      const sizes = sizeKeys.map((size) => {
        const u = sizeMap.get(size) ?? 0;
        return { size, units: u, pct: units > 0 ? Math.round((u / units) * 1000) / 10 : 0 };
      });

      return { name, units, sizes };
    });

  const maxHour = Math.max(0, ...[...hourOrders.keys(), ...hourUnits.keys()]);
  const hourly: OrdersForDayHourBucket[] = [];
  for (let hour = 0; hour <= Math.min(23, maxHour + 1); hour++) {
    hourly.push({
      hour,
      label: `${String(hour).padStart(2, '0')}:00`,
      orders: hourOrders.get(hour)?.size ?? 0,
      units: hourUnits.get(hour) ?? 0,
    });
  }
  while (hourly.length < 24) {
    const hour = hourly.length;
    hourly.push({
      hour,
      label: `${String(hour).padStart(2, '0')}:00`,
      orders: hourOrders.get(hour)?.size ?? 0,
      units: hourUnits.get(hour) ?? 0,
    });
  }

  return {
    dayLabel: params.dayLabel,
    dayKey: params.dayKey,
    orderCount: params.orders.length,
    totalUnits,
    totalRevenue: Math.round(totalRevenue * 100) / 100,
    uniqueProducts: productTotals.size,
    hourly,
    productBars,
    tableRows,
  };
}