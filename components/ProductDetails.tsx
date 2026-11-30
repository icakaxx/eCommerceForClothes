'use client';

import { useState, useEffect, useMemo } from 'react';
import { Product } from '@/lib/data';
import { useTheme } from '@/context/ThemeContext';
import { useLanguage } from '@/context/LanguageContext';
import { useCart } from '@/context/CartContext';
import { useAuth } from '@/context/AuthContext';
import { translations } from '@/lib/translations';
import { useRouter } from 'next/navigation';
import { ShoppingCart, Heart, Share2 } from 'lucide-react';
import QuickLoginModal from './QuickLoginModal';
import FomoBadge, { type FomoMessage } from './FomoBadge';
import ProductCard from './ProductCard';
import {
  LOW_STOCK_MAX,
  findSameSizeAlternatives,
  findSizePropertyKey,
  getOptionStockQuantity,
  getOptionStockStatus,
} from '@/lib/variant-stock';
import { getVariantEffectivePrice, getDiscountPercentFromPrices } from '@/lib/product-promo';
import type { SuperPromoDisplayItem } from '@/lib/super-promo';

interface ProductDetailsProps {
  product: Product;
  superPromo?: SuperPromoDisplayItem | null;
  onVariantChange?: (images: string[] | string | undefined) => void;
  hideTitleOnMobile?: boolean;
}


interface Variant {
  productvariantid: string;
  sku?: string;
  price?: number;
  quantity: number;
  isvisible: boolean;
  ProductVariantPropertyvalues?: Array<{
    propertyid: string;
    Property?: {
      propertyid: string;
      name: string;
    };
    value: string;
  }>;
  ProductVariantPropertyValues?: Array<{
    propertyid: string;
    Property?: {
      propertyid: string;
      name: string;
    };
    value: string;
  }>;
  imageurl?: string;
  images?: string[];
  IsPrimaryImage?: boolean;
  trackquantity?: boolean;
  product_variant_property_values?: Array<{
    propertyid: string;
    properties?: { name: string };
    value: string;
  }>;
}

export default function ProductDetails({ product, superPromo, onVariantChange, hideTitleOnMobile }: ProductDetailsProps) {
  const { theme } = useTheme();
  const { language } = useLanguage();
  const { addItem, openCart } = useCart();
  const { user, isAuthenticated } = useAuth();
  const router = useRouter();
  const t = translations[language];

  // State for variant selection
  const [variants, setVariants] = useState<Variant[]>([]);
  const [selectedVariant, setSelectedVariant] = useState<Variant | null>(null);
  const [selectedOptions, setSelectedOptions] = useState<Record<string, string>>({});
  const [availableOptions, setAvailableOptions] = useState<Record<string, Set<string>>>({});
  const [propertyNameMap, setPropertyNameMap] = useState<Record<string, string>>({}); // Maps lowercase keys to original property names

  // State for favorites and share
  const [isFavorited, setIsFavorited] = useState(false);
  const [isTogglingFavorite, setIsTogglingFavorite] = useState(false);
  const [showLoginModal, setShowLoginModal] = useState(false);
  const [shareMessage, setShareMessage] = useState('');
  const [favoriteCount, setFavoriteCount] = useState(0);
  const [sameSizeAlternatives, setSameSizeAlternatives] = useState<Product[]>([]);
  const [loadingAlternatives, setLoadingAlternatives] = useState(false);

  // Check if product is favorited and get favorite count on mount
  useEffect(() => {
    const productId = product.id || product.productid
    
    // Check favorite status if authenticated
    if (isAuthenticated && user && productId) {
      const checkFavorite = async () => {
        try {
          const response = await fetch('/api/favorites/check', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              userId: user.id,
              productId: productId
            })
          })
          const data = await response.json()
          if (data.success) {
            setIsFavorited(data.isFavorited)
          }
        } catch {
          // Non-critical: favorite state unavailable
        }
      }
      checkFavorite()
    }

    // Get favorite count (public, no auth required)
    const fetchFavoriteCount = async () => {
      try {
        const response = await fetch(`/api/products/${productId}/favorite-count`)
        const data = await response.json()
        if (data.success) {
          setFavoriteCount(data.count)
        }
      } catch {
        // Non-critical: favorite count unavailable
      }
    }
    fetchFavoriteCount()
  }, [isAuthenticated, user, product.id, product.productid])

  useEffect(() => {
    // Extract variants from product - handle both Variants and variants
    const productVariants = product.variants || product.Variants || [];

    if (Array.isArray(productVariants) && productVariants.length > 0) {
      const visibleVariants = productVariants.filter((v: any) => v.isvisible !== false);
      setVariants(visibleVariants);

      // Build available options map
      const optionsMap: Record<string, Set<string>> = {};
      const nameMap: Record<string, string> = {}; // Maps lowercase keys to original property names
      visibleVariants.forEach((variant: any) => {
        // Handle both naming conventions
        const propertyValues =
          variant.ProductVariantPropertyvalues ||
          variant.ProductVariantPropertyValues ||
          variant.product_variant_property_values ||
          [];

        propertyValues.forEach((pv: any) => {
          // Get original property name with proper capitalization
          const originalPropertyName = pv.Property?.name || pv.Property?.Name || pv.propertyid || '';
          // Use lowercase for key matching
          const propertyNameKey = originalPropertyName.toLowerCase();
          const propertyValue = pv.value || pv.Value || '';

          if (propertyNameKey && propertyValue) {
            // Store original property name mapping
            if (!nameMap[propertyNameKey]) {
              nameMap[propertyNameKey] = originalPropertyName;
            }
            if (!optionsMap[propertyNameKey]) {
              optionsMap[propertyNameKey] = new Set();
            }
            optionsMap[propertyNameKey].add(propertyValue);
          }
        });
      });
      setAvailableOptions(optionsMap);
      setPropertyNameMap(nameMap);

      // Select super promo variant, primary variant, or first available
      if (visibleVariants.length > 0) {
        const promoVariant = superPromo?.productvariantid
          ? visibleVariants.find(
              (v: any) => v.productvariantid === superPromo.productvariantid
            )
          : null;
        const primaryVariant =
          promoVariant ||
          visibleVariants.find((v: any) => v.IsPrimaryImage) ||
          visibleVariants[0];
        setSelectedVariant(primaryVariant);

        // Set initial selected options
        const initialOptions: Record<string, string> = {};
        const primaryPropertyValues =
          primaryVariant.ProductVariantPropertyvalues ||
          primaryVariant.ProductVariantPropertyValues ||
          primaryVariant.product_variant_property_values ||
          [];
        primaryPropertyValues.forEach((pv: any) => {
          // Get original property name with proper capitalization
          const originalPropertyName = pv.Property?.name || pv.Property?.Name || pv.propertyid || '';
          // Use lowercase for key matching
          const propertyNameKey = originalPropertyName.toLowerCase();
          const propertyValue = pv.value || pv.Value || '';

          if (propertyNameKey && propertyValue) {
            initialOptions[propertyNameKey] = propertyValue;
          }
        });
        setSelectedOptions(initialOptions);

        // Notify parent of initial variant images (only once on mount)
        if (onVariantChange) {
          if (primaryVariant.images && primaryVariant.images.length > 0) {
            onVariantChange(primaryVariant.images);
          } else if (primaryVariant.imageurl) {
            onVariantChange([primaryVariant.imageurl]);
          } else if (product.images && product.images.length > 0) {
            onVariantChange(product.images);
          }
        }
      }
    }
  }, [product.variants, product.Variants, superPromo?.productvariantid]);

  const handleOptionChange = (propertyName: string, value: string) => {
    const newOptions = { ...selectedOptions, [propertyName]: value };
    setSelectedOptions(newOptions);

    // Find matching variant
    const matchingVariant = variants.find((variant) => {
      // Handle both naming conventions
      const propertyValues =
        variant.ProductVariantPropertyvalues ||
        variant.ProductVariantPropertyValues ||
        variant.product_variant_property_values ||
        [];
      if (propertyValues.length === 0) return false;

      const variantOptions: Record<string, string> = {};
      propertyValues.forEach((pv: any) => {
        // Get original property name with proper capitalization
        const originalPropertyName = pv.Property?.name || pv.Property?.Name || pv.propertyid || '';
        // Use lowercase for key matching
        const propNameKey = originalPropertyName.toLowerCase();
        const propValue = pv.value || pv.Value || '';

        if (propNameKey && propValue) {
          variantOptions[propNameKey] = propValue;
        }
      });

      // Check if all selected options match this variant
      return Object.keys(newOptions).every(
        (key) => variantOptions[key] === newOptions[key]
      );
    });

    if (matchingVariant) {
      setSelectedVariant(matchingVariant);

      // Notify parent component of image change - prioritize variant images, fall back to imageurl, then product images
      if (onVariantChange) {
        if (matchingVariant.images && matchingVariant.images.length > 0) {
          // Variant has specific images - use those
          onVariantChange(matchingVariant.images);
        } else if (matchingVariant.imageurl) {
          // Variant has single image - use that
          onVariantChange([matchingVariant.imageurl]);
        } else if (product.images && product.images.length > 0) {
          // Fall back to product general images
          onVariantChange(product.images);
        } else {
          // No images available
          onVariantChange(undefined);
        }
      }
    } else {
      // No matching variant - show general product images
      if (onVariantChange && product.images && product.images.length > 0) {
        onVariantChange(product.images);
      }
    }
  };

  // Get current price and quantity
  const basePricing = getVariantEffectivePrice(selectedVariant || { price: product.price }, product);
  const superPromoActive = Boolean(
    superPromo &&
      selectedVariant?.productvariantid === superPromo.productvariantid
  );
  const selectedPricing = superPromoActive
    ? {
        original: superPromo!.originalPrice,
        sale: superPromo!.promoPrice,
        promoActive: true,
        promoPercent:
          superPromo!.discountPercent ||
          getDiscountPercentFromPrices(superPromo!.originalPrice, superPromo!.promoPrice),
      }
    : basePricing;
  const originalPrice = selectedPricing.original;
  const promoActive = selectedPricing.promoActive;
  const promoPercent = selectedPricing.promoPercent;
  const currentPrice = selectedPricing.sale;
  const rawQuantity = selectedVariant?.quantity ?? product.quantity ?? 0;
  const tracksStock =
    selectedVariant == null ||
    (selectedVariant.trackquantity !== false && selectedVariant.trackquantity !== null);
  const currentQuantity = tracksStock ? Math.max(0, Number(rawQuantity) || 0) : rawQuantity;
  const currentPriceBgn = currentPrice * 1.95;
  const originalPriceBgn = originalPrice * 1.95;

  const selectedSizeKey = findSizePropertyKey(selectedOptions, propertyNameMap);
  const selectedSizeValue = selectedSizeKey ? selectedOptions[selectedSizeKey] : null;

  const currentStockStatus = !tracksStock
    ? 'in_stock'
    : currentQuantity <= 0
      ? 'out_of_stock'
      : currentQuantity <= LOW_STOCK_MAX
        ? 'low_stock'
        : 'in_stock';

  useEffect(() => {
    const productId = String(product.id || product.productid || '');

    if (currentStockStatus !== 'out_of_stock' || !selectedSizeValue) {
      setSameSizeAlternatives([]);
      return;
    }

    let cancelled = false;

    const loadAlternatives = async () => {
      setLoadingAlternatives(true);
      try {
        const response = await fetch('/api/products');
        const data = await response.json();
        if (!response.ok || !data.success || !Array.isArray(data.products)) {
          if (!cancelled) setSameSizeAlternatives([]);
          return;
        }

        const alternatives = findSameSizeAlternatives(data.products, {
          sizeValue: selectedSizeValue,
          excludeProductId: productId,
          producttypeid: product.productTypeID || (product as any).producttypeid,
          rfproducttypeid: (product as any).rfproducttypeid ?? null,
          limit: 4,
        });

        if (!cancelled) setSameSizeAlternatives(alternatives);
      } catch {
        if (!cancelled) setSameSizeAlternatives([]);
      } finally {
        if (!cancelled) setLoadingAlternatives(false);
      }
    };

    loadAlternatives();
    return () => {
      cancelled = true;
    };
  }, [
    currentStockStatus,
    selectedSizeValue,
    product.id,
    product.productid,
    product.productTypeID,
    (product as any).producttypeid,
    (product as any).rfproducttypeid,
  ]);

  // Memoize FOMO messages to prevent recreation on every render
  const fomoMessages = useMemo(() => {
    const messages: FomoMessage[] = [];
    
    // Stock-based messages (low stock: 1–3)
    if (tracksStock && currentQuantity > 0 && currentQuantity <= LOW_STOCK_MAX) {
      messages.push({
        text: language === 'bg' 
          ? `Остават само ${currentQuantity} налични` 
          : `Only ${currentQuantity} left in stock`,
        tone: 'warning'
      });
      messages.push({
        text: language === 'bg' 
          ? 'Малко на брой — поръчайте скоро' 
          : 'Low stock — order soon',
        tone: 'warning'
      });
    }
    
    if (tracksStock && currentQuantity > LOW_STOCK_MAX && currentQuantity <= 10) {
      messages.push({
        text: language === 'bg' 
          ? 'Почти изчерпано' 
          : 'Almost gone',
        tone: 'neutral'
      });
    }
    
    // Social proof messages (using safe approximations)
    messages.push({
      text: language === 'bg' 
        ? 'Популярен избор тази седмица' 
        : 'Popular choice this week',
      tone: 'success'
    });
    
    messages.push({
      text: language === 'bg' 
        ? 'Един от нашите най-продавани' 
        : 'One of our best sellers',
      tone: 'success'
    });
    
    messages.push({
      text: language === 'bg' 
        ? 'Трендов продукт в момента' 
        : 'Trending right now',
      tone: 'neutral'
    });
    
    // Time-based urgency
    messages.push({
      text: language === 'bg' 
        ? 'Високо търсене днес' 
        : 'High demand today',
      tone: 'neutral'
    });
    
    return messages;
  }, [currentQuantity, language, tracksStock]);

  const getCategoryLabel = () => {
    if (product.category === 'clothes') return product.type || t.clothes;
    if (product.category === 'shoes') return t.shoes;
    if (product.category === 'accessories') return t.accessories;
    return '';
  };

  const handleBackToStore = () => {
    router.push(`/`);
  };

  const handleAddToCart = () => {
    if (product.awaitingrestock) return;
    if (!tracksStock || currentQuantity <= 0) return;

    // Use selectedOptions to get only the selected property values (not all available options)
    const cartCompatiblePropertyValues: Record<string, string> = {};
    
    // Build property values from selectedOptions (user's actual selections)
    if (selectedOptions && Object.keys(selectedOptions).length > 0) {
      Object.entries(selectedOptions).forEach(([key, value]) => {
        // Use the property name mapping to get the correct display name
        const displayName = propertyNameMap[key.toLowerCase()] || key;
        cartCompatiblePropertyValues[displayName] = String(value);
      });
    }

    if (variants.length > 0 && !selectedVariant?.productvariantid) {
      return;
    }

    // Add item to cart
    addItem({
      id: selectedVariant?.productvariantid || product.id,
      name: `${product.brand} ${product.model}`,
      brand: product.brand,
      model: product.model,
      type: product.type,
      color: product.color,
      size: selectedSizeValue || selectedOptions['Size'] || selectedOptions['size'] || product.size,
      price: currentPrice,
      quantity: 1, // Default to 1, user can adjust in cart
      imageUrl: selectedVariant?.imageurl || product.images?.[0] || '/image.png',
      category: product.category,
      propertyValues: Object.keys(cartCompatiblePropertyValues).length > 0 ? cartCompatiblePropertyValues : undefined,
    });

    // Open cart drawer
    openCart();
  };

  const handleShare = async () => {
    const shareData = {
      title: `${product.brand} ${product.model}`,
      text: `Check out this ${product.type || 'product'} from ${product.brand}`,
      url: window.location.href,
    };

    try {
      if (navigator.share) {
        await navigator.share(shareData);
        setShareMessage('Shared successfully!');
      } else {
        // Fallback: Copy to clipboard
        await navigator.clipboard.writeText(window.location.href);
        setShareMessage('Link copied to clipboard!');
      }
      setTimeout(() => setShareMessage(''), 3000);
    } catch {
      // Share API unavailable or cancelled
    }
  };

  const handleFavorite = async () => {
    if (!isAuthenticated || !user) {
      setShowLoginModal(true)
      return
    }

    setIsTogglingFavorite(true)
    const productId = product.id || product.productid

    try {
      const response = await fetch('/api/favorites', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: user.id,
          productId: String(productId || '')
        })
      })

      const data = await response.json()
      if (data.success) {
        setIsFavorited(data.isFavorited)
        // Update favorite count
        const countResponse = await fetch(`/api/products/${productId}/favorite-count`)
        const countData = await countResponse.json()
        if (countData.success) {
          setFavoriteCount(countData.count)
        }
      }
    } catch {
      // Non-critical: favorite toggle failed
    } finally {
      setIsTogglingFavorite(false)
    }
  };

  return (
    <div className="product-details flex flex-col">
      {/* Back button + Title + Subtitle — hidden on mobile when hideTitleOnMobile is set */}
      <div className={hideTitleOnMobile ? 'hidden md:block' : ''}>
        {/* Back button - order 1 */}
        <button
          onClick={handleBackToStore}
          className="mb-4 flex items-center gap-2 text-sm transition-colors duration-300 hover:underline order-1"
          style={{ color: theme.colors.textSecondary }}
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M19 12H5M12 19l-7-7 7-7" />
          </svg>
          {t.backTo} {getCategoryLabel()}
        </button>

        {/* Product Name and Actions - order 2 */}
        <div className="flex items-start justify-between gap-4 mb-2 order-2">
          <h1 
            className="product__single__name text-3xl md:text-4xl font-bold capitalize transition-colors duration-300 flex-1"
            style={{ color: theme.colors.text }}
          >
            {product.brand} {product.model}
          </h1>
          
          {/* Share and Wishlist Buttons */}
          <div className="flex gap-2">
            <button
              onClick={handleShare}
              className="p-2 rounded-full hover:opacity-80 transition-all duration-200"
              style={{ 
                backgroundColor: theme.colors.surface,
                border: `1px solid ${theme.colors.border}`
              }}
              title={t.share}
            >
              <Share2 size={20} style={{ color: theme.colors.text }} />
            </button>
            <button
              onClick={handleFavorite}
              disabled={isTogglingFavorite}
              className="p-2 rounded-full hover:opacity-80 transition-all duration-200 disabled:opacity-50"
              style={{ 
                backgroundColor: theme.colors.surface,
                border: `1px solid ${theme.colors.border}`
              }}
              title={isFavorited ? t.removeFromFavorites : t.addToFavorites}
            >
              <Heart 
                size={20} 
                style={{ color: isFavorited ? '#ef4444' : theme.colors.text }}
                fill={isFavorited ? '#ef4444' : 'none'}
              />
            </button>
          </div>
        </div>

        {/* Share Message */}
        {shareMessage && (
          <div 
            className="mb-2 px-3 py-1.5 text-sm rounded-md order-2"
            style={{
              backgroundColor: theme.colors.surface,
              color: theme.colors.text
            }}
          >
            {shareMessage}
          </div>
        )}

        {/* Product Subtitle (if available) */}
        {product.subtitle && (
          <p 
            className="text-lg mb-2 transition-colors duration-300 order-2"
            style={{ color: theme.colors.textSecondary }}
          >
            {product.subtitle}
          </p>
        )}
      </div>

      {/* Price - order 4 */}
      <div 
        className="mb-8 pb-6 border-b order-4"
        style={{ borderColor: theme.colors.border }}
      >
        {promoActive && (
          <div className="mb-2">
            {superPromoActive ? (
              <span
                className="inline-flex items-center px-2.5 py-1 text-xs font-bold rounded-md text-white tracking-wider"
                style={{ background: 'linear-gradient(135deg, #f59e0b 0%, #dc2626 100%)' }}
              >
                SUPER PROMO −{promoPercent}%
              </span>
            ) : (
              <span
                className="inline-flex items-center px-2.5 py-1 text-xs font-semibold rounded-md text-white tracking-wide"
                style={{ backgroundColor: '#b91c1c' }}
              >
                ПРОМОЦИЯ −{promoPercent}%
              </span>
            )}
          </div>
        )}
        {promoActive && (
          <div
            className="text-lg line-through mb-1 transition-colors duration-300"
            style={{ color: theme.colors.textSecondary }}
          >
            €{originalPrice.toFixed(2)} / {originalPriceBgn.toFixed(2)} лв
          </div>
        )}
        <div 
          className="text-4xl font-bold transition-colors duration-300"
          style={{ color: promoActive ? '#b91c1c' : theme.colors.primary }}
        >
          €{currentPrice.toFixed(2)} / {currentPriceBgn.toFixed(2)} лв
        </div>
        <div 
          className="text-sm mt-1 transition-colors duration-300"
          style={{ color: theme.colors.textSecondary }}
        >
          {t.inclVAT}
        </div>
        
        {/* FOMO Badge - Product Page */}
        {fomoMessages.length > 0 && (
          <div className="mt-4">
            <FomoBadge 
              messages={fomoMessages} 
              rotationInterval={8000}
              enabled={true}
            />
          </div>
        )}
      </div>

      {/* Variant Options - order 5 */}
      {Object.keys(availableOptions).length > 0 && (
        <div className="mb-8 order-5">
          <h3
            className="text-lg font-semibold mb-4 transition-colors duration-300"
            style={{ color: theme.colors.text }}
          >
            {t.selectOptions}
          </h3>
          {Object.entries(availableOptions).map(([propertyNameKey, values]) => {
            // Get original property name with proper capitalization
            const displayName = propertyNameMap[propertyNameKey] || propertyNameKey;
            return (
            <div key={propertyNameKey} className="mb-4">
              <label
                className="block text-sm font-medium mb-2 transition-colors duration-300"
                style={{ color: theme.colors.text }}
              >
                {displayName}
              </label>
              <div className="flex flex-wrap gap-2">
                {Array.from(values).map((value) => {
                  const isSelected = selectedOptions[propertyNameKey] === value;
                  const optionQty = getOptionStockQuantity(
                    variants,
                    selectedOptions,
                    propertyNameKey,
                    value
                  );
                  const optionStatus = getOptionStockStatus(optionQty);
                  const isOut = optionStatus === 'out_of_stock';
                  const isLow = optionStatus === 'low_stock';

                  return (
                    <button
                      key={value}
                      type="button"
                      onClick={() => handleOptionChange(propertyNameKey, value)}
                      className={`relative px-4 py-2 rounded-lg border-2 transition-all duration-200 ${
                        isOut ? 'opacity-70' : 'hover:scale-105'
                      }`}
                      style={{
                        borderColor: isSelected
                          ? theme.colors.primary
                          : isOut
                            ? '#fca5a5'
                            : isLow
                              ? '#fcd34d'
                              : theme.colors.border,
                        backgroundColor: isSelected ? theme.colors.primary : 'transparent',
                        color: isSelected ? '#ffffff' : theme.colors.text,
                        textDecoration: isOut && !isSelected ? 'line-through' : 'none',
                      }}
                      aria-label={
                        isOut
                          ? `${value} — ${t.outOfStockForOption}`
                          : isLow
                            ? `${value} — ${t.lowStockForOption.replace('{n}', String(optionQty))}`
                            : value
                      }
                    >
                      <span className="flex flex-col items-center gap-0.5">
                        <span>{value}</span>
                        {optionStatus !== 'untracked' && (
                          <span
                            className="text-[10px] font-medium leading-tight"
                            style={{
                              color: isSelected
                                ? 'rgba(255,255,255,0.9)'
                                : isOut
                                  ? '#dc2626'
                                  : isLow
                                    ? '#b45309'
                                    : theme.colors.textSecondary,
                            }}
                          >
                            {isOut
                              ? t.outOfStockForOption
                              : isLow
                                ? t.lowStockForOption.replace('{n}', String(optionQty))
                                : `${optionQty} ${product.category === 'shoes' ? t.pairs : t.pcs}`}
                          </span>
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
            );
          })}
        </div>
      )}

      {/* Favorite Count - order 6 */}
      {favoriteCount > 0 && (
        <div 
          className="mb-6 order-6"
          style={{ color: theme.colors.textSecondary }}
        >
          <div className="flex items-center gap-2 text-sm">
            <Heart size={16} style={{ color: '#ef4444' }} fill="#ef4444" />
            <span>
              {favoriteCount} {t.peopleFavorited}
            </span>
          </div>
        </div>
      )}

      {/* Product Attributes - order 7 */}
      <div className="product__single__attributes mb-8 order-7">
        <h3
          className="text-lg font-semibold mb-4 transition-colors duration-300"
          style={{ color: theme.colors.text }}
        >
          {t.productDetails}
        </h3>
        <ul
          className="space-y-3 transition-colors duration-300"
          style={{ color: theme.colors.textSecondary }}
        >
          <li className="flex">
            <span className="font-medium w-32" style={{ color: theme.colors.text }}>{t.brand}:</span>
            <span>{product.brand}</span>
          </li>
          <li className="flex">
            <span className="font-medium w-32" style={{ color: theme.colors.text }}>{t.model}:</span>
            <span>{product.model}</span>
          </li>
          <li className="flex">
            <span className="font-medium w-32" style={{ color: theme.colors.text }}>{t.category}:</span>
            <span className="capitalize">{getCategoryLabel()}</span>
          </li>
        </ul>
      </div>

      {/* Stock Availability */}
      <div 
        className="p-4 rounded-lg mb-6 order-6"
        style={{ 
          backgroundColor: theme.colors.surface,
          border: `1px solid ${
            currentStockStatus === 'out_of_stock'
              ? '#fecaca'
              : currentStockStatus === 'low_stock'
                ? '#fde68a'
                : theme.colors.border
          }`
        }}
      >
        <div className="flex items-center gap-2 mb-2">
          {currentStockStatus === 'in_stock' && (
            <>
              <svg
                xmlns="http://www.w3.org/2000/svg"
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                style={{ color: '#10b981' }}
              >
                <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path>
                <polyline points="22 4 12 14.01 9 11.01"></polyline>
              </svg>
              <span className="font-semibold" style={{ color: '#10b981' }}>
                {t.inStock}
              </span>
            </>
          )}
          {currentStockStatus === 'low_stock' && (
            <>
              <svg
                xmlns="http://www.w3.org/2000/svg"
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                style={{ color: '#d97706' }}
              >
                <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path>
                <line x1="12" y1="9" x2="12" y2="13"></line>
                <line x1="12" y1="17" x2="12.01" y2="17"></line>
              </svg>
              <span className="font-semibold" style={{ color: '#d97706' }}>
                {t.lowStock}
              </span>
            </>
          )}
          {currentStockStatus === 'out_of_stock' && (
            <>
              <svg
                xmlns="http://www.w3.org/2000/svg"
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                style={{ color: '#ef4444' }}
              >
                <circle cx="12" cy="12" r="10"></circle>
                <line x1="15" y1="9" x2="9" y2="15"></line>
                <line x1="9" y1="9" x2="15" y2="15"></line>
              </svg>
              <span className="font-semibold" style={{ color: '#ef4444' }}>
                {t.outOfStock}
              </span>
            </>
          )}
        </div>

        {tracksStock && (
          <p
            className="text-sm transition-colors duration-300"
            style={{ color: theme.colors.textSecondary }}
          >
            {t.available}:{' '}
            <span className="font-medium" style={{ color: theme.colors.text }}>
              {currentQuantity} {product.category === 'shoes' ? t.pairs : t.pcs}
            </span>
          </p>
        )}

        {currentStockStatus === 'low_stock' && (
          <p className="text-sm mt-2" style={{ color: '#b45309' }}>
            {t.lowStockForOption.replace('{n}', String(currentQuantity))}
          </p>
        )}

        {currentStockStatus === 'out_of_stock' && selectedSizeValue && (
          <p className="text-sm mt-2 font-medium" style={{ color: '#dc2626' }}>
            {t.outOfStockForSize.replace('{size}', selectedSizeValue)}
          </p>
        )}

        {currentStockStatus === 'out_of_stock' && !selectedSizeValue && (
          <p className="text-sm mt-2 font-medium" style={{ color: '#dc2626' }}>
            {t.outOfStock}
          </p>
        )}
      </div>

      {/* Same-size alternatives when out of stock */}
      {currentStockStatus === 'out_of_stock' && selectedSizeValue && (
        <div className="mb-6 order-7">
          <h3
            className="text-lg font-semibold mb-4"
            style={{ color: theme.colors.text }}
          >
            {t.sameSizeAlternatives.replace('{size}', selectedSizeValue)}
          </h3>
          {loadingAlternatives ? (
            <div className="flex items-center gap-2 text-sm" style={{ color: theme.colors.textSecondary }}>
              <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-gray-400" />
              {language === 'bg' ? 'Зареждане...' : 'Loading...'}
            </div>
          ) : sameSizeAlternatives.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {sameSizeAlternatives.map((alt) => (
                <ProductCard
                  key={String(alt.id || alt.productid)}
                  product={alt}
                />
              ))}
            </div>
          ) : (
            <p className="text-sm" style={{ color: theme.colors.textSecondary }}>
              {language === 'bg'
                ? `Няма други артикули в размер ${selectedSizeValue} в момента.`
                : `No other items in size ${selectedSizeValue} right now.`}
            </p>
          )}
        </div>
      )}

      {/* Add to Cart Button - order 8 */}
      {product.awaitingrestock ? (
        <div className="mb-6 order-8">
          <div
            className="w-full px-6 py-4 rounded-xl text-center"
            style={{
              backgroundColor: theme.colors.secondary,
              border: `1px solid ${theme.colors.border}`,
            }}
          >
            <p className="font-semibold mb-1" style={{ color: theme.colors.text }}>
              {t.outOfStockTitle}
            </p>
            <p className="text-sm" style={{ color: theme.colors.textSecondary }}>
              {t.restockComingSoon}
            </p>
          </div>
        </div>
      ) : product.visible && tracksStock && currentQuantity > 0 ? (
        <div className="mb-6 order-8">
          <button
            onClick={handleAddToCart}
            className="w-full px-6 py-3 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors duration-300 flex items-center justify-center gap-2 font-medium"
          >
            <ShoppingCart size={20} />
            {t.addToCart}
          </button>
        </div>
      ) : null}

      {/* Quick Login Modal */}
      <QuickLoginModal
        isOpen={showLoginModal}
        onClose={() => setShowLoginModal(false)}
        productId={String(product.id || product.productid || '')}
        onLoginSuccess={() => {
          setShowLoginModal(false)
          // Refresh favorite status after login
          if (isAuthenticated && user) {
            const checkFavorite = async () => {
              try {
                const response = await fetch('/api/favorites/check', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              userId: user.id,
              productId: String(product.id || product.productid || '')
            })
                })
                const data = await response.json()
                if (data.success) {
                  setIsFavorited(data.isFavorited)
                }
              } catch {
                // Non-critical: favorite state unavailable
              }
            }
            checkFavorite()
          }
        }}
      />
     
    </div>
  );
}

