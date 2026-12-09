'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import {
  ChevronsRight,
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  ShoppingBag,
  Users,
  LayoutList,
  Heart,
  X,
  ExternalLink,
  AlertCircle,
  Send,
} from 'lucide-react';
import { useCart } from '@/context/CartContext';
import { useAuth } from '@/context/AuthContext';
import type {
  LiveChatMessage,
  LiveFeaturedProduct,
  LiveFeaturedVariant,
} from '@/lib/live/types';
import type { ReactionEmoji } from './LiveChat';

interface LiveProductOverlayProps {
  product: LiveFeaturedProduct | null;
  history: LiveFeaturedProduct[];
  viewerCount: number;
  sessionId: string | null;
  viewerKey: string;
  messages: LiveChatMessage[];
  chatEnabled: boolean;
  language?: 'bg' | 'en';
  onSelectProduct: (product: LiveFeaturedProduct) => void;
  onTrackEvent: (
    eventType: 'product_click' | 'add_to_cart',
    productId: string
  ) => void;
  onOpenCheckout: () => void;
  onSendReaction: (emoji: ReactionEmoji) => void;
  onOptimisticMessage?: (msg: LiveChatMessage) => void;
}

export default function LiveProductOverlay({
  product,
  history,
  viewerCount,
  sessionId,
  viewerKey,
  messages,
  chatEnabled,
  language = 'bg',
  onSelectProduct,
  onTrackEvent,
  onOpenCheckout,
  onSendReaction,
  onOptimisticMessage,
}: LiveProductOverlayProps) {
  const { addItem, totalItems } = useCart();
  const { user, isAuthenticated } = useAuth();

  const [collapsed, setCollapsed] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [activeImageIndex, setActiveImageIndex] = useState(0);
  const [itemsSheetOpen, setItemsSheetOpen] = useState(false);
  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(null);
  const [sizePrompt, setSizePrompt] = useState(false);
  const cardTouchStartYRef = useRef<number | null>(null);

  // Swipe-to-buy pointer state
  const trackRef = useRef<HTMLDivElement>(null);
  const [dragProgress, setDragProgress] = useState(0); // 0..1
  const [isDragging, setIsDragging] = useState(false);
  const [swipedSuccess, setSwipedSuccess] = useState(false);
  const dragStartXRef = useRef(0);
  const maxTravelRef = useRef(1);

  // Mobile quick comment input (shown over video like eBay LIVE)
  const [quickComment, setQuickComment] = useState('');
  const [sendingComment, setSendingComment] = useState(false);
  const [commentNotice, setCommentNotice] = useState<string | null>(null);

  // Reset selected variant when featured product changes
  useEffect(() => {
    setSizePrompt(false);
    setSwipedSuccess(false);
    setDragProgress(0);
    setExpanded(false);
    setActiveImageIndex(0);
    if (!product) {
      setSelectedVariantId(null);
      return;
    }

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
  const galleryImages = useMemo(() => {
    if (!product) return ['/images/placeholder.png'];
    const list = [
      ...(selectedVariant?.imageUrl ? [selectedVariant.imageUrl] : []),
      ...(product.images?.length ? product.images : [product.imageUrl]),
    ].filter(Boolean);
    return Array.from(new Set(list));
  }, [product, selectedVariant?.imageUrl]);
  const activeImage =
    galleryImages[activeImageIndex] || galleryImages[0] || '/images/placeholder.png';
  const isSoldOut = Boolean(product && !product.inStock);

  const openExpandedPreview = () => {
    if (!product) return;
    setActiveImageIndex(0);
    setExpanded(true);
    onTrackEvent('product_click', product.productId);
  };

  const handleCardTouchStart = (e: React.TouchEvent) => {
    cardTouchStartYRef.current = e.touches[0]?.clientY ?? null;
  };

  const handleCardTouchEnd = (e: React.TouchEvent) => {
    if (cardTouchStartYRef.current === null) return;
    const endY = e.changedTouches[0]?.clientY ?? cardTouchStartYRef.current;
    const deltaY = endY - cardTouchStartYRef.current;
    cardTouchStartYRef.current = null;

    if (!expanded && deltaY < -35) {
      openExpandedPreview();
    } else if (expanded && deltaY > 40) {
      setExpanded(false);
    }
  };

  const allShownItems = useMemo(() => {
    const list: LiveFeaturedProduct[] = [];
    if (product) list.push(product);
    for (const item of history) {
      if (!list.some((x) => x.productId === item.productId)) {
        list.push(item);
      }
    }
    return list;
  }, [product, history]);

  const triggerCheckout = () => {
    if (!product || isSoldOut) return;

    const needsSize = product.availableSizes.length > 0;
    if (needsSize && !selectedVariant) {
      setSizePrompt(true);
      setDragProgress(0);
      return;
    }

    const chosenVariant = selectedVariant || product.variants[0] || null;
    if (chosenVariant && chosenVariant.trackquantity && chosenVariant.quantity <= 0) {
      setSizePrompt(true);
      setDragProgress(0);
      return;
    }

    setSizePrompt(false);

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

    onTrackEvent('add_to_cart', product.productId);
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      try {
        navigator.vibrate(25);
      } catch {}
    }

    setSwipedSuccess(true);
    setDragProgress(1);
    setExpanded(false);
    onOpenCheckout();

    setTimeout(() => {
      setSwipedSuccess(false);
      setDragProgress(0);
    }, 900);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!product || isSoldOut || swipedSuccess) return;
    const track = trackRef.current;
    if (!track) return;

    e.currentTarget.setPointerCapture(e.pointerId);
    const thumbSize = 44;
    const padding = 8;
    maxTravelRef.current = Math.max(1, track.clientWidth - thumbSize - padding);
    dragStartXRef.current = e.clientX;
    setIsDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging) return;
    const delta = e.clientX - dragStartXRef.current;
    const ratio = Math.max(0, Math.min(1, delta / maxTravelRef.current));
    setDragProgress(ratio);
  };

  const handlePointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging) return;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {}
    setIsDragging(false);

    if (dragProgress >= 0.72) {
      triggerCheckout();
    } else {
      setDragProgress(0);
    }
  };

  const handleSendMobileComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sessionId || !chatEnabled || !quickComment.trim() || sendingComment) return;

    const savedName =
      (isAuthenticated && user?.name) ||
      (typeof window !== 'undefined' && localStorage.getItem('modabox_live_nickname')) ||
      (language === 'bg' ? 'Гост' : 'Guest');

    setSendingComment(true);
    try {
      const res = await fetch('/api/live/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId,
          viewerKey,
          userId: isAuthenticated && user?.id ? user.id : null,
          displayName: savedName,
          message: quickComment.trim(),
        }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setQuickComment('');
        setCommentNotice(null);
        if (data.message) onOptimisticMessage?.(data.message);
      } else if (data?.error) {
        setCommentNotice(data.error);
        setTimeout(() => setCommentNotice(null), 3500);
      }
    } finally {
      setSendingComment(false);
    }
  };

  const recentOverlayMessages = useMemo(
    () => messages.filter((m) => !m.is_moderated).slice(-4),
    [messages]
  );

  return (
    <>
      {/* Subtle background tint over the LIVE video when product preview is expanded */}
      {expanded && product && (
        <div
          onClick={() => setExpanded(false)}
          className="pointer-events-auto absolute inset-0 z-[25] bg-black/40 transition-opacity duration-200"
        />
      )}

      {/* Right-Edge eBay-style Vertical Action Rail */}
      <div
        className={`pointer-events-auto absolute right-2.5 top-24 lg:top-14 z-20 flex flex-col items-center gap-2 rounded-2xl bg-black/45 px-1.5 py-2.5 text-white backdrop-blur-md transition-opacity ${
          expanded ? 'opacity-30 pointer-events-none' : 'opacity-100'
        }`}
      >
        <div className="flex flex-col items-center gap-0.5 text-[10px] font-semibold">
          <span className="flex items-center gap-1">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
            {viewerCount}
          </span>
          <Users className="h-3.5 w-3.5 opacity-80" />
        </div>

        <button
          type="button"
          onClick={() => setItemsSheetOpen((v) => !v)}
          className="flex flex-col items-center gap-0.5 rounded-xl px-1.5 py-1 text-[10px] font-medium transition hover:bg-white/15"
        >
          <LayoutList className="h-4 w-4" />
          <span>{language === 'bg' ? 'Артикули' : 'Items'}</span>
          {allShownItems.length > 0 && (
            <span className="rounded-full bg-white/20 px-1.5 text-[9px] font-bold">
              {allShownItems.length}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={onOpenCheckout}
          className="relative flex flex-col items-center gap-0.5 rounded-xl px-1.5 py-1 text-[10px] font-medium transition hover:bg-white/15"
        >
          <ShoppingBag className="h-4 w-4" />
          <span>{language === 'bg' ? 'Поръчка' : 'Cart'}</span>
          {totalItems > 0 && (
            <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-red-600 px-1 text-[9px] font-bold text-white">
              {totalItems}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => onSendReaction('heart')}
          aria-label="Send heart reaction"
          className="flex h-8 w-8 items-center justify-center rounded-full bg-white/15 text-rose-400 transition hover:scale-110 hover:bg-white/25 active:scale-95"
        >
          <Heart className="h-4 w-4 fill-current" />
        </button>
      </div>

      {/* Bottom Floating Stack: Mobile Translucent Chat + eBay-Style Product Overlay Card */}
      <div
        className={`pointer-events-none absolute inset-x-0 bottom-0 z-30 flex flex-col gap-2 bg-gradient-to-t from-black/90 via-black/50 to-transparent p-2.5 pt-10 pb-[max(0.85rem,env(safe-area-inset-bottom))] sm:p-3.5 ${
          expanded ? 'h-[75%] min-h-[480px] justify-end pt-0 bg-none' : ''
        }`}
      >
        {/* Mobile Translucent Chat Preview & Comment Input (hidden while product is expanded) */}
        {!expanded && (
        <div className="lg:hidden space-y-2 pr-14">
          {recentOverlayMessages.length > 0 && (
            <div className="space-y-1">
              {recentOverlayMessages.map((msg, idx) => (
                <div
                  key={msg.id}
                  className="text-xs leading-snug text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]"
                  style={{ opacity: idx === 0 && recentOverlayMessages.length > 2 ? 0.65 : 1 }}
                >
                  <span className="font-semibold text-white/80">{msg.display_name}</span>{' '}
                  <span className="font-medium text-white">{msg.message}</span>
                </div>
              ))}
            </div>
          )}

          {commentNotice && (
            <div className="pointer-events-auto rounded-xl bg-red-600/90 px-3 py-1.5 text-[11px] font-medium text-white shadow-md backdrop-blur-md">
              {commentNotice}
            </div>
          )}

          {sessionId && chatEnabled && (
            <form
              onSubmit={handleSendMobileComment}
              className="pointer-events-auto flex items-center gap-1.5 rounded-full border border-white/25 bg-black/45 px-3 py-1.5 backdrop-blur-md"
            >
              <input
                type="text"
                maxLength={300}
                value={quickComment}
                onChange={(e) => setQuickComment(e.target.value)}
                placeholder={
                  language === 'bg' ? 'Добави коментар...' : 'Add a comment...'
                }
                className="min-w-0 flex-1 bg-transparent text-xs text-white placeholder-white/65 focus:outline-none"
              />
              {quickComment.trim() ? (
                <button
                  type="submit"
                  disabled={sendingComment}
                  aria-label="Send comment"
                  className="flex h-6 w-6 items-center justify-center rounded-full bg-white text-neutral-900"
                >
                  <Send className="h-3 w-3" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onSendReaction('heart')}
                  aria-label="React heart"
                  className="text-white/90 hover:text-rose-400"
                >
                  <Heart className="h-4 w-4 fill-current" />
                </button>
              )}
            </form>
          )}
        </div>
        )}

        {/* eBay-Style Floating Product Card + Swipe-to-Buy Bar (Compact OR Half-Screen Expanded) */}
        {product && (
          <div
            className={`pointer-events-auto mx-auto w-full max-w-xl ${
              expanded ? 'h-full flex flex-col' : ''
            }`}
          >
            {collapsed && !expanded ? (
              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={() => setCollapsed(false)}
                  className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-black/75 px-4 py-2 text-xs font-semibold text-white shadow-lg backdrop-blur-md transition hover:bg-black/90"
                >
                  <ShoppingBag className="h-3.5 w-3.5" />
                  <span className="max-w-[180px] truncate">{product.name}</span>
                  <span className="font-bold text-emerald-400">€{activePrice.toFixed(2)}</span>
                  <ChevronUp className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : (
              <div
                onTouchStart={handleCardTouchStart}
                onTouchEnd={handleCardTouchEnd}
                className={`rounded-2xl border border-white/15 bg-neutral-950/88 text-white shadow-2xl backdrop-blur-md transition-all duration-200 ${
                  expanded
                    ? 'flex h-full flex-col justify-between rounded-3xl p-3.5 sm:p-4'
                    : 'p-2.5 sm:p-3'
                }`}
              >
                {expanded ? (
                  /* EXPANDED VIEW: Full-bleed Portrait Image + Larger Name + Sizes + Swipe-to-Buy */
                  <div className="flex min-h-0 flex-1 flex-col">
                    {/* Top Drag Handle */}
                    <div className="mb-1.5 flex items-center justify-center">
                      <button
                        type="button"
                        onClick={() => setExpanded(false)}
                        aria-label="Collapse product preview"
                        className="py-1"
                      >
                        <span className="block h-1 w-10 rounded-full bg-white/35" />
                      </button>
                    </div>

                    {/* Large Edge-to-Edge Product Image (with simple photo switcher if multiple images) */}
                    <div className="relative min-h-0 flex-1 overflow-hidden rounded-2xl border border-white/15 bg-neutral-900">
                      <Image
                        src={activeImage}
                        alt={product.name}
                        fill
                        sizes="(max-width: 640px) 94vw, 520px"
                        className="object-cover object-top"
                      />
                      <button
                        type="button"
                        onClick={() => setExpanded(false)}
                        aria-label="Close expanded preview"
                        className="absolute right-2.5 top-2.5 z-20 flex h-8 w-8 items-center justify-center rounded-full bg-black/60 text-white backdrop-blur-md hover:bg-black/80"
                      >
                        <X className="h-4 w-4" />
                      </button>
                      {product.isSuperPromo && (
                        <span className="absolute left-2.5 top-2.5 rounded-md bg-red-600 px-2 py-0.5 text-[10px] font-bold uppercase text-white">
                          SUPER PROMO
                        </span>
                      )}
                      {galleryImages.length > 1 && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              setActiveImageIndex((i) =>
                                i === 0 ? galleryImages.length - 1 : i - 1
                              )
                            }
                            aria-label="Previous photo"
                            className="absolute left-2 top-1/2 -translate-y-1/2 flex h-8 w-8 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-sm hover:bg-black/75"
                          >
                            <ChevronLeft className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setActiveImageIndex((i) => (i + 1) % galleryImages.length)
                            }
                            aria-label="Next photo"
                            className="absolute right-2 top-1/2 -translate-y-1/2 flex h-8 w-8 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-sm hover:bg-black/75"
                          >
                            <ChevronRight className="h-4 w-4" />
                          </button>
                          <div className="absolute bottom-2 left-1/2 flex -translate-x-1/2 gap-1.5 rounded-full bg-black/50 px-2 py-1">
                            {galleryImages.map((_, idx) => (
                              <span
                                key={idx}
                                className={`h-1.5 rounded-full transition-all ${
                                  idx === activeImageIndex
                                    ? 'w-4 bg-white'
                                    : 'w-1.5 bg-white/40'
                                }`}
                              />
                            ))}
                          </div>
                        </>
                      )}
                    </div>

                    {/* Bigger Product Name + Price */}
                    <div className="mt-2.5">
                      <h3 className="font-serif text-lg sm:text-xl leading-snug text-white line-clamp-2">
                        {product.name}
                      </h3>
                      <div className="mt-1 flex items-baseline gap-2">
                        <span className="text-lg font-bold text-white">
                          €{activePrice.toFixed(2)}
                        </span>
                        {activeOriginalPrice > activePrice && (
                          <span className="text-xs text-white/50 line-through">
                            €{activeOriginalPrice.toFixed(2)}
                          </span>
                        )}
                        <span className="ml-auto text-xs text-white/70">
                          {selectedVariant && selectedVariant.trackquantity
                            ? selectedVariant.quantity <= 0
                              ? language === 'bg'
                                ? 'Изчерпан'
                                : 'Sold out'
                              : language === 'bg'
                                ? `Налични: ${selectedVariant.quantity} · Еконт`
                                : `${selectedVariant.quantity} left · Econt`
                            : language === 'bg'
                              ? 'Доставка с Еконт'
                              : 'Econt delivery'}
                        </span>
                      </div>
                    </div>
                  </div>
                ) : (
                  /* COMPACT OVERLAY ROW: Tap image/title or swipe up to expand */
                  <div className="flex items-center gap-2.5 sm:gap-3">
                    <button
                      type="button"
                      onClick={openExpandedPreview}
                      aria-label={language === 'bg' ? 'Увеличи продукта' : 'Expand product'}
                      className="relative h-12 w-12 sm:h-14 sm:w-14 shrink-0 overflow-hidden rounded-xl border border-white/15 bg-neutral-800 transition hover:opacity-90"
                    >
                      <Image
                        src={activeImage}
                        alt={product.name}
                        fill
                        sizes="56px"
                        className="object-cover"
                      />
                    </button>

                    <button
                      type="button"
                      onClick={openExpandedPreview}
                      className="min-w-0 flex-1 text-left"
                    >
                      <div className="flex items-center gap-1.5">
                        <p className="truncate text-xs sm:text-sm font-semibold text-white">
                          {product.name}
                        </p>
                        {product.isSuperPromo && (
                          <span className="shrink-0 rounded bg-red-600 px-1.5 py-0.5 text-[9px] font-bold uppercase text-white">
                            PROMO
                          </span>
                        )}
                      </div>

                      <div className="mt-0.5 flex items-baseline gap-2">
                        <span className="text-sm sm:text-base font-bold text-white">
                          €{activePrice.toFixed(2)}
                        </span>
                        {activeOriginalPrice > activePrice && (
                          <span className="text-[11px] text-white/50 line-through">
                            €{activeOriginalPrice.toFixed(2)}
                          </span>
                        )}
                        <span className="truncate text-[11px] text-white/65">
                          {selectedVariant && selectedVariant.trackquantity
                            ? selectedVariant.quantity <= 0
                              ? language === 'bg'
                                ? 'Изчерпан'
                                : 'Sold out'
                              : language === 'bg'
                                ? `Налични: ${selectedVariant.quantity} · Еконт`
                                : `${selectedVariant.quantity} left · Econt`
                            : language === 'bg'
                              ? 'Доставка с Еконт'
                              : 'Econt delivery'}
                        </span>
                      </div>
                    </button>

                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={openExpandedPreview}
                        aria-label="Expand product"
                        className="flex h-8 w-8 items-center justify-center rounded-full text-white/80 transition hover:bg-white/15 hover:text-white"
                      >
                        <ChevronUp className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setCollapsed(true)}
                        aria-label="Minimize product overlay"
                        className="flex h-8 w-8 items-center justify-center rounded-full text-white/60 transition hover:bg-white/15 hover:text-white"
                      >
                        <ChevronDown className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                )}

                {/* Compact Inline Size Selector */}
                {product.availableSizes.length > 0 && (
                  <div className="mt-2 flex items-center gap-1.5 overflow-x-auto pb-0.5">
                    <span
                      className={`shrink-0 text-[11px] font-medium ${
                        sizePrompt ? 'text-amber-300' : 'text-white/65'
                      }`}
                    >
                      {sizePrompt ? (
                        <span className="inline-flex items-center gap-1">
                          <AlertCircle className="h-3 w-3" />
                          {language === 'bg' ? 'Изберете размер:' : 'Pick size:'}
                        </span>
                      ) : language === 'bg' ? (
                        'Размер:'
                      ) : (
                        'Size:'
                      )}
                    </span>
                    {product.availableSizes.map((s) => {
                      const isSelected = selectedVariantId === s.variantId;
                      return (
                        <button
                          key={s.variantId}
                          type="button"
                          disabled={!s.inStock}
                          onClick={() => {
                            setSelectedVariantId(s.variantId);
                            setSizePrompt(false);
                          }}
                          className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition ${
                            !s.inStock
                              ? 'cursor-not-allowed border-white/10 text-white/30 line-through'
                              : isSelected
                                ? 'border-white bg-white text-neutral-950'
                                : sizePrompt
                                  ? 'border-amber-400/80 bg-amber-400/15 text-white hover:bg-white/20'
                                  : 'border-white/25 bg-white/10 text-white hover:bg-white/20'
                          }`}
                        >
                          {s.size}
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* eBay / Whatnot-Style Swipe-to-Buy Bar */}
                <div className="mt-2.5">
                  {isSoldOut ? (
                    <div className="flex h-11 w-full items-center justify-center rounded-full bg-white/20 text-xs sm:text-sm font-semibold text-white/75">
                      {language === 'bg' ? 'Изчерпан' : 'Sold out'}
                    </div>
                  ) : (
                    <div
                      ref={trackRef}
                      role="button"
                      tabIndex={0}
                      aria-label={
                        language === 'bg'
                          ? `Плъзни за поръчка €${activePrice.toFixed(2)}`
                          : `Swipe to buy €${activePrice.toFixed(2)}`
                      }
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          triggerCheckout();
                        }
                      }}
                      onPointerDown={handlePointerDown}
                      onPointerMove={handlePointerMove}
                      onPointerUp={handlePointerEnd}
                      onPointerCancel={handlePointerEnd}
                      className="relative flex h-12 w-full cursor-grab touch-none items-center overflow-hidden rounded-full bg-white/15 ring-1 ring-white/25 active:cursor-grabbing"
                    >
                      {/* Progressive Fill */}
                      <div
                        className={`absolute inset-y-0 left-0 rounded-full ${
                          swipedSuccess ? 'bg-emerald-500' : 'bg-emerald-600/85'
                        } ${isDragging ? '' : 'transition-all duration-300 ease-out'}`}
                        style={{
                          width: `${Math.max(48, dragProgress * 100)}%`,
                          opacity: dragProgress > 0.02 || swipedSuccess ? 1 : 0.25,
                        }}
                      />

                      {/* Centered Label */}
                      <span
                        className="pointer-events-none relative z-10 w-full text-center text-xs sm:text-sm font-bold tracking-wide text-white"
                        style={{
                          opacity: swipedSuccess ? 1 : Math.max(0.25, 1 - dragProgress * 1.15),
                        }}
                      >
                        {swipedSuccess
                          ? language === 'bg'
                            ? 'Отваряне на поръчка...'
                            : 'Opening checkout...'
                          : language === 'bg'
                            ? `Плъзни за поръчка · €${activePrice.toFixed(2)}`
                            : `Swipe to Buy · €${activePrice.toFixed(2)}`}
                      </span>

                      {/* Draggable Handle */}
                      <div
                        className={`pointer-events-none absolute left-1 z-20 flex h-10 w-10 items-center justify-center rounded-full shadow-lg ${
                          swipedSuccess
                            ? 'bg-white text-emerald-600'
                            : 'bg-white text-neutral-950'
                        } ${isDragging ? '' : 'transition-transform duration-300 ease-out'}`}
                        style={{
                          transform: `translateX(${
                            dragProgress *
                            Math.max(
                              0,
                              (trackRef.current?.clientWidth || 260) - 48
                            )
                          }px)`,
                        }}
                      >
                        {swipedSuccess ? (
                          <Check className="h-5 w-5" />
                        ) : (
                          <ChevronsRight className="h-5 w-5" />
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Overlay Sheet: All Items Shown in This LIVE */}
      {itemsSheetOpen && (
        <div className="pointer-events-auto absolute inset-0 z-30 flex items-end bg-black/55 backdrop-blur-[2px]">
          <div className="w-full max-h-[75%] overflow-y-auto rounded-t-3xl border-t border-white/15 bg-neutral-950/95 p-4 text-white">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-semibold">
                {language === 'bg'
                  ? `Артикули в този LIVE (${allShownItems.length})`
                  : `Items in this LIVE (${allShownItems.length})`}
              </h3>
              <button
                type="button"
                onClick={() => setItemsSheetOpen(false)}
                className="rounded-full p-1.5 text-white/70 hover:bg-white/15 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {allShownItems.length === 0 ? (
              <p className="py-6 text-center text-xs text-white/60">
                {language === 'bg'
                  ? 'Водещият все още не е добавил артикули.'
                  : 'No products featured yet in this broadcast.'}
              </p>
            ) : (
              <div className="space-y-2">
                {allShownItems.map((item) => {
                  const isCurrent = product?.productId === item.productId;
                  return (
                    <div
                      key={item.productId}
                      className={`flex items-center gap-3 rounded-xl border p-2.5 ${
                        isCurrent
                          ? 'border-white/50 bg-white/15'
                          : 'border-white/10 bg-white/5'
                      }`}
                    >
                      <div className="relative h-12 w-10 shrink-0 overflow-hidden rounded-lg bg-neutral-800">
                        <Image
                          src={item.imageUrl}
                          alt={item.name}
                          fill
                          sizes="40px"
                          className="object-cover"
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-semibold text-white">
                          {item.name}
                        </p>
                        <p className="text-xs font-bold text-emerald-400">
                          €{item.price.toFixed(2)}
                        </p>
                      </div>
                      <Link
                        href={item.productUrl}
                        target="_blank"
                        onClick={() => onTrackEvent('product_click', item.productId)}
                        className="rounded-lg border border-white/15 p-1.5 text-white/70 hover:bg-white/15 hover:text-white"
                        aria-label="Product details"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                      </Link>
                      <button
                        type="button"
                        onClick={() => {
                          onSelectProduct(item);
                          setCollapsed(false);
                          setItemsSheetOpen(false);
                        }}
                        className="rounded-full bg-white px-3 py-1.5 text-[11px] font-bold text-neutral-950 transition hover:opacity-90"
                      >
                        {language === 'bg' ? 'Избери' : 'Select'}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
