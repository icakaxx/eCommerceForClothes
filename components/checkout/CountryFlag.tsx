'use client';

import AD from 'country-flag-icons/react/3x2/AD';
import AL from 'country-flag-icons/react/3x2/AL';
import AM from 'country-flag-icons/react/3x2/AM';
import AT from 'country-flag-icons/react/3x2/AT';
import AZ from 'country-flag-icons/react/3x2/AZ';
import BA from 'country-flag-icons/react/3x2/BA';
import BE from 'country-flag-icons/react/3x2/BE';
import BG from 'country-flag-icons/react/3x2/BG';
import BY from 'country-flag-icons/react/3x2/BY';
import CH from 'country-flag-icons/react/3x2/CH';
import CY from 'country-flag-icons/react/3x2/CY';
import CZ from 'country-flag-icons/react/3x2/CZ';
import DE from 'country-flag-icons/react/3x2/DE';
import DK from 'country-flag-icons/react/3x2/DK';
import EE from 'country-flag-icons/react/3x2/EE';
import ES from 'country-flag-icons/react/3x2/ES';
import FI from 'country-flag-icons/react/3x2/FI';
import FR from 'country-flag-icons/react/3x2/FR';
import GB from 'country-flag-icons/react/3x2/GB';
import GE from 'country-flag-icons/react/3x2/GE';
import GR from 'country-flag-icons/react/3x2/GR';
import HR from 'country-flag-icons/react/3x2/HR';
import HU from 'country-flag-icons/react/3x2/HU';
import IE from 'country-flag-icons/react/3x2/IE';
import IS from 'country-flag-icons/react/3x2/IS';
import IT from 'country-flag-icons/react/3x2/IT';
import KZ from 'country-flag-icons/react/3x2/KZ';
import LI from 'country-flag-icons/react/3x2/LI';
import LT from 'country-flag-icons/react/3x2/LT';
import LU from 'country-flag-icons/react/3x2/LU';
import LV from 'country-flag-icons/react/3x2/LV';
import MC from 'country-flag-icons/react/3x2/MC';
import MD from 'country-flag-icons/react/3x2/MD';
import ME from 'country-flag-icons/react/3x2/ME';
import MK from 'country-flag-icons/react/3x2/MK';
import MT from 'country-flag-icons/react/3x2/MT';
import NL from 'country-flag-icons/react/3x2/NL';
import NO from 'country-flag-icons/react/3x2/NO';
import PL from 'country-flag-icons/react/3x2/PL';
import PT from 'country-flag-icons/react/3x2/PT';
import RO from 'country-flag-icons/react/3x2/RO';
import RS from 'country-flag-icons/react/3x2/RS';
import RU from 'country-flag-icons/react/3x2/RU';
import SE from 'country-flag-icons/react/3x2/SE';
import SI from 'country-flag-icons/react/3x2/SI';
import SK from 'country-flag-icons/react/3x2/SK';
import SM from 'country-flag-icons/react/3x2/SM';
import TR from 'country-flag-icons/react/3x2/TR';
import UA from 'country-flag-icons/react/3x2/UA';
import VA from 'country-flag-icons/react/3x2/VA';
import XK from 'country-flag-icons/react/3x2/XK';
import { flagEmoji } from '@/lib/phone/countries';

type FlagComponent = typeof BG;

const FLAG_BY_ISO: Record<string, FlagComponent> = {
  AD,
  AL,
  AM,
  AT,
  AZ,
  BA,
  BE,
  BG,
  BY,
  CH,
  CY,
  CZ,
  DE,
  DK,
  EE,
  ES,
  FI,
  FR,
  GB,
  GE,
  GR,
  HR,
  HU,
  IE,
  IS,
  IT,
  KZ,
  LI,
  LT,
  LU,
  LV,
  MC,
  MD,
  ME,
  MK,
  MT,
  NL,
  NO,
  PL,
  PT,
  RO,
  RS,
  RU,
  SE,
  SI,
  SK,
  SM,
  TR,
  UA,
  VA,
  XK,
};

type Props = {
  iso: string;
  size?: 'sm' | 'md';
  className?: string;
};

export default function CountryFlag({ iso, size = 'md', className = '' }: Props) {
  const code = iso.toUpperCase();
  const Flag = FLAG_BY_ISO[code];
  const dims = size === 'sm' ? 'h-3.5 w-[1.3125rem]' : 'h-4 w-6';

  if (!Flag) {
    return (
      <span className={`inline-flex shrink-0 items-center justify-center text-base leading-none ${className}`}>
        {flagEmoji(iso)}
      </span>
    );
  }

  return (
    <Flag
      aria-hidden
      className={`inline-block shrink-0 rounded-[3px] border border-black/10 object-cover shadow-sm ${dims} ${className}`}
    />
  );
}