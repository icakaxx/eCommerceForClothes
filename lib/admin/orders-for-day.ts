import { orderItemProductName } from '@/lib/order-item-display';
import { orderItemSizeLabel } from '@/lib/econt/shipment-product-filter';
import {
  formatYmdSofia,
  sofiaHourFromIso,
  type OrdersReportWindow,
  type OrdersReportWindowMode,
} from '@/lib/sofia-day-bounds';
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
  key: string;
  hour: number;
  label: string;
  orders: number;
  units: number;
};

export type OrdersForDayReport = {
  dayLabel: string;
  dayKey: string;
  rangeMode: OrdersReportWindowMode;
  rangeStart: string | null;
  rangeEnd: string | null;
  timelineKind: 'hourly' | 'daily';
  orderCount: number;
  totalUnits: number;
  totalRevenue: number;
  uniqueProducts: number;
  hourly: OrdersForDayHourBucket[];
  productBars: OrdersForDayProductBar[];
  tableRows: OrdersForDayTableRow[];
};

function listCalendarDaysInclusive(startYmd: string, endYmd: string): string[] {
  const out: string[] = [];
  let cursor = startYmd;
  while (cursor <= endYmd) {
    out.push(cursor);
    const [y, m, d] = cursor.split('-').map((x) => parseInt(x, 10));
    cursor = new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
  }
  return out;
}

function buildTimelineDefinitions(
  window: OrdersReportWindow
): Array<{ key: string; hour: number; label: string; match: (createdIso: string) => boolean }> {
  const fromMs = Date.parse(window.from);
  const toMs = Date.parse(window.to);

  if (window.mode === 'multiDay' && window.startDate && window.endDate) {
    return listCalendarDaysInclusive(window.startDate, window.endDate).map((ymd, index) => ({
      key: ymd,
      hour: index,
      label: ymd.slice(5).replace('-', '/'),
      match: (createdIso: string) => formatYmdSofia(new Date(createdIso)) === ymd,
    }));
  }

  if (window.mode === 'last24h') {
    const slotMs = (toMs - fromMs) / 24;
    return Array.from({ length: 24 }, (_, index) => {
      const slotStart = fromMs + index * slotMs;
      const slotEnd = slotStart + slotMs;
      const labelDate = new Date(slotStart + slotMs / 2);
      const label = labelDate.toLocaleString('bg-BG', {
        timeZone: 'Europe/Sofia',
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      });
      return {
        key: `slot-${index}`,
        hour: index,
        label,
        match: (createdIso: string) => {
          const t = Date.parse(createdIso);
          return t >= slotStart && (index === 23 ? t <= slotEnd : t < slotEnd);
        },
      };
    });
  }

  return Array.from({ length: 24 }, (_, hour) => ({
    key: `h-${hour}`,
    hour,
    label: `${String(hour).padStart(2, '0')}:00`,
    match: (createdIso: string) => sofiaHourFromIso(createdIso) === hour,
  }));
}

const SIZE_PALETTE = ['#0f172a', '#334155', '#475569', '#64748b', '#94a3b8', '#cbd5e1'];

export function sizeBarColor(index: number): string {
  return SIZE_PALETTE[index % SIZE_PALETTE.length];
}

export function buildOrdersForDayReport(params: {
  dayLabel: string;
  dayKey: string;
  window: OrdersReportWindow;
  orders: OrdersForDayOrderInput[];
  items: OrdersForDayLineInput[];
}): OrdersForDayReport {
  const timelineDefs = buildTimelineDefinitions(params.window);
  const orderIdToBucketKey = new Map<string, string>();

  for (const order of params.orders) {
    const created = order.createdat;
    const bucket = timelineDefs.find((def) => def.match(created));
    if (bucket) orderIdToBucketKey.set(String(order.orderid), bucket.key);
  }
  const orderMeta = new Map(
    params.orders.map((o) => [String(o.orderid), { createdat: o.createdat, total: Number(o.total ?? 0) }])
  );

  const tableMap = new Map<string, OrdersForDayTableRow>();
  const productTotals = new Map<string, number>();
  const productSizeTotals = new Map<string, Map<string, number>>();
  const bucketOrders = new Map<string, Set<string>>();
  const bucketUnits = new Map<string, number>();

  let totalUnits = 0;
  let totalRevenue = 0;

  for (const order of params.orders) {
    totalRevenue += Number(order.total ?? 0);
    const bucketKey = orderIdToBucketKey.get(String(order.orderid));
    if (!bucketKey) continue;
    if (!bucketOrders.has(bucketKey)) bucketOrders.set(bucketKey, new Set());
    bucketOrders.get(bucketKey)!.add(String(order.orderid));
  }

  for (const item of params.items) {
    const orderId = String(item.orderid);
    if (!orderMeta.has(orderId)) continue;

    const productName = orderItemProductName(item);
    const size = orderItemSizeLabel(item) || '—';
    const qty = Math.max(1, Number(item.quantity ?? 1));
    totalUnits += qty;

    const bucketKey = orderIdToBucketKey.get(orderId);
    if (bucketKey) {
      bucketUnits.set(bucketKey, (bucketUnits.get(bucketKey) ?? 0) + qty);
    }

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

  const hourly: OrdersForDayHourBucket[] = timelineDefs.map((def) => ({
    key: def.key,
    hour: def.hour,
    label: def.label,
    orders: bucketOrders.get(def.key)?.size ?? 0,
    units: bucketUnits.get(def.key) ?? 0,
  }));

  return {
    dayLabel: params.dayLabel,
    dayKey: params.dayKey,
    rangeMode: params.window.mode,
    rangeStart: params.window.startDate,
    rangeEnd: params.window.endDate,
    timelineKind: params.window.mode === 'multiDay' ? 'daily' : 'hourly',
    orderCount: params.orders.length,
    totalUnits,
    totalRevenue: Math.round(totalRevenue * 100) / 100,
    uniqueProducts: productTotals.size,
    hourly,
    productBars,
    tableRows,
  };
}