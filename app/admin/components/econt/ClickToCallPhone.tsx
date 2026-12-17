'use client';

import { Phone } from 'lucide-react';
import { phoneTelHref } from '@/lib/phone-tel';

type Props = {
  phone?: string | null;
  className?: string;
  /** Larger tap target on phones (shipments list). */
  prominent?: boolean;
};

export default function ClickToCallPhone({ phone, className = '', prominent }: Props) {
  const display = String(phone ?? '').trim() || '—';
  const href = phoneTelHref(phone);

  if (!href) {
    return <span className={className}>{display}</span>;
  }

  return (
    <a
      href={href}
      className={
        prominent
          ? `inline-flex min-h-[2.25rem] min-w-[2.25rem] items-center gap-1.5 rounded-lg border border-sky-300 bg-sky-50 px-2.5 py-1.5 text-sm font-semibold text-sky-950 shadow-sm hover:bg-sky-100 active:bg-sky-200 ${className}`
          : `inline-flex items-center gap-1 font-medium text-sky-800 underline decoration-sky-300 underline-offset-2 hover:text-sky-950 ${className}`
      }
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <Phone className="h-4 w-4 shrink-0" aria-hidden />
      <span>{display}</span>
    </a>
  );
}