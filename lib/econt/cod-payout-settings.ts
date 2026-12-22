import 'server-only';

import { supabaseAdmin } from '@/lib/supabase/admin';
import { bicForBulgarianIban, normalizeIban } from '@/lib/econt/cod-payout-constants';
import {
  rowToCodPayoutSettings,
  settingsFromEnvFallback,
  validateCodPayoutSettingsInput,
  type CodPayoutSettingsDbRow,
  type EcontCodPayoutSettings,
  type EcontCodPayoutSettingsInput,
} from '@/lib/econt/cod-payout-settings.shared';

export * from '@/lib/econt/cod-payout-settings.shared';

const DEFAULT_PAY_DAYS = [1];

export async function getEcontCodPayoutSettings(): Promise<EcontCodPayoutSettings> {
  const { data, error } = await supabaseAdmin
    .from('econt_cod_payout_settings')
    .select('*')
    .eq('id', 1)
    .maybeSingle();

  if (error || !data) {
    return settingsFromEnvFallback();
  }
  return rowToCodPayoutSettings(data as CodPayoutSettingsDbRow);
}

export async function saveEcontCodPayoutSettings(
  input: EcontCodPayoutSettingsInput
): Promise<EcontCodPayoutSettings> {
  const validationError = validateCodPayoutSettingsInput(input);
  if (validationError) {
    throw new Error(validationError);
  }

  const current = await getEcontCodPayoutSettings();
  const iban = normalizeIban(input.iban ?? current.iban);
  const bic = (input.bic?.trim() || bicForBulgarianIban(iban) || current.bic).toUpperCase();
  const payDays =
    input.payDays?.filter((n) => Number.isFinite(n) && n > 0) ?? current.payDays;

  const payload = {
    id: 1,
    method: input.method,
    iban,
    bic,
    bank_currency: input.bankCurrency ?? current.bankCurrency,
    pay_days: payDays.length ? payDays : DEFAULT_PAY_DAYS,
    office_code: input.method === 'office' ? input.officeCode?.trim() || null : null,
    office_name: input.method === 'office' ? input.officeName?.trim() || null : null,
    city_id: input.method === 'office' ? input.cityId ?? null : null,
    city_name: input.method === 'office' ? input.cityName?.trim() || null : null,
    updated_at: new Date().toISOString(),
  };

  const { data, error } = await supabaseAdmin
    .from('econt_cod_payout_settings')
    .upsert(payload)
    .select('*')
    .single();

  if (error || !data) {
    throw new Error(error?.message ?? 'Неуспешен запис на настройките.');
  }
  return rowToCodPayoutSettings(data as CodPayoutSettingsDbRow);
}