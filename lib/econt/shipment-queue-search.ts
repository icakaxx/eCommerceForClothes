import type { SupabaseClient } from '@supabase/supabase-js';

/** Safe fragment for PostgREST .or() / .ilike (no unescaped commas). */
function sanitizeSearchNeedle(raw: string): string {
  return raw.replace(/,/g, ' ').trim();
}

/**
 * Order IDs in the date window matching order id OR customer first/last name (partial, case-insensitive).
 * e.g. "sen" matches "Asen", "Іван Сенов" via lastname, etc.
 */
export async function orderIdsMatchingShipmentSearch(
  supabase: SupabaseClient,
  q: string,
  windowStart: string,
  dateTo?: string | null
): Promise<string[]> {
  const needle = sanitizeSearchNeedle(q);
  if (!needle) return [];

  const pattern = `%${needle}%`;
  const ids = new Set<string>();

  let byOrderIdQuery = supabase
    .from('orders')
    .select('orderid')
    .gte('createdat', windowStart)
    .ilike('orderid', pattern);
  if (dateTo) byOrderIdQuery = byOrderIdQuery.lte('createdat', `${dateTo}T23:59:59`);

  const { data: byOrderId } = await byOrderIdQuery;
  for (const row of byOrderId ?? []) ids.add(String(row.orderid));

  const orFilter = `firstname.ilike.${pattern},lastname.ilike.${pattern}`;
  const { data: customers } = await supabase.from('customers').select('customerid').or(orFilter);
  const customerIds = (customers ?? []).map((c) => c.customerid).filter(Boolean) as string[];

  if (customerIds.length) {
    const chunks: string[][] = [];
    for (let i = 0; i < customerIds.length; i += 150) chunks.push(customerIds.slice(i, i + 150));

    for (const chunk of chunks) {
      let byCustomerQuery = supabase
        .from('orders')
        .select('orderid')
        .gte('createdat', windowStart)
        .in('customerid', chunk);
      if (dateTo) byCustomerQuery = byCustomerQuery.lte('createdat', `${dateTo}T23:59:59`);
      const { data: byCustomer } = await byCustomerQuery;
      for (const row of byCustomer ?? []) ids.add(String(row.orderid));
    }
  }

  return [...ids];
}