/**
 * PostgREST embed hints for econt_shipments ↔ orders (multiple FKs after forward migration).
 */
export const ECONT_SHIPMENT_ORDER_FK = 'econt_shipments_order_id_fkey';
export const ECONT_SHIPMENT_FORWARD_MANUAL_ORDER_FK = 'econt_shipments_forward_manual_order_id_fkey';

/** Primary order linked via econt_shipments.order_id */
export function shipmentOrderEmbed(innerSelect: string): string {
  return `orders!${ECONT_SHIPMENT_ORDER_FK}(${innerSelect})`;
}

/** Manually mapped order for forward workflow (forward_manual_order_id). */
export function shipmentForwardManualOrderEmbed(innerSelect: string): string {
  return `orders!${ECONT_SHIPMENT_FORWARD_MANUAL_ORDER_FK}(${innerSelect})`;
}