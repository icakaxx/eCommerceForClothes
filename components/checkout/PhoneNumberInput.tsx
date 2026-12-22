'use client';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { ChevronDown, Search } from 'lucide-react';
import CountryFlag from '@/components/checkout/CountryFlag';
import type { CountryCode } from 'libphonenumber-js';
import {
  DEFAULT_COUNTRY,
  getPhoneCountry,
  PHONE_COUNTRIES,
} from '@/lib/phone/countries';
import {
  caretIndexAfterDigits,
  countDigits,
  detectCountry,
  extractNationalNumber,
  formatNationalAsYouType,
  hasInternationalPrefix,
  toE164,
} from '@/lib/phone/phone-utils';

type Props = {
  /** Canonical stored value (E.164 when valid, otherwise best-effort). */
  value: string;
  /** Emits the canonical value: E.164 when valid, else best-effort string. */
  onChange: (canonical: string) => void;
  onBlur?: () => void;
  hasError?: boolean;
  id?: string;
  name?: string;
  required?: boolean;
};

const wrapperBase =
  'flex items-stretch w-full rounded-xl border bg-white transition focus-within:ring-2 focus-within:ring-[#7d8461]/25 focus-within:border-[#7d8461]';

function canonicalFrom(nationalDigits: string, country: CountryCode): string {
  if (!nationalDigits) return '';
  const e164 = toE164(nationalDigits, country);
  if (e164) return e164;
  const cc = getPhoneCountry(country)?.callingCode ?? '';
  return `+${cc}${nationalDigits.replace(/^0+/, '')}`;
}

export default function PhoneNumberInput({
  value,
  onChange,
  onBlur,
  hasError,
  id = 'checkout-telephone',
  name = 'telephone',
  required,
}: Props) {
  const [country, setCountry] = useState<CountryCode>(DEFAULT_COUNTRY);
  const [national, setNational] = useState('');
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');

  const inputRef = useRef<HTMLInputElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const prevNationalRef = useRef('');
  const pendingCaretRef = useRef<number | null>(null);
  const lastEmittedRef = useRef<string>('');

  const activeCountry = getPhoneCountry(country) ?? PHONE_COUNTRIES[0];

  const emit = useCallback(
    (nationalDigits: string, forCountry: CountryCode) => {
      const canonical = canonicalFrom(nationalDigits, forCountry);
      lastEmittedRef.current = canonical;
      onChange(canonical);
    },
    [onChange]
  );

  // Seed from an external value (e.g. logged-in user's saved phone) without
  // fighting our own emits.
  useEffect(() => {
    if (value === lastEmittedRef.current) return;
    if (!value || !value.trim()) {
      setNational('');
      prevNationalRef.current = '';
      lastEmittedRef.current = value;
      return;
    }
    const extracted = hasInternationalPrefix(value)
      ? extractNationalNumber(value, DEFAULT_COUNTRY)
      : extractNationalNumber(value, DEFAULT_COUNTRY);
    if (extracted) {
      const formatted = formatNationalAsYouType(extracted.national, extracted.country);
      setCountry(extracted.country);
      setNational(formatted);
      prevNationalRef.current = formatted;
    } else {
      const digits = value.replace(/\D/g, '');
      const formatted = formatNationalAsYouType(digits, country);
      setNational(formatted);
      prevNationalRef.current = formatted;
    }
    lastEmittedRef.current = value;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  // Restore the caret after reformatting.
  useLayoutEffect(() => {
    if (pendingCaretRef.current !== null && inputRef.current) {
      const pos = pendingCaretRef.current;
      inputRef.current.setSelectionRange(pos, pos);
      pendingCaretRef.current = null;
    }
  }, [national]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target.value;
    const caret = e.target.selectionStart ?? input.length;

    // Pasted / typed international number: detect country, strip dial code.
    if (hasInternationalPrefix(input)) {
      const nextCountry = detectCountry(input, DEFAULT_COUNTRY, country);
      const extracted = extractNationalNumber(input, DEFAULT_COUNTRY);
      const nationalDigits = extracted ? extracted.national : input.replace(/\D/g, '');
      const useCountry = extracted?.country ?? nextCountry;
      const formatted = formatNationalAsYouType(nationalDigits, useCountry);
      setCountry(useCountry);
      setNational(formatted);
      pendingCaretRef.current = formatted.length;
      prevNationalRef.current = formatted;
      emit(nationalDigits, useCountry);
      return;
    }

    const prev = prevNationalRef.current;
    const deleting = input.length < prev.length;
    const digitsBefore = countDigits(input.slice(0, caret));

    // Deleting a separator should remove the adjacent digit, not stall.
    if (deleting && countDigits(input) === countDigits(prev) && digitsBefore > 0) {
      const allDigits = input.replace(/\D/g, '').split('');
      allDigits.splice(digitsBefore - 1, 1);
      const newDigits = allDigits.join('');
      const formatted = formatNationalAsYouType(newDigits, country);
      setNational(formatted);
      pendingCaretRef.current = caretIndexAfterDigits(formatted, digitsBefore - 1);
      prevNationalRef.current = formatted;
      emit(newDigits, country);
      return;
    }

    const digitsOnly = input.replace(/\D/g, '');
    const formatted = formatNationalAsYouType(digitsOnly, country);
    setNational(formatted);
    pendingCaretRef.current = caretIndexAfterDigits(formatted, digitsBefore);
    prevNationalRef.current = formatted;
    emit(digitsOnly, country);
  };

  const selectCountry = (iso: CountryCode) => {
    setCountry(iso);
    setOpen(false);
    setSearch('');
    const digits = national.replace(/\D/g, '');
    const formatted = formatNationalAsYouType(digits, iso);
    setNational(formatted);
    prevNationalRef.current = formatted;
    emit(digits, iso);
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return PHONE_COUNTRIES;
    return PHONE_COUNTRIES.filter((c) => {
      return (
        c.nameBg.toLowerCase().includes(q) ||
        c.callingCode.includes(q.replace(/\D/g, '')) ||
        c.iso.toLowerCase().includes(q)
      );
    });
  }, [search]);

  return (
    <div ref={boxRef} className="relative">
      <div className={`${wrapperBase} ${hasError ? 'border-red-500' : 'border-[#e8e4dc]'}`}>
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className="flex items-center gap-1.5 rounded-l-xl border-r border-[#e8e4dc] px-3 py-2 text-sm text-[#1a1a1a] hover:bg-[#f9f7f2]"
          aria-label="Избор на държава"
          aria-expanded={open}
        >
          <CountryFlag iso={activeCountry.iso} size="md" />
          <span className="tabular-nums text-[#6b6b6b]">+{activeCountry.callingCode}</span>
          <ChevronDown size={14} className="text-[#6b6b6b]" />
        </button>
        <input
          ref={inputRef}
          id={id}
          name={name}
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          required={required}
          value={national}
          onChange={handleChange}
          onBlur={onBlur}
          placeholder="885 123 456"
          className="min-w-0 flex-1 rounded-r-xl bg-transparent px-3 py-2 outline-none"
        />
      </div>

      {open && (
        <div className="absolute z-50 mt-1 w-full overflow-hidden rounded-xl border border-[#e8e4dc] bg-white shadow-lg">
          <div className="flex items-center gap-2 border-b border-[#e8e4dc] px-3 py-2">
            <Search size={15} className="text-[#6b6b6b]" />
            <input
              autoFocus
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Търсене на държава…"
              className="w-full bg-transparent text-sm outline-none"
            />
          </div>
          <ul className="max-h-60 overflow-y-auto py-1" role="listbox">
            {filtered.length === 0 ? (
              <li className="px-3 py-2 text-sm text-[#6b6b6b]">Няма резултати.</li>
            ) : (
              filtered.map((c) => (
                <li key={c.iso}>
                  <button
                    type="button"
                    onClick={() => selectCountry(c.iso)}
                    className={`flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm hover:bg-[#f9f7f2] ${
                      c.iso === country ? 'bg-[#f9f7f2]' : ''
                    }`}
                  >
                    <CountryFlag iso={c.iso} size="sm" />
                    <span className="flex-1 text-[#1a1a1a]">{c.nameBg}</span>
                    <span className="tabular-nums text-[#6b6b6b]">+{c.callingCode}</span>
                  </button>
                </li>
              ))
            )}
          </ul>
        </div>
      )}
    </div>
  );
}