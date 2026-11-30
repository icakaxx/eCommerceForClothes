import type { SupabaseClient } from '@supabase/supabase-js';
import { getVariantCheckoutPrice } from '@/lib/product-promo';
import { isSizePropertyKey } from '@/lib/variant-stock';

export type CheckoutLineInput = {
  id: string | number;
  quantity: number;
  size?: string;
  price?: number;
  propertyValues?: Record<string, string>;
};

export type ResolvedCheckoutLine = {
  productId: string | null;
  productVariantId: string | null;
  selectedSize: string | null;
  price: number;
};

type VariantRow = {
  productvariantid: string;
  productid: string;
  price: number | null;
  promotional_price?: number | null;
  products?: { promodiscountpercent?: number | null } | Array<{ promodiscountpercent?: number | null }>;
  product_variant_property_values?: Array<{
    value?: string | null;
    properties?: { name?: string | null } | Array<{ name?: string | null }> | null;
  }>;
};

function propertyName(pvv: { properties?: { name?: string | null } | Array<{ name?: string | null }> | null }): string {
  const props = pvv.properties;
  if (Array.isArray(props)) return (props[0]?.name ?? '').trim();
  return (props?.name ?? '').trim();
}

function sizeFromPropertyValues(propertyValues?: Record<string, string>): string | null {
  if (!propertyValues) return null;
  for (const [name, value] of Object.entries(propertyValues)) {
    const v = String(value ?? '').trim();
    if (!v) continue;
    if (isSizePropertyKey(name, name)) return v;
  }
  return null;
}

function sizeFromVariant(variant: VariantRow): string | null {
  for (const pvv of variant.product_variant_property_values ?? []) {
    const name = propertyName(pvv);
    const value = String(pvv.value ?? '').trim();
    if (!name || !value) continue;
    if (isSizePropertyKey(name, name)) return value;
  }
  return null;
}

function matchesDesiredSize(variant: VariantRow, desiredSize: string | null): boolean {
  if (!desiredSize) return false;
  const want = desiredSize.trim().toLowerCase();
  for (const pvv of variant.product_variant_property_values ?? []) {
    const name = propertyName(pvv);
    const value = String(pvv.value ?? '').trim();
    if (!name || !value) continue;
    if (!isSizePropertyKey(name, name)) continue;
    if (value.trim().toLowerCase() === want) return true;
  }
  return false;
}

export function normalizeCartSize(line: CheckoutLineInput): string | null {
  const fromSize = String(line.size ?? '').trim();
  if (fromSize) return fromSize;
  return sizeFromPropertyValues(line.propertyValues);
}

async function loadVariantsForProduct(supabase: SupabaseClient, productId: string): Promise<VariantRow[]> {
  const { data } = await supabase
    .from('product_variants')
    .select(
      `productvariantid, productid, price, promotional_price,
       products(promodiscountpercent),
       product_variant_property_values(value, properties(name))`
    )
    .eq('productid', productId);
  return (data as VariantRow[] | null) ?? [];
}

export async function resolveCheckoutLineItem(
  supabase: SupabaseClient,
  line: CheckoutLineInput,
  superPromoPrice?: number | null
): Promise<ResolvedCheckoutLine> {
  const cartPrice = Number(line.price ?? 0);
  const desiredSize = normalizeCartSize(line);
  const id = line.id != null ? String(line.id) : '';

  if (id && id.length > 10) {
    const { data: variant } = await supabase
      .from('product_variants')
      .select(
        `productvariantid, productid, price, promotional_price,
         products(promodiscountpercent),
         product_variant_property_values(value, properties(name))`
      )
      .eq('productvariantid', id)
      .maybeSingle();

    if (variant) {
      const product = Array.isArray(variant.products) ? variant.products[0] : variant.products;
      const price =
        superPromoPrice ??
        (getVariantCheckoutPrice(variant, product || undefined) || cartPrice);
      return {
        productId: variant.productid,
        productVariantId: variant.productvariantid,
        selectedSize: sizeFromVariant(variant as VariantRow) ?? desiredSize,
        price,
      };
    }

    const { data: product } = await supabase.from('products').select('productid').eq('productid', id).maybeSingle();

    if (product?.productid) {
      const variants = await loadVariantsForProduct(supabase, product.productid);
      const matched =
        desiredSize && variants.length
          ? variants.find((v) => matchesDesiredSize(v, desiredSize))
          : variants.length === 1
            ? variants[0]
            : null;

      if (matched) {
        const p = Array.isArray(matched.products) ? matched.products[0] : matched.products;
        const price =
          superPromoPrice ??
          (getVariantCheckoutPrice(matched, p || undefined) || cartPrice);
        return {
          productId: matched.productid,
          productVariantId: matched.productvariantid,
          selectedSize: sizeFromVariant(matched) ?? desiredSize,
          price,
        };
      }

      return {
        productId: product.productid,
        productVariantId: null,
        selectedSize: desiredSize,
        price: cartPrice,
      };
    }
  }

  if (id) {
    return {
      productId: id,
      productVariantId: null,
      selectedSize: desiredSize,
      price: cartPrice,
    };
  }

  return {
    productId: null,
    productVariantId: null,
    selectedSize: desiredSize,
    price: cartPrice,
  };
}

export async function resolveCheckoutLineVariantId(
  supabase: SupabaseClient,
  line: CheckoutLineInput
): Promise<string | null> {
  const resolved = await resolveCheckoutLineItem(supabase, line);
  return resolved.productVariantId;
}