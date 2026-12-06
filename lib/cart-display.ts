import type { CartItem } from '@/types/cart';
import { getSelectedSizeValue, getVariantSizeLabel, isSizePropertyKey } from '@/lib/variant-stock';

export function sizeFromCartPropertyValues(
  propertyValues?: Record<string, string>
): string | undefined {
  if (!propertyValues) return undefined;
  for (const [name, value] of Object.entries(propertyValues)) {
    const v = String(value ?? '').trim();
    if (!v) continue;
    if (isSizePropertyKey(name, name)) return v;
  }
  return undefined;
}

export function colorFromCartPropertyValues(
  propertyValues?: Record<string, string>
): string | undefined {
  if (!propertyValues) return undefined;
  for (const [name, value] of Object.entries(propertyValues)) {
    const v = String(value ?? '').trim();
    if (!v) continue;
    const lower = name.toLowerCase();
    if (lower.includes('color') || lower.includes('colour') || lower.includes('цвят')) {
      return v;
    }
  }
  return undefined;
}

/** Size shown on cart/checkout — never use stale product-level size when property map has the real value. */
export function getCartItemSize(
  item: Pick<CartItem, 'size' | 'propertyValues'>
): string | undefined {
  const fromProps = sizeFromCartPropertyValues(item.propertyValues);
  const direct = String(item.size ?? '').trim();
  if (fromProps && direct && fromProps.toLowerCase() !== direct.toLowerCase()) {
    return fromProps;
  }
  return direct || fromProps;
}

export function getCartItemColor(
  item: Pick<CartItem, 'color' | 'propertyValues'>
): string | undefined {
  const fromProps = colorFromCartPropertyValues(item.propertyValues);
  const direct = String(item.color ?? '').trim();
  return direct || fromProps;
}

export function buildCartPropertyValuesFromOptions(
  selectedOptions: Record<string, string>,
  propertyNameMap: Record<string, string>
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(selectedOptions)) {
    const v = String(value ?? '').trim();
    if (!v) continue;
    const displayName = propertyNameMap[key] || key;
    out[displayName] = v;
  }
  return out;
}

export function listCartItemPropertyEntries(
  item: Pick<CartItem, 'size' | 'color' | 'propertyValues'>
): Array<[string, string]> {
  if (!item.propertyValues) return [];
  const displaySize = getCartItemSize(item);
  const displayColor = getCartItemColor(item)?.toLowerCase();

  return Object.entries(item.propertyValues).filter(([name, value]) => {
    const v = String(value ?? '').trim();
    if (!v) return false;
    if (displaySize && isSizePropertyKey(name, name) && v.toLowerCase() === displaySize.toLowerCase()) {
      return false;
    }
    const lower = name.toLowerCase();
    if (
      displayColor &&
      (lower.includes('color') || lower.includes('colour') || lower.includes('цвят')) &&
      v.toLowerCase() === displayColor
    ) {
      return false;
    }
    return true;
  });
}

export function resolveSizeForCartItem(params: {
  selectedOptions: Record<string, string>;
  propertyNameMap: Record<string, string>;
  availableOptions?: Record<string, Iterable<string>>;
  variant?: any | null;
  productSize?: string | null;
  hasVariants: boolean;
}): string {
  const fromOptions = getSelectedSizeValue(
    params.selectedOptions,
    params.propertyNameMap,
    params.availableOptions
  );
  if (fromOptions) return fromOptions;
  if (params.variant) {
    const fromVariant = getVariantSizeLabel(params.variant);
    if (fromVariant) return fromVariant;
  }
  if (!params.hasVariants && params.productSize) {
    return String(params.productSize).trim();
  }
  return '';
}