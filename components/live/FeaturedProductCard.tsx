'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import {
  ShoppingBag,
  ExternalLink,
  Check,
  Sparkles,
  Tag,
  AlertCircle,
  Zap,
} from 'lucide-react';
import { useCart } from '@/context/CartContext';
import { useTheme } from '@/context/ThemeContext';
import type { LiveFeaturedProduct, LiveFeaturedVariant } from '@/lib/live/types';

interface FeaturedProductCardProps {
  product: LiveFeaturedProduct | null;
  history?: LiveFeaturedProduct[];
  language?: 'bg' | 'en';
  onSelectHistoryProduct?: (product: LiveFeaturedProduct) => void;
  onTrackEvent?: (
    eventType: 'product_click' | 'add_to_cart',
    productId: string
  ) => void;
  onOpenQuickCheckout: () => void;
}

export default function FeaturedProductCard({
  product,
  history = [],
  language = 'bg',
  onSelectHistoryProduct,
  onTrackEvent,
  onOpenQuickCheckout,
}: FeaturedProductCardProps) {
  const { theme } = useTheme();
  const { addItem } = useCart();

  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(null);
  const [justAdded, setJustAdded] = useState(false);
  const [sizeError, setSizeError] = useState<string | null>(null);

  // Reset selected variant when featured product changes
  useEffect(() => {
    setSizeError(null);
    setJustAdded(false);
    if (!product) {
      setSelectedVariantId(null);
      return;
    }

    // Auto-select if there is only one available in-stock size/variant
    const inStockVariants = product.variants.filter(
      (v) => !v.trackquantity || v.quantity > 0
    );
    if (inStockVariants.length === 1) {
      setSelectedVariantId(inStockVariants[0].productvariantid);
    } else if (product.availableSizes.length === 0 && product.variants.length > 0) {
      setSelectedVariantId(product.variants[0].productvariantid);
    } else {
      setSelectedVariantId(null);
    }
  }, [product?.productId, product?.featuredId]);

  const selectedVariant: LiveFeaturedVariant | null = useMemo(() => {
    if (!product || !selectedVariantId) return null;
    return (
      product.variants.find((v) => v.productvariantid === selectedVariantId) || null
    );
  }, [product, selectedVariantId]);

  const activePrice = selectedVariant?.price ?? product?.price ?? 0;
  const activeOriginalPrice =
    selectedVariant?.originalPrice ?? product?.originalPrice ?? activePrice;
  const activeDiscount =
    selectedVariant?.discountPercent ?? product?.discountPercent ?? null;
  const activeImage = selectedVariant?.imageUrl || product?.imageUrl || '/images/placeholder.png';

  const handleAddToCart = (openCheckoutImmediately: boolean) => {
    if (!product) return;

    const needsSize = product.availableSizes.length > 0;
    if (needsSize && !selectedVariant) {
      setSizeError(
        language === 'bg' ? 'Моля, изберете размер' : 'Please select a size'
      );
      return;
    }

    const chosenVariant = selectedVariant || product.variants[0] || null;
    if (chosenVariant && chosenVariant.trackquantity && chosenVariant.quantity <= 0) {
      setSizeError(
        language === 'bg' ? 'Избраният размер е изчерпан' : 'Selected size is out of stock'
      );
      return;
    }

    setSizeError(null);

    addItem({
      id: chosenVariant ? chosenVariant.productvariantid : product.productId,
      name: product.name,
      brand: product.brand,
      model: product.model,
      type: product.type,
      color: chosenVariant?.color || '',
      size: chosenVariant?.size || undefined,
      price: chosenVariant ? chosenVariant.price : product.price,
      quantity: 1,
      imageUrl: chosenVariant?.imageUrl || product.imageUrl,
      category: product.category,
      propertyValues: chosenVariant?.propertyValues,
    });

    onTrackEvent?.('add_to_cart', product.productId);
    setJustAdded(true);
    setTimeout(() => setJustAdded(false), 1800);

    if (openCheckoutImmediately) {
      onOpenQuickCheckout();
    }
  };

  if (!product) {
    return (
      <div
        className="rounded-2xl border p-5 text-center"
        style={{
          backgroundColor: theme.colors.surface,
          borderColor: theme.colors.border,
        }}
      >
        <div
          className="mx-auto mb-2.5 flex h-11 w-11 items-center justify-center rounded-full"
          style={{ backgroundColor: theme.colors.secondary }}
        >
          <Sparkles className="h-5 w-5" style={{ color: theme.colors.primary }} />
        </div>
        <h3 className="text-sm font-semibold" style={{ color: theme.colors.text }}>
          {language === 'bg'
            ? 'Водещият скоро ще представи продукт'
            : 'Featured product coming up'}
        </h3>
        <p className="mt-1 text-xs" style={{ color: theme.colors.textSecondary }}>
          {language === 'bg'
            ? 'Когато водещият избере артикул, ще можете да изберете размер и да поръчате директно тук.'
            : 'When the host pins an item, you can pick your size and order right here without leaving the stream.'}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Active Featured Product Card */}
      <div
        className="overflow-hidden rounded-2xl border shadow-sm transition-all"
        style={{
          backgroundColor: theme.colors.surface,
          borderColor: theme.colors.border,
        }}
      >
        {/* Top Tag Strip */}
        <div
          className="flex items-center justify-between border-b px-4 py-2 text-xs"
          style={{
            backgroundColor: theme.colors.secondary,
            borderColor: theme.colors.border,
          }}
        >
          <span className="inline-flex items-center gap-1.5 font-semibold" style={{ color: theme.colors.text }}>
            <Tag className="h-3.5 w-3.5" style={{ color: theme.colors.primary }} />
            {language === 'bg' ? 'Представен продукт на живо' : 'Featured Live Now'}
          </span>
          <div className="flex items-center gap-2">
            {product.isSuperPromo && (
              <span className="rounded-full bg-red-600 px-2 py-0.5 text-[10px] font-bold tracking-wide text-white">
                SUPER PROMO
              </span>
            )}
            <Link
              href={product.productUrl}
              target="_blank"
              onClick={() => onTrackEvent?.('product_click', product.productId)}
              className="inline-flex items-center gap-1 font-medium underline-offset-2 hover:underline"
              style={{ color: theme.colors.primary }}
            >
              {language === 'bg' ? 'Детайли' : 'Details'}
              <ExternalLink className="h-3 w-3" />
            </Link>
          </div>
        </div>

        {/* Main Content */}
        <div className="p-4">
          <div className="flex gap-3.5 sm:gap-4">
            {/* Product Thumbnail */}
            <Link
              href={product.productUrl}
              target="_blank"
              onClick={() => onTrackEvent?.('product_click', product.productId)}
              className="relative h-24 w-20 sm:h-28 sm:w-24 shrink-0 overflow-hidden rounded-xl border bg-neutral-100"
              style={{ borderColor: theme.colors.border }}
            >
              <Image
                src={activeImage}
                alt={product.name}
                fill
                sizes="96px"
                className="object-cover"
              />
              {activeDiscount && activeDiscount > 0 && (
                <span className="absolute left-1 top-1 rounded-md bg-red-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                  -{activeDiscount}%
                </span>
              )}
            </Link>

            {/* Name, Price, Stock */}
            <div className="min-w-0 flex-1">
              <h3
                className="font-serif text-base sm:text-lg leading-snug line-clamp-2"
                style={{ color: theme.colors.text }}
              >
                {product.name}
              </h3>

              {product.hostNote && (
                <p
                  className="mt-1 rounded-lg px-2.5 py-1 text-xs"
                  style={{
                    backgroundColor: theme.colors.secondary,
                    color: theme.colors.text,
                  }}
                >
                  {product.hostNote}
                </p>
              )}

              <div className="mt-2 flex flex-wrap items-baseline gap-2">
                <span
                  className="text-lg sm:text-xl font-bold"
                  style={{ color: theme.colors.text }}
                >
                  €{activePrice.toFixed(2)}
                </span>
                {activeOriginalPrice > activePrice && (
                  <span
                    className="text-xs sm:text-sm line-through"
                    style={{ color: theme.colors.textSecondary }}
                  >
                    €{activeOriginalPrice.toFixed(2)}
                  </span>
                )}
                {selectedVariant && selectedVariant.trackquantity && (
                  <span
                    className={`ml-auto text-[11px] font-medium ${
                      selectedVariant.quantity <= 0
                        ? 'text-red-600'
                        : selectedVariant.quantity <= 3
                          ? 'text-amber-600'
                          : 'text-emerald-700'
                    }`}
                  >
                    {selectedVariant.quantity <= 0
                      ? language === 'bg'
                        ? 'Изчерпан'
                        : 'Sold out'
                      : selectedVariant.quantity <= 3
                        ? language === 'bg'
                          ? `Последни ${selectedVariant.quantity} бр.`
                          : `Only ${selectedVariant.quantity} left`
                        : language === 'bg'
                          ? `В наличност (${selectedVariant.quantity})`
                          : `In stock (${selectedVariant.quantity})`}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Size / Variant Picker */}
          {product.availableSizes.length > 0 && (
            <div className="mt-3.5">
              <div className="mb-1.5 flex items-center justify-between">
                <span
                  className="text-xs font-medium"
                  style={{ color: theme.colors.textSecondary }}
                >
                  {language === 'bg' ? 'Изберете размер:' : 'Select size:'}
                </span>
                {sizeError && (
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-red-600">
                    <AlertCircle className="h-3.5 w-3.5" />
                    {sizeError}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {product.availableSizes.map((s) => {
                  const isSelected = selectedVariantId === s.variantId;
                  return (
                    <button
                      key={s.variantId}
                      type="button"
                      disabled={!s.inStock}
                      onClick={() => {
                        setSelectedVariantId(s.variantId);
                        setSizeError(null);
                      }}
                      className={`min-w-[44px] rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                        !s.inStock
                          ? 'cursor-not-allowed opacity-40 line-through'
                          : 'cursor-pointer'
                      }`}
                      style={{
                        backgroundColor: isSelected
                          ? theme.colors.primary
                          : theme.colors.background,
                        color: isSelected ? '#ffffff' : theme.colors.text,
                        borderColor: isSelected
                          ? theme.colors.primary
                          : theme.colors.border,
                      }}
                    >
                      {s.size}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Action Buttons */}
          <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-2">
            <button
              type="button"
              disabled={!product.inStock}
              onClick={() => handleAddToCart(false)}
              className="flex items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-semibold transition disabled:opacity-50"
              style={{
                backgroundColor: theme.colors.background,
                borderColor: theme.colors.primary,
                color: theme.colors.text,
              }}
            >
              {justAdded ? (
                <>
                  <Check className="h-4 w-4 text-emerald-600" />
                  {language === 'bg' ? 'Добавено' : 'Added'}
                </>
              ) : (
                <>
                  <ShoppingBag className="h-4 w-4" />
                  {language === 'bg' ? 'В количката' : 'Add to Cart'}
                </>
              )}
            </button>

            <button
              type="button"
              disabled={!product.inStock}
              onClick={() => handleAddToCart(true)}
              className="flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold text-white transition hover:opacity-95 disabled:opacity-50"
              style={{ backgroundColor: theme.colors.primary }}
            >
              <Zap className="h-4 w-4" />
              {language === 'bg' ? 'Бърза поръчка' : 'Quick Order'}
            </button>
          </div>
        </div>
      </div>

      {/* Previously Shown Items Strip */}
      {history.length > 0 && (
        <div
          className="rounded-2xl border p-3"
          style={{
            backgroundColor: theme.colors.surface,
            borderColor: theme.colors.border,
          }}
        >
          <p
            className="mb-2 text-[11px] font-semibold uppercase tracking-wider"
            style={{ color: theme.colors.textSecondary }}
          >
            {language === 'bg' ? 'Показани в този LIVE' : 'Shown in this LIVE'}
          </p>
          <div className="flex gap-2.5 overflow-x-auto pb-1">
            {history.map((item) => (
              <button
                key={item.productId}
                type="button"
                onClick={() => onSelectHistoryProduct?.(item)}
                className="flex w-44 shrink-0 items-center gap-2.5 rounded-xl border p-2 text-left transition hover:opacity-90"
                style={{
                  backgroundColor: theme.colors.background,
                  borderColor: theme.colors.border,
                }}
              >
                <div className="relative h-12 w-10 shrink-0 overflow-hidden rounded-lg bg-neutral-100">
                  <Image
                    src={item.imageUrl}
                    alt={item.name}
                    fill
                    sizes="40px"
                    className="object-cover"
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <p
                    className="truncate text-xs font-medium"
                    style={{ color: theme.colors.text }}
                  >
                    {item.name}
                  </p>
                  <p
                    className="mt-0.5 text-xs font-bold"
                    style={{ color: theme.colors.primary }}
                  >
                    €{item.price.toFixed(2)}
                  </p>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
