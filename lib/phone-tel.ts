import { normalizePhone } from '@/lib/econt/validation';

/** `tel:` href for mobile one-tap dial (BG numbers → +359…). */
export function phoneTelHref(raw: string | null | undefined): string | null {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed || trimmed === '—') return null;

  const normalized = normalizePhone(trimmed);
  const digits = normalized.replace(/\D/g, '');
  if (digits.length < 9) return null;

  return `tel:${normalized}`;
}