import 'server-only';

import { supabaseAdmin } from '@/lib/supabase/admin';
import { getActiveSuperPromoPriceMap } from '@/lib/super-promo';
import {
  getVariantCheckoutPrice,
  getDiscountPercentFromPrices,
  normalizePromoDiscountPercent,
} from '@/lib/product-promo';
import { compareSizeLabels, isSizePropertyKey } from '@/lib/variant-stock';
import type { LiveFeaturedProduct, LiveFeaturedVariant } from './types';

function inferCategory(rfProductTypeId?: number | null): 'clothes' | 'shoes' | 'accessories' {
  if (rfProductTypeId === 3) return 'accessories';
  return 'clothes';
}

/**
 * Hydrates a featured product directly from live Supabase tables so stock, prices,
 * promotional discounts, and sizes are always fresh (never relying on cached context).
 */
export async function resolveLiveFeaturedProduct(
  featuredRow: {
    id: string;
    session_id: string;
    product_id: string;
    host_note?: string | null;
    featured_at: string;
  }
): Promise<LiveFeaturedProduct | null> {
  const { data: product, error } = await supabaseAdmin
    .from('products')
    .select(
      `
      productid,
      name,
      subtitle,
      sku,
      rfproducttypeid,
      promodiscountpercent,
      isdeleted,
      isdisabled,
      product_types!products_producttypeid_fkey(name),
      product_images(imageurl, productvariantid, isprimary, sortorder),
      product_variants(
        productvariantid,
        sku,
        price,
        promotional_price,
        quantity,
        trackquantity,
        isvisible,
        product_variant_property_values(
          value,
          properties(name)
        )
      )
    `
    )
    .eq('productid', featuredRow.product_id)
    .maybeSingle();

  if (error || !product || product.isdeleted || product.isdisabled) {
    return null;
  }

  const rawImages = Array.isArray(product.product_images) ? product.product_images : [];
  const sortedImages = [...rawImages].sort((a: any, b: any) => {
    if (a.isprimary && !b.isprimary) return -1;
    if (!a.isprimary && b.isprimary) return 1;
    return (a.sortorder ?? 0) - (b.sortorder ?? 0);
  });

  const variantImageMap = new Map<string, string>();
  for (const img of sortedImages) {
    if (img.productvariantid && img.imageurl && !variantImageMap.has(img.productvariantid)) {
      variantImageMap.set(img.productvariantid, img.imageurl);
    }
  }

  const allImages = Array.from(
    new Set(sortedImages.map((img: any) => img.imageurl).filter(Boolean))
  ) as string[];
  const primaryImage = allImages[0] || '/images/placeholder.png';

  const productPromoPercent = normalizePromoDiscountPercent(product.promodiscountpercent);
  const rawVariants = Array.isArray(product.product_variants) ? product.product_variants : [];
  const visibleVariants = rawVariants.filter((v: any) => v.isvisible !== false);

  const variantIds = visibleVariants.map((v: any) => String(v.productvariantid)).filter(Boolean);
  const superPromoMap = await getActiveSuperPromoPriceMap(supabaseAdmin, variantIds);
  const hasSuperPromo = superPromoMap.size > 0;

  const variants: LiveFeaturedVariant[] = visibleVariants.map((v: any) => {
    const propValues: Record<string, string> = {};
    let size: string | null = null;
    let color: string | null = null;

    const pvvList = Array.isArray(v.product_variant_property_values)
      ? v.product_variant_property_values
      : [];

    for (const pvv of pvvList) {
      const propObj = Array.isArray(pvv.properties) ? pvv.properties[0] : pvv.properties;
      const propName = (propObj?.name || '').trim();
      const val = String(pvv.value || '').trim();
      if (!propName || !val) continue;
      propValues[propName] = val;

      if (!size && isSizePropertyKey(propName, propName)) {
        size = val;
      }
      const lowerName = propName.toLowerCase();
      if (!color && (lowerName === 'color' || lowerName === 'цвят' || lowerName.includes('color') || lowerName.includes('цвят'))) {
        color = val;
      }
    }

    const basePrice = Number(v.price) || 0;
    const variantSuperPromoPrice = superPromoMap.get(v.productvariantid) ?? null;
    const checkoutPrice =
      variantSuperPromoPrice ??
      getVariantCheckoutPrice(v, { promodiscountpercent: productPromoPercent });
    const discountPercent = getDiscountPercentFromPrices(basePrice, checkoutPrice);

    return {
      productvariantid: v.productvariantid,
      sku: v.sku || null,
      price: checkoutPrice,
      originalPrice: basePrice,
      discountPercent,
      quantity: Number(v.quantity) || 0,
      trackquantity: v.trackquantity !== false,
      isvisible: v.isvisible !== false,
      size,
      color,
      propertyValues: propValues,
      imageUrl: variantImageMap.get(v.productvariantid) || primaryImage,
    };
  });

  const totalStock = variants.reduce(
    (sum, v) => sum + (v.trackquantity ? Math.max(0, v.quantity) : 99),
    0
  );

  const inStockVariants = variants.filter((v) => !v.trackquantity || v.quantity > 0);
  const priceSource = inStockVariants.length > 0 ? inStockVariants : variants;
  const minPrice =
    priceSource.length > 0 ? Math.min(...priceSource.map((v) => v.price)) : 0;
  const minOriginalPrice =
    priceSource.length > 0 ? Math.min(...priceSource.map((v) => v.originalPrice)) : minPrice;
  const overallDiscount = getDiscountPercentFromPrices(minOriginalPrice, minPrice);

  const sizeMap = new Map<
    string,
    {
      size: string;
      variantId: string;
      quantity: number;
      inStock: boolean;
      price: number;
      originalPrice: number;
    }
  >();

  for (const v of variants) {
    if (!v.size) continue;
    const isAvailable = !v.trackquantity || v.quantity > 0;
    const existing = sizeMap.get(v.size);
    if (!existing) {
      sizeMap.set(v.size, {
        size: v.size,
        variantId: v.productvariantid,
        quantity: v.trackquantity ? Math.max(0, v.quantity) : 99,
        inStock: isAvailable,
        price: v.price,
        originalPrice: v.originalPrice,
      });
    } else {
      existing.quantity += v.trackquantity ? Math.max(0, v.quantity) : 99;
      if (!existing.inStock && isAvailable) {
        existing.inStock = true;
        existing.variantId = v.productvariantid;
        existing.price = v.price;
      }
    }
  }

  const productTypeObj = Array.isArray(product.product_types)
    ? product.product_types[0]
    : product.product_types;

  return {
    featuredId: featuredRow.id,
    sessionId: featuredRow.session_id,
    productId: product.productid,
    hostNote: featuredRow.host_note || null,
    featuredAt: featuredRow.featured_at,
    name: product.name,
    subtitle: product.subtitle || null,
    sku: product.sku || null,
    productUrl: `/products/${product.productid}`,
    category: inferCategory(product.rfproducttypeid),
    brand: 'ModaBox',
    model: product.sku || product.name,
    type: productTypeObj?.name || 'Fashion',
    imageUrl: primaryImage,
    images: allImages.length > 0 ? allImages : [primaryImage],
    price: minPrice,
    originalPrice: minOriginalPrice,
    discountPercent: overallDiscount,
    isSuperPromo: hasSuperPromo,
    totalStock,
    inStock: variants.length === 0 ? true : variants.some((v) => !v.trackquantity || v.quantity > 0),
    variants,
    availableSizes: Array.from(sizeMap.values()).sort((a, b) => compareSizeLabels(a.size, b.size)),
  };
}
