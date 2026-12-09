'use client';

import React, { useEffect, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import {
  X,
  ShoppingBag,
  Plus,
  Minus,
  Trash2,
  CheckCircle2,
  Truck,
  MapPin,
  Loader2,
  Tag,
  AlertCircle,
} from 'lucide-react';
import { useCart } from '@/context/CartContext';
import { useAuth } from '@/context/AuthContext';
import { useTheme } from '@/context/ThemeContext';
import EcontLookupFields from '@/components/checkout/EcontLookupFields';
import { checkoutCityOfficeClientErrors } from '@/lib/econt/city-search';
import { getCartItemSize } from '@/lib/cart-display';

interface LiveQuickCheckoutDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  sessionId: string | null;
  viewerId: string;
  utmParams: {
    source: string | null;
    medium: string | null;
    campaign: string | null;
  };
  language?: 'bg' | 'en';
  onCheckoutStarted?: () => void;
}

export default function LiveQuickCheckoutDrawer({
  isOpen,
  onClose,
  sessionId,
  viewerId,
  utmParams,
  language = 'bg',
  onCheckoutStarted,
}: LiveQuickCheckoutDrawerProps) {
  const { theme } = useTheme();
  const { items, totalPrice, updateQuantity, removeItem, clearCart } = useCart();
  const { user, isAuthenticated } = useAuth();

  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [telephone, setTelephone] = useState('');
  const [email, setEmail] = useState('');
  const [deliveryType, setDeliveryType] = useState<'office' | 'address'>('office');
  const [cityId, setCityId] = useState<number | null>(null);
  const [cityName, setCityName] = useState('');
  const [officeCode, setOfficeCode] = useState('');
  const [officeName, setOfficeName] = useState('');
  const [street, setStreet] = useState('');
  const [streetNumber, setStreetNumber] = useState('');
  const [notes, setNotes] = useState('');

  const [discountCode, setDiscountCode] = useState('');
  const [appliedDiscount, setAppliedDiscount] = useState<{
    code: string;
    type: 'percentage' | 'fixed';
    value: number;
    amount: number;
  } | null>(null);
  const [discountError, setDiscountError] = useState<string | null>(null);
  const [validatingDiscount, setValidatingDiscount] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [completedOrderId, setCompletedOrderId] = useState<string | null>(null);

  // Lock background page scroll (including iOS Safari) while checkout drawer is open
  useEffect(() => {
    if (!isOpen) return;
    const savedScrollY = window.scrollY;
    const prevBodyStyle = {
      position: document.body.style.position,
      top: document.body.style.top,
      left: document.body.style.left,
      right: document.body.style.right,
      width: document.body.style.width,
      overflow: document.body.style.overflow,
    };
    const prevHtmlOverflow = document.documentElement.style.overflow;

    document.documentElement.style.overflow = 'hidden';
    document.body.style.position = 'fixed';
    document.body.style.top = `-${savedScrollY}px`;
    document.body.style.left = '0';
    document.body.style.right = '0';
    document.body.style.width = '100%';
    document.body.style.overflow = 'hidden';

    return () => {
      document.documentElement.style.overflow = prevHtmlOverflow;
      document.body.style.position = prevBodyStyle.position;
      document.body.style.top = prevBodyStyle.top;
      document.body.style.left = prevBodyStyle.left;
      document.body.style.right = prevBodyStyle.right;
      document.body.style.width = prevBodyStyle.width;
      document.body.style.overflow = prevBodyStyle.overflow;
      window.scrollTo(0, savedScrollY);
    };
  }, [isOpen]);

  // Auto-fill from logged-in Modabox account
  useEffect(() => {
    if (!isOpen) return;
    onCheckoutStarted?.();

    if (isAuthenticated && user) {
      const parts = (user.name || '').trim().split(/\s+/);
      if (!firstName && parts[0]) setFirstName(parts[0]);
      if (!lastName && parts.length > 1) setLastName(parts.slice(1).join(' '));
      if (!email && user.email) setEmail(user.email);
      if (!telephone && user.phone) setTelephone(user.phone);
      if (!cityName && user.preferredCity) setCityName(user.preferredCity);
      if (!street && user.preferredStreet) setStreet(user.preferredStreet);
      if (!streetNumber && user.preferredStreetNumber) setStreetNumber(user.preferredStreetNumber);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, isAuthenticated, user]);

  if (!isOpen) return null;

  const subtotal = totalPrice;
  const discountAmount = appliedDiscount
    ? appliedDiscount.type === 'percentage'
      ? Number(((subtotal * appliedDiscount.value) / 100).toFixed(2))
      : Math.min(subtotal, appliedDiscount.value)
    : 0;
  const deliveryCost = 0; // Econt COD / courier fee calculated on shipment label, matching /checkout
  const finalTotal = Math.max(0, Number((subtotal - discountAmount + deliveryCost).toFixed(2)));

  const handleApplyDiscount = async () => {
    const code = discountCode.trim();
    if (!code) return;
    setValidatingDiscount(true);
    setDiscountError(null);
    try {
      const res = await fetch('/api/discounts/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, subtotal }),
      });
      const data = await res.json();
      if (!res.ok || !data.valid) {
        setAppliedDiscount(null);
        setDiscountError(
          data.error || (language === 'bg' ? 'Невалиден промо код' : 'Invalid promo code')
        );
      } else {
        setAppliedDiscount({
          code: data.discount.code,
          type: data.discount.type,
          value: Number(data.discount.value),
          amount: Number(data.discountAmount || 0),
        });
      }
    } catch {
      setDiscountError(language === 'bg' ? 'Грешка при проверка на кода' : 'Could not validate code');
    } finally {
      setValidatingDiscount(false);
    }
  };

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const nextErrors: Record<string, string> = {};
    if (!firstName.trim()) {
      nextErrors.firstName = language === 'bg' ? 'Въведете име' : 'First name required';
    }
    if (!lastName.trim()) {
      nextErrors.lastName = language === 'bg' ? 'Въведете фамилия' : 'Last name required';
    }
    if (!telephone.trim() || telephone.replace(/\D/g, '').length < 8) {
      nextErrors.telephone = language === 'bg' ? 'Въведете валиден телефон' : 'Valid phone required';
    }

    const econtErrs = checkoutCityOfficeClientErrors({
      deliveryType,
      econtCityId: cityId,
      econtOfficeCode: officeCode,
    });
    if (econtErrs.city) nextErrors.city = econtErrs.city;
    if (econtErrs.office) nextErrors.office = econtErrs.office;

    if (deliveryType === 'address' && !street.trim()) {
      nextErrors.street = language === 'bg' ? 'Въведете улица' : 'Street required';
    }

    setFieldErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setSubmitting(true);
    try {
      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customer: {
            firstName: firstName.trim(),
            lastName: lastName.trim(),
            email: email.trim() || undefined,
            telephone: telephone.trim(),
            country: 'Bulgaria',
            city: cityName.trim(),
            econtCityId: cityId ?? undefined,
          },
          delivery: {
            type: deliveryType,
            notes: notes.trim(),
            econtCityId: cityId ?? undefined,
            econtOfficeCode: deliveryType === 'office' ? officeCode : undefined,
            econtOfficeName: deliveryType === 'office' ? officeName : undefined,
            street: deliveryType === 'address' ? street.trim() : undefined,
            streetNumber: deliveryType === 'address' ? streetNumber.trim() : undefined,
          },
          items: items.map((item) => ({
            id: item.id,
            quantity: item.quantity,
            size: item.size,
            price: item.price,
            propertyValues: item.propertyValues,
          })),
          totals: {
            subtotal,
            discount: discountAmount,
            delivery: deliveryCost,
            total: finalTotal,
          },
          discount: appliedDiscount
            ? {
                ...appliedDiscount,
                amount: discountAmount,
              }
            : null,
          liveAttribution: sessionId
            ? {
                sessionId,
                viewerId,
                utmSource: utmParams.source,
                utmMedium: utmParams.medium,
                utmCampaign: utmParams.campaign,
              }
            : null,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        if (data.error === 'Insufficient stock') {
          setError(
            language === 'bg'
              ? 'Някои от продуктите вече са с недостатъчна наличност. Моля, коригирайте количката.'
              : 'Some items have insufficient stock right now. Please adjust your cart.'
          );
        } else {
          setError(
            data.error ||
              (language === 'bg'
                ? 'Не успяхме да завършим поръчката. Опитайте отново.'
                : 'Could not complete your order. Please try again.')
          );
        }
        return;
      }

      setCompletedOrderId(data.orderId);
      clearCart();
    } catch {
      setError(
        language === 'bg'
          ? 'Възникна мрежова грешка. Опитайте отново.'
          : 'Network error. Please try again.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-end overscroll-none lg:items-stretch">
      {/* Light, non-blurring backdrop — touch-none blocks iOS background scroll bleed */}
      <div
        className="absolute inset-0 bg-black/25 touch-none"
        onClick={onClose}
      />

      {/* Mobile: 88dvh bottom sheet (over 85% of screen while keeping top of stream visible); Desktop: right panel */}
      <div
        className="relative z-10 flex h-[88dvh] w-full flex-col rounded-t-3xl shadow-2xl overscroll-contain lg:h-full lg:max-w-md lg:rounded-none"
        style={{ backgroundColor: theme.colors.surface }}
      >
        {/* Mobile Sheet Drag Handle */}
        <div className="flex justify-center pt-2.5 pb-1 lg:hidden">
          <div className="h-1 w-10 rounded-full bg-neutral-300" />
        </div>
        {/* Header */}
        <div
          className="flex items-center justify-between border-b px-5 py-4"
          style={{ borderColor: theme.colors.border }}
        >
          <div className="flex items-center gap-2.5">
            <ShoppingBag className="h-5 w-5" style={{ color: theme.colors.primary }} />
            <div>
              <h2 className="text-base font-semibold" style={{ color: theme.colors.text }}>
                {language === 'bg' ? 'Бърза LIVE поръчка' : 'Live Quick Checkout'}
              </h2>
              <p className="text-[11px]" style={{ color: theme.colors.textSecondary }}>
                {language === 'bg'
                  ? 'Излъчването продължава на заден план · Доставка с Еконт'
                  : 'Stream keeps playing · Econt delivery'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close checkout"
            className="rounded-full p-2 transition hover:opacity-70"
            style={{ color: theme.colors.text }}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto overscroll-contain p-5">
          {completedOrderId ? (
            <div className="flex flex-col items-center justify-center py-10 text-center">
              <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
                <CheckCircle2 className="h-9 w-9" />
              </div>
              <h3 className="font-serif text-2xl" style={{ color: theme.colors.text }}>
                {language === 'bg' ? 'Поръчката е приета!' : 'Order Confirmed!'}
              </h3>
              <p className="mt-2 text-sm" style={{ color: theme.colors.textSecondary }}>
                {language === 'bg' ? 'Номер на поръчка:' : 'Order number:'}{' '}
                <span className="font-mono font-bold" style={{ color: theme.colors.text }}>
                  {completedOrderId}
                </span>
              </p>
              <p className="mt-2 max-w-xs text-xs" style={{ color: theme.colors.textSecondary }}>
                {language === 'bg'
                  ? 'Благодарим ви! Можете да продължите да гледате LIVE излъчването.'
                  : 'Thank you! You can jump right back into the LIVE stream.'}
              </p>
              <button
                type="button"
                onClick={() => {
                  setCompletedOrderId(null);
                  onClose();
                }}
                className="mt-6 w-full rounded-xl px-5 py-3 text-sm font-semibold text-white"
                style={{ backgroundColor: theme.colors.primary }}
              >
                {language === 'bg' ? 'Обратно към LIVE' : 'Back to LIVE Stream'}
              </button>
            </div>
          ) : items.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <ShoppingBag className="mb-3 h-12 w-12 opacity-30" style={{ color: theme.colors.text }} />
              <p className="text-sm font-medium" style={{ color: theme.colors.textSecondary }}>
                {language === 'bg' ? 'Количката е празна' : 'Your cart is empty'}
              </p>
              <button
                type="button"
                onClick={onClose}
                className="mt-4 rounded-xl px-5 py-2.5 text-sm font-semibold text-white"
                style={{ backgroundColor: theme.colors.primary }}
              >
                {language === 'bg' ? 'Изберете продукт от LIVE' : 'Pick a Live Product'}
              </button>
            </div>
          ) : (
            <form id="live-quick-checkout-form" onSubmit={handleSubmitOrder} className="space-y-5">
              {/* Cart Items Summary */}
              <div className="space-y-2.5">
                {items.map((item, idx) => {
                  const sizeLabel = getCartItemSize(item);
                  return (
                    <div
                      key={`${item.id}-${sizeLabel}-${idx}`}
                      className="flex items-center gap-3 rounded-xl border p-2.5"
                      style={{
                        backgroundColor: theme.colors.secondary,
                        borderColor: theme.colors.border,
                      }}
                    >
                      <div className="relative h-14 w-12 shrink-0 overflow-hidden rounded-lg bg-neutral-100">
                        <Image
                          src={item.imageUrl}
                          alt={item.name}
                          fill
                          sizes="48px"
                          className="object-cover"
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-semibold" style={{ color: theme.colors.text }}>
                          {item.name}
                        </p>
                        <div className="mt-0.5 flex items-center gap-2 text-[11px]" style={{ color: theme.colors.textSecondary }}>
                          {sizeLabel && <span>{language === 'bg' ? 'Размер' : 'Size'}: {sizeLabel}</span>}
                          <span className="font-semibold" style={{ color: theme.colors.text }}>
                            €{Number(item.price).toFixed(2)}
                          </span>
                        </div>
                        <div className="mt-1.5 flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => updateQuantity(item.id, item.quantity - 1, item.size)}
                            className="flex h-6 w-6 items-center justify-center rounded-md border"
                            style={{ borderColor: theme.colors.border, color: theme.colors.text }}
                          >
                            <Minus className="h-3 w-3" />
                          </button>
                          <span className="text-xs font-semibold" style={{ color: theme.colors.text }}>
                            {item.quantity}
                          </span>
                          <button
                            type="button"
                            onClick={() => updateQuantity(item.id, item.quantity + 1, item.size)}
                            className="flex h-6 w-6 items-center justify-center rounded-md border"
                            style={{ borderColor: theme.colors.border, color: theme.colors.text }}
                          >
                            <Plus className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => removeItem(item.id, item.size)}
                            className="ml-auto p-1 text-red-500 hover:opacity-80"
                            aria-label="Remove item"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Promo Code */}
              <div>
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Tag className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 opacity-50" />
                    <input
                      type="text"
                      value={discountCode}
                      onChange={(e) => setDiscountCode(e.target.value)}
                      placeholder={language === 'bg' ? 'Промо код (по желание)' : 'Promo code (optional)'}
                      className="w-full rounded-xl border py-2 pl-9 pr-3 text-xs focus:outline-none"
                      style={{
                        backgroundColor: theme.colors.background,
                        borderColor: theme.colors.border,
                        color: theme.colors.text,
                      }}
                    />
                  </div>
                  <button
                    type="button"
                    disabled={validatingDiscount || !discountCode.trim()}
                    onClick={handleApplyDiscount}
                    className="rounded-xl border px-3 py-2 text-xs font-semibold transition disabled:opacity-50"
                    style={{
                      borderColor: theme.colors.border,
                      backgroundColor: theme.colors.secondary,
                      color: theme.colors.text,
                    }}
                  >
                    {validatingDiscount ? '...' : language === 'bg' ? 'Приложи' : 'Apply'}
                  </button>
                </div>
                {discountError && <p className="mt-1 text-xs text-red-600">{discountError}</p>}
                {appliedDiscount && (
                  <p className="mt-1 text-xs text-emerald-700">
                    {appliedDiscount.code}: -€{discountAmount.toFixed(2)}
                  </p>
                )}
              </div>

              {/* Customer Contact */}
              <div className="space-y-3">
                <h3 className="text-xs font-semibold uppercase tracking-wider" style={{ color: theme.colors.textSecondary }}>
                  {language === 'bg' ? 'Данни за получател' : 'Customer Details'}
                </h3>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <input
                      type="text"
                      value={firstName}
                      onChange={(e) => setFirstName(e.target.value)}
                      placeholder={language === 'bg' ? 'Име *' : 'First name *'}
                      className="w-full rounded-xl border px-3 py-2 text-sm focus:outline-none"
                      style={{
                        backgroundColor: theme.colors.background,
                        borderColor: fieldErrors.firstName ? '#dc2626' : theme.colors.border,
                        color: theme.colors.text,
                      }}
                    />
                  </div>
                  <div>
                    <input
                      type="text"
                      value={lastName}
                      onChange={(e) => setLastName(e.target.value)}
                      placeholder={language === 'bg' ? 'Фамилия *' : 'Last name *'}
                      className="w-full rounded-xl border px-3 py-2 text-sm focus:outline-none"
                      style={{
                        backgroundColor: theme.colors.background,
                        borderColor: fieldErrors.lastName ? '#dc2626' : theme.colors.border,
                        color: theme.colors.text,
                      }}
                    />
                  </div>
                </div>
                <input
                  type="tel"
                  value={telephone}
                  onChange={(e) => setTelephone(e.target.value)}
                  placeholder={language === 'bg' ? 'Телефон (напр. 0888...) *' : 'Phone number *'}
                  className="w-full rounded-xl border px-3 py-2 text-sm focus:outline-none"
                  style={{
                    backgroundColor: theme.colors.background,
                    borderColor: fieldErrors.telephone ? '#dc2626' : theme.colors.border,
                    color: theme.colors.text,
                  }}
                />
                {fieldErrors.telephone && (
                  <p className="text-xs text-red-600">{fieldErrors.telephone}</p>
                )}
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={language === 'bg' ? 'Имейл (по желание)' : 'Email (optional)'}
                  className="w-full rounded-xl border px-3 py-2 text-sm focus:outline-none"
                  style={{
                    backgroundColor: theme.colors.background,
                    borderColor: theme.colors.border,
                    color: theme.colors.text,
                  }}
                />
              </div>

              {/* Delivery Type & Econt Lookup */}
              <div className="space-y-3">
                <h3 className="text-xs font-semibold uppercase tracking-wider" style={{ color: theme.colors.textSecondary }}>
                  {language === 'bg' ? 'Доставка с Еконт' : 'Econt Delivery'}
                </h3>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setDeliveryType('office')}
                    className="flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition"
                    style={{
                      backgroundColor:
                        deliveryType === 'office' ? theme.colors.primary : theme.colors.background,
                      color: deliveryType === 'office' ? '#ffffff' : theme.colors.text,
                      borderColor:
                        deliveryType === 'office' ? theme.colors.primary : theme.colors.border,
                    }}
                  >
                    <MapPin className="h-3.5 w-3.5" />
                    {language === 'bg' ? 'Офис Еконт' : 'Econt Office'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeliveryType('address')}
                    className="flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition"
                    style={{
                      backgroundColor:
                        deliveryType === 'address' ? theme.colors.primary : theme.colors.background,
                      color: deliveryType === 'address' ? '#ffffff' : theme.colors.text,
                      borderColor:
                        deliveryType === 'address' ? theme.colors.primary : theme.colors.border,
                    }}
                  >
                    <Truck className="h-3.5 w-3.5" />
                    {language === 'bg' ? 'До адрес' : 'To Address'}
                  </button>
                </div>

                <EcontLookupFields
                  deliveryType={deliveryType}
                  cityId={cityId}
                  cityName={cityName}
                  officeCode={officeCode}
                  officeName={officeName}
                  cityError={fieldErrors.city}
                  officeError={fieldErrors.office}
                  onCityChange={(city) => {
                    setCityId(city?.id ?? null);
                    setCityName(city?.name ?? '');
                    setOfficeCode('');
                    setOfficeName('');
                  }}
                  onOfficeChange={(office) => {
                    setOfficeCode(office?.code ?? '');
                    setOfficeName(office?.name ?? '');
                  }}
                />

                {deliveryType === 'address' && (
                  <div className="grid grid-cols-3 gap-2">
                    <input
                      type="text"
                      value={street}
                      onChange={(e) => setStreet(e.target.value)}
                      placeholder={language === 'bg' ? 'Улица *' : 'Street *'}
                      className="col-span-2 rounded-xl border px-3 py-2 text-sm focus:outline-none"
                      style={{
                        backgroundColor: theme.colors.background,
                        borderColor: fieldErrors.street ? '#dc2626' : theme.colors.border,
                        color: theme.colors.text,
                      }}
                    />
                    <input
                      type="text"
                      value={streetNumber}
                      onChange={(e) => setStreetNumber(e.target.value)}
                      placeholder={language === 'bg' ? '№' : 'No.'}
                      className="rounded-xl border px-3 py-2 text-sm focus:outline-none"
                      style={{
                        backgroundColor: theme.colors.background,
                        borderColor: theme.colors.border,
                        color: theme.colors.text,
                      }}
                    />
                  </div>
                )}

                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={language === 'bg' ? 'Бележка към поръчката (по желание)' : 'Delivery notes (optional)'}
                  className="w-full rounded-xl border px-3 py-2 text-sm focus:outline-none"
                  style={{
                    backgroundColor: theme.colors.background,
                    borderColor: theme.colors.border,
                    color: theme.colors.text,
                  }}
                />
              </div>

              {error && (
                <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}
            </form>
          )}
        </div>

        {/* Sticky Footer Totals + Submit */}
        {!completedOrderId && items.length > 0 && (
          <div
            className="border-t p-4 pb-[max(1rem,env(safe-area-inset-bottom))] space-y-3"
            style={{
              borderColor: theme.colors.border,
              backgroundColor: theme.colors.surface,
            }}
          >
            <div className="flex items-center justify-between text-sm">
              <span style={{ color: theme.colors.textSecondary }}>
                {language === 'bg' ? 'Общо (наложен платеж)' : 'Total (Cash on Delivery)'}
              </span>
              <span className="text-lg font-bold" style={{ color: theme.colors.text }}>
                €{finalTotal.toFixed(2)}
              </span>
            </div>

            <button
              type="submit"
              form="live-quick-checkout-form"
              disabled={submitting}
              className="flex w-full items-center justify-center gap-2 rounded-xl px-5 py-3 text-sm font-semibold text-white transition hover:opacity-95 disabled:opacity-60"
              style={{ backgroundColor: theme.colors.primary }}
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {language === 'bg' ? 'Обработване...' : 'Placing order...'}
                </>
              ) : language === 'bg' ? (
                'Завърши поръчката'
              ) : (
                'Complete Order'
              )}
            </button>

            <div className="text-center">
              <Link
                href="/checkout"
                onClick={onClose}
                className="text-xs underline underline-offset-2"
                style={{ color: theme.colors.textSecondary }}
              >
                {language === 'bg'
                  ? 'Или отворете пълната страница за поръчка →'
                  : 'Or open full checkout page →'}
              </Link>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
