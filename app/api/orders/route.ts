export const runtime = 'nodejs';

import { NextRequest, NextResponse } from 'next/server';
import { getActiveSuperPromoPriceMap } from '@/lib/super-promo';
import {
  type CheckoutLineInput,
  resolveCheckoutLineItem,
  resolveCheckoutLineVariantId,
} from '@/lib/resolve-checkout-line-item';
import { sendCustomerOrderEmail, sendAdminOrderEmail } from '@/lib/email';
import { buildOrderEmailItems } from '@/lib/order-email-items';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { generateUniqueOrderId } from '@/lib/order-id';
import { logger } from '@/lib/logger';
import { apiErrorResponse } from '@/lib/api-error';
import { trackServerEvent } from '@/lib/vercel-analytics';
import { validateCheckoutDelivery } from '@/lib/econt/checkout-validation';
import { formatManualSettlementDeliveryNote } from '@/lib/econt/city-search';
import { toE164 } from '@/lib/phone/phone-utils';

interface OrderData {
  customer: {
    firstName: string;
    lastName: string;
    email?: string;
    telephone: string;
    country: string;
    city: string;
    econtCityId?: number;
  };
  delivery: {
    type: string;
    notes: string;
    manualSettlement?: boolean;
    settlementLabel?: string;
    econtHubCityName?: string;
    missingEcontOffice?: string;
    econtOfficeId?: string;
    econtCityId?: number;
    econtOfficeCode?: string;
    econtOfficeName?: string;
    street?: string;
    streetNumber?: string;
    entrance?: string;
    floor?: string;
    apartment?: string;
  };
  items: Array<CheckoutLineInput>;
  totals: {
    subtotal: number;
    discount?: number;
    delivery: number;
    total: number;
  };
  discount?: {
    code: string;
    type: 'percentage' | 'fixed';
    value: number;
    amount: number;
  } | null;
  liveAttribution?: {
    sessionId?: string | null;
    viewerId?: string | null;
    utmSource?: string | null;
    utmMedium?: string | null;
    utmCampaign?: string | null;
  } | null;
}

// Validate stock availability
async function validateStock(items: OrderData['items']): Promise<{ valid: boolean; insufficientStock: any[] }> {
  const supabase = supabaseAdmin;
  const insufficientStock: any[] = [];

  for (const item of items) {
    try {
      const variantId = await resolveCheckoutLineVariantId(supabase, item);

      if (variantId) {
        const { data: variant, error } = await supabase
          .from('product_variants')
          .select('quantity, trackquantity, isvisible')
          .eq('productvariantid', variantId)
          .single();

        if (error || !variant) {
          logger.error('Error checking variant stock', error);
          insufficientStock.push({
            id: item.id,
            variantId,
            requested: item.quantity,
            available: 0,
            reason: 'Variant not found',
          });
          continue;
        }

        if ((variant as any).trackquantity !== false && (variant as any).isvisible !== false) {
          const availableQuantity = (variant as any).quantity || 0;

          if (availableQuantity < item.quantity) {
            insufficientStock.push({
              id: item.id,
              variantId,
              requested: item.quantity,
              available: availableQuantity,
              reason: 'Insufficient stock',
            });
          }
        }
      }
    } catch (error) {
      logger.error('Stock validation error', error);
      insufficientStock.push({ 
        id: item.id, 
        requested: item.quantity, 
        available: 0,
        reason: 'Validation error'
      });
    }
  }

  return {
    valid: insufficientStock.length === 0,
    insufficientStock
  };
}

// Reduce stock quantities
async function reduceStock(items: OrderData['items']): Promise<void> {
  const supabase = supabaseAdmin;
  for (const item of items) {
    try {
      const variantId = await resolveCheckoutLineVariantId(supabase, item);

      if (!variantId) continue;

      const { data: variant, error: fetchError } = await supabase
        .from('product_variants')
        .select('quantity, trackquantity, productvariantid')
        .eq('productvariantid', variantId)
        .single();

      if (fetchError) {
        logger.error('Error fetching variant for stock reduction', fetchError);
        throw new Error('Failed to fetch variant for stock reduction');
      }

      if (!variant) {
        logger.error('Variant not found for stock reduction');
        throw new Error('Variant not found for stock reduction');
      }

      const trackQuantity = variant.trackquantity !== false && variant.trackquantity !== null;

      if (trackQuantity) {
        const currentQuantity = Number(variant.quantity) || 0;
        const newQuantity = Math.max(0, currentQuantity - item.quantity);

        const { error: updateError } = await supabase
          .from('product_variants')
          .update({
            quantity: newQuantity,
            updatedat: new Date().toISOString(),
          })
          .eq('productvariantid', variantId);

        if (updateError) {
          logger.error('Error reducing variant stock', updateError);
          throw new Error('Failed to reduce stock');
        }
      }
    } catch (error) {
      logger.error('Stock reduction error', error);
      throw error;
    }
  }
}

// Get or create customer
async function getOrCreateCustomer(customerData: OrderData['customer']): Promise<string> {
  const supabase = supabaseAdmin;
  const email = customerData.email?.trim() || '';

  const updateExistingCustomer = async (customerId: string) => {
    await supabase
      .from('customers')
      .update({
        firstname: customerData.firstName,
        lastname: customerData.lastName,
        telephone: customerData.telephone,
        country: customerData.country,
        city: customerData.city,
        updatedat: new Date().toISOString()
      })
      .eq('customerid', customerId);
  };

  if (email) {
    const { data: existingCustomer, error: fetchError } = await supabase
      .from('customers')
      .select('customerid')
      .eq('email', email)
      .single();

    if (existingCustomer && !fetchError) {
      await updateExistingCustomer(existingCustomer.customerid);
      return existingCustomer.customerid;
    }
  }

  // Guest orders must not share a mutable customer row based only on phone.
  // Different people can enter the same phone (or reuse a device with stale
  // checkout data); updating that row rewrites the displayed recipient on all
  // older orders linked to it.
  const customerEmail =
    email || `guest.${Date.now()}.${Math.random().toString(36).slice(2, 9)}@checkout.local`;

  const { data: newCustomer, error: createError } = await supabase
    .from('customers')
    .insert({
      firstname: customerData.firstName,
      lastname: customerData.lastName,
      email: customerEmail,
      telephone: customerData.telephone,
      country: customerData.country,
      city: customerData.city
    })
    .select('customerid')
    .single();

  if (createError || !newCustomer) {
    logger.error('Failed to create customer', createError);
    throw new Error('Failed to create customer');
  }

  return newCustomer.customerid;
}

// Create order record
async function createOrder(orderData: OrderData): Promise<string> {
  const supabase = supabaseAdmin;
  const orderId = await generateUniqueOrderId(supabase);

  // Get or create customer first
  const customerId = await getOrCreateCustomer(orderData.customer);

  const baseNotes = orderData.delivery.notes?.trim();
  const missingOffice = orderData.delivery.missingEcontOffice?.trim();
  const missingOfficeNote = missingOffice ? `НОВ ОФИС ЕКОНТ: ${missingOffice}` : '';
  const manualSettlementNote =
    orderData.delivery.manualSettlement && orderData.delivery.settlementLabel?.trim()
      ? formatManualSettlementDeliveryNote({
          settlementLabel: orderData.delivery.settlementLabel,
          econtHubCityName: orderData.delivery.econtHubCityName?.trim() || null,
        })
      : '';
  const deliveryNotes = [baseNotes, manualSettlementNote, missingOfficeNote].filter(Boolean).join('\n');

  const officeName = orderData.delivery.econtOfficeName?.trim() || null;
  const officeCode = orderData.delivery.econtOfficeCode?.trim() || orderData.delivery.econtOfficeId?.trim() || null;
  const econtCityId = orderData.delivery.econtCityId ?? orderData.customer.econtCityId ?? null;

  const orderRecord: Record<string, unknown> = {
    orderid: orderId,
    customerid: customerId,
    deliverytype: orderData.delivery.type,
    deliverynotes: deliveryNotes || null,
    econtoffice: officeName || officeCode,
    deliverystreet: orderData.delivery.street || null,
    deliverystreetnumber: orderData.delivery.streetNumber || null,
    deliveryentrance: orderData.delivery.entrance || null,
    deliveryfloor: orderData.delivery.floor || null,
    deliveryapartment: orderData.delivery.apartment || null,
    subtotal: orderData.totals.subtotal,
    deliverycost: orderData.totals.delivery,
    total: orderData.totals.total,
    discountcode: orderData.discount?.code || null,
    discounttype: orderData.discount?.type || null,
    discountvalue: orderData.discount?.value || null,
    discountamount: orderData.discount?.amount || 0,
    status: 'pending',
    createdat: new Date().toISOString(),
    updatedat: new Date().toISOString(),
    econt_city_id: econtCityId,
    econt_office_code: officeCode,
    econt_office_name: officeName,
    ...(orderData.liveAttribution?.sessionId
      ? { live_session_id: orderData.liveAttribution.sessionId }
      : {}),
    ...(orderData.liveAttribution?.utmSource
      ? { utm_source: orderData.liveAttribution.utmSource }
      : {}),
    ...(orderData.liveAttribution?.utmCampaign
      ? { utm_campaign: orderData.liveAttribution.utmCampaign }
      : {}),
  };

  let { data: order, error } = await (supabase as any)
    .from('orders')
    .insert(orderRecord)
    .select()
    .single();

  if (error && /econt_city_id|econt_office_code|econt_office_name/i.test(String(error.message ?? ''))) {
    const fallbackRecord = { ...orderRecord };
    delete fallbackRecord.econt_city_id;
    delete fallbackRecord.econt_office_code;
    delete fallbackRecord.econt_office_name;
    const retry = await (supabase as any).from('orders').insert(fallbackRecord).select().single();
    order = retry.data;
    error = retry.error;
  }

  if (error) {
    logger.error('Failed to create order record', error);
    throw new Error('Failed to create order record');
  }

  // Create order items
  const variantCartIds = orderData.items
    .filter((item) => item.id && typeof item.id === 'string' && item.id.length > 10)
    .map((item) => String(item.id));
  const superPromoPriceMap = await getActiveSuperPromoPriceMap(supabase, variantCartIds);

  const orderItemsPromises = orderData.items.map(async (item) => {
    const lineId = item.id != null ? String(item.id) : '';
    const superPromoPrice = lineId ? superPromoPriceMap.get(lineId) ?? null : null;
    const resolved = await resolveCheckoutLineItem(supabase, item, superPromoPrice);

    return {
      orderid: orderId,
      productid: resolved.productId,
      productvariantid: resolved.productVariantId,
      selected_size: resolved.selectedSize,
      quantity: item.quantity,
      price: resolved.price,
      createdat: new Date().toISOString(),
    };
  });

  const orderItems = await Promise.all(orderItemsPromises);

  let { error: itemsError } = await (supabase as any).from('order_items').insert(orderItems);

  if (itemsError && /selected_size/i.test(String(itemsError.message ?? ''))) {
    const fallbackRows = orderItems.map((row: Record<string, unknown>) => {
      const copy = { ...row };
      delete copy.selected_size;
      return copy;
    });
    const retry = await (supabase as any).from('order_items').insert(fallbackRows);
    itemsError = retry.error;
  }

  if (itemsError) {
    logger.error('Error creating order items', itemsError);
    throw new Error('Failed to create order items');
  }

  return orderId;
}

export async function POST(request: NextRequest) {
  try {
    const orderData: OrderData = await request.json();

    // Normalize + validate the customer phone (default country: Bulgaria).
    const normalizedPhone = toE164(String(orderData.customer?.telephone ?? ''), 'BG');
    if (!normalizedPhone) {
      return NextResponse.json(
        { success: false, error: 'Моля, въведете валиден телефонен номер.' },
        { status: 400 }
      );
    }
    orderData.customer.telephone = normalizedPhone;

    const deliveryCheck = await validateCheckoutDelivery({
      deliveryType: orderData.delivery.type,
      econtCityId: orderData.delivery.econtCityId ?? orderData.customer.econtCityId,
      econtOfficeCode: orderData.delivery.econtOfficeCode || orderData.delivery.econtOfficeId,
      manualSettlement: orderData.delivery.manualSettlement,
      settlementLabel: orderData.delivery.settlementLabel,
    });
    if (!deliveryCheck.ok) {
      return NextResponse.json({ success: false, error: deliveryCheck.message }, { status: deliveryCheck.status });
    }
    if (deliveryCheck.mode === 'manual') {
      const label = orderData.delivery.settlementLabel!.trim();
      orderData.customer.city = label;
      orderData.delivery.econtCityId = undefined;
      orderData.delivery.econtHubCityName = undefined;
      orderData.delivery.econtOfficeCode = undefined;
      orderData.delivery.econtOfficeName = undefined;
      orderData.delivery.econtOfficeId = undefined;
    } else {
      const hubName = deliveryCheck.city.name;
      orderData.delivery.econtCityId = deliveryCheck.city.id;
      orderData.delivery.econtHubCityName = hubName;
      orderData.customer.city = hubName;
      if (deliveryCheck.office) {
        orderData.delivery.econtOfficeCode = deliveryCheck.office.code;
        orderData.delivery.econtOfficeName = deliveryCheck.office.name;
      }
    }

    // Validate stock availability before creating order
    const stockValidation = await validateStock(orderData.items);
    if (!stockValidation.valid) {
      logger.error('Stock validation failed', { count: stockValidation.insufficientStock.length });
      return NextResponse.json({
        success: false,
        error: 'Insufficient stock',
        insufficientStock: stockValidation.insufficientStock
      }, { status: 400 });
    }

    // Create order record
    const orderId = await createOrder(orderData);

    // Reduce stock quantities after order is successfully created
    await reduceStock(orderData.items);

    // Record live shopping conversion attribution if ordered from /live
    if (orderData.liveAttribution?.sessionId) {
      try {
        await supabaseAdmin.from('live_viewer_events').insert({
          session_id: orderData.liveAttribution.sessionId,
          anonymous_viewer_id: orderData.liveAttribution.viewerId || 'checkout',
          event_type: 'order_completed',
          order_id: orderId,
          revenue_amount: Number(orderData.totals.total) || 0,
          utm_source: orderData.liveAttribution.utmSource || null,
          utm_medium: orderData.liveAttribution.utmMedium || null,
          utm_campaign: orderData.liveAttribution.utmCampaign || null,
        });
      } catch (liveErr) {
        logger.warn('Failed to record live order attribution event', liveErr);
      }
    }

    // Fetch order details with products for emails
    const supabase = supabaseAdmin;
    const { data: orderWithItems } = await supabase
      .from('orders')
      .select(`
        *,
        order_items (
          orderitemid,
          quantity,
          price,
          productid,
          productvariantid
        )
      `)
      .eq('orderid', orderId)
      .single();

    const itemsWithDetails = await buildOrderEmailItems(
      supabase,
      orderWithItems?.order_items || []
    );

    // Fetch store settings to get language
    const { data: storeSettings } = await supabase
      .from('store_settings')
      .select('language')
      .limit(1)
      .single();

    const language = (storeSettings?.language === 'bg' || storeSettings?.language === 'en') ? storeSettings.language : 'bg';

    // Prepare order details for emails
    const orderDetails = {
      orderId,
      customer: orderData.customer,
      delivery: {
        ...orderData.delivery,
        street: orderData.delivery.street,
        streetNumber: orderData.delivery.streetNumber,
        entrance: orderData.delivery.entrance,
        floor: orderData.delivery.floor,
        apartment: orderData.delivery.apartment,
        econtOfficeId: orderData.delivery.econtOfficeId
      },
      items: itemsWithDetails,
      totals: orderData.totals,
      orderDate: new Date().toISOString()
    };

    // Send emails (run in parallel)
    const [customerEmailResult, adminEmailResult] = await Promise.allSettled([
      sendCustomerOrderEmail(orderDetails, language),
      sendAdminOrderEmail(orderDetails, language)
    ]);

    // Log email results
    if (customerEmailResult.status === 'rejected') {
      logger.error('Customer order email failed', customerEmailResult.reason);
    }
    if (adminEmailResult.status === 'rejected') {
      logger.error('Admin order email failed', adminEmailResult.reason);
    }

    void trackServerEvent('Purchase', {
      orderId,
      itemCount: orderData.items.length,
      value: Math.round((orderData.totals.total || 0) * 100) / 100,
      currency: 'EUR',
      deliveryType: orderData.delivery.type,
      hasDiscount: Boolean(orderData.discount?.code),
      language,
    });

    return NextResponse.json({
      success: true,
      orderId,
      message: 'Order placed successfully'
    });

  } catch (error) {
    return apiErrorResponse({ code: 'ORDER_FAILED', status: 500, error });
  }
}
