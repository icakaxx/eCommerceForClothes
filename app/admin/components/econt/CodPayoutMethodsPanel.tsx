'use client';

import { useEffect, useState } from 'react';
import { Building2, Landmark } from 'lucide-react';
import { adminAuthHeaders } from '@/lib/admin-auth-headers';
import { DEFAULT_COD_PAYOUT_IBAN, ECONT_FINANCIAL_SERVICES_BIC } from '@/lib/econt/cod-payout-constants';
import EcontReceiverFields, { type ReceiverEcontSelection } from './EcontReceiverFields';

type CodPayoutMethod = 'bank' | 'office';

type Settings = {
  method: CodPayoutMethod;
  iban: string;
  bic: string;
  bankCurrency: 'EUR' | 'RON';
  payDays: number[];
  officeCode: string | null;
  officeName: string | null;
  cityId: number | null;
  cityName: string | null;
  updatedAt: string | null;
};

const methodCards: Array<{
  id: CodPayoutMethod;
  title: string;
  description: string;
  icon: typeof Landmark;
}> = [
  {
    id: 'bank',
    title: 'По банков път (IBAN)',
    description: 'Еконт превежда събрания наложен платеж по посочената сметка.',
    icon: Landmark,
  },
  {
    id: 'office',
    title: 'В брой в офис на Еконт',
    description: 'Получавате сумите в избран офис (както преди при настройка в акаунта).',
    icon: Building2,
  },
];

export default function CodPayoutMethodsPanel() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [method, setMethod] = useState<CodPayoutMethod>('bank');
  const [iban, setIban] = useState(DEFAULT_COD_PAYOUT_IBAN);
  const [bankCurrency, setBankCurrency] = useState<'EUR' | 'RON'>('EUR');
  const [payDaysInput, setPayDaysInput] = useState('1');
  const [office, setOffice] = useState<ReceiverEcontSelection>({});
  const [officeFieldsKey, setOfficeFieldsKey] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const load = async () => {
    setLoading(true);
    setError(null);
    const res = await fetch('/api/admin/econt/cod-payout-settings', {
      headers: await adminAuthHeaders(),
    });
    const data = await res.json();
    if (!data.success) {
      setError(data.error?.message ?? 'Неуспешно зареждане.');
      setLoading(false);
      return;
    }
    const s = data.settings as Settings;
    setSettings(s);
    setMethod(s.method);
    setIban(s.iban);
    setBankCurrency(s.bankCurrency);
    setPayDaysInput((s.payDays ?? [1]).join(', '));
    setOffice({
      receiverCityId: s.cityId ?? undefined,
      receiverCityName: s.cityName ?? undefined,
      receiverOfficeCode: s.officeCode ?? undefined,
      receiverOfficeName: s.officeName ?? undefined,
    });
    setOfficeFieldsKey((k) => k + 1);
    setLoading(false);
  };

  useEffect(() => {
    void load();
  }, []);

  const save = async () => {
    setSaving(true);
    setError(null);
    setSaved(false);
    const payDays = payDaysInput
      .split(/[,\s]+/)
      .map((p) => parseInt(p, 10))
      .filter((n) => Number.isFinite(n) && n > 0);

    const res = await fetch('/api/admin/econt/cod-payout-settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...(await adminAuthHeaders()) },
      body: JSON.stringify({
        method,
        iban: iban.replace(/\s+/g, ''),
        bic: ECONT_FINANCIAL_SERVICES_BIC,
        bankCurrency,
        payDays: payDays.length ? payDays : [1],
        officeCode: office.receiverOfficeCode ?? null,
        officeName: office.receiverOfficeName ?? null,
        cityId: office.receiverCityId ?? null,
        cityName: office.receiverCityName ?? null,
      }),
    });
    const data = await res.json();
    setSaving(false);
    if (!data.success) {
      setError(data.error?.message ?? 'Неуспешен запис.');
      return;
    }
    setSettings(data.settings);
    setSaved(true);
  };

  if (loading) {
    return <p className="text-sm text-gray-500">Зареждане на настройки…</p>;
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h2 className="text-lg font-semibold text-gray-900">Начини на получаване на наложени платежи</h2>
        <p className="mt-1 text-sm text-gray-600">
          Използва се при валидация и създаване на товарителници. След промяна валидирайте отново отворените поръчки.
        </p>
        {settings?.updatedAt ? (
          <p className="mt-1 text-xs text-gray-400">
            Последна промяна:{' '}
            {new Date(settings.updatedAt).toLocaleString('bg-BG', {
              day: '2-digit',
              month: '2-digit',
              year: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
            })}
          </p>
        ) : null}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {methodCards.map((card) => {
          const Icon = card.icon;
          const active = method === card.id;
          return (
            <button
              key={card.id}
              type="button"
              onClick={() => setMethod(card.id)}
              className={`rounded-xl border p-4 text-left transition ${
                active ? 'border-black bg-gray-50 ring-2 ring-black' : 'border-gray-200 hover:border-gray-400'
              }`}
            >
              <Icon className="mb-2 h-5 w-5 text-gray-700" aria-hidden />
              <div className="font-medium text-gray-900">{card.title}</div>
              <p className="mt-1 text-xs text-gray-600">{card.description}</p>
            </button>
          );
        })}
      </div>

      {method === 'bank' ? (
        <div className="space-y-4 rounded-xl border p-4">
          <div>
            <label className="mb-1 block text-sm font-medium text-gray-700">IBAN</label>
            <input
              className="w-full rounded-lg border px-3 py-2 font-mono text-sm"
              value={iban}
              onChange={(e) => setIban(e.target.value)}
              spellCheck={false}
            />
          </div>
          <StaticField label="BIC" value={ECONT_FINANCIAL_SERVICES_BIC} />
          <div>
            <label className="mb-1 block text-sm font-medium text-gray-700">Валута на изплащане</label>
            <select
              className="w-full rounded-lg border px-3 py-2 text-sm"
              value={bankCurrency}
              onChange={(e) => setBankCurrency(e.target.value as 'EUR' | 'RON')}
            >
              <option value="EUR">EUR</option>
              <option value="RON">RON</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium text-gray-700">Дни за изплащане (payDays)</label>
            <input
              className="w-full rounded-lg border px-3 py-2 text-sm"
              value={payDaysInput}
              onChange={(e) => setPayDaysInput(e.target.value)}
              placeholder="1"
            />
            <p className="mt-1 text-xs text-gray-500">Обикновено 1. При нужда: 1, 2, 3</p>
          </div>
        </div>
      ) : (
        <div className="rounded-xl border p-4">
          <p className="mb-3 text-sm text-gray-600">Офис, в който ще получавате събрания наложен платеж в брой.</p>
          <EcontReceiverFields
            key={officeFieldsKey}
            deliveryType="office"
            role="sender"
            value={office}
            onChange={setOffice}
          />
        </div>
      )}

      {error ? (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-900" role="alert">
          {error}
        </div>
      ) : null}
      {saved ? (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
          Настройките са запазени.
        </div>
      ) : null}

      <button
        type="button"
        disabled={saving}
        onClick={() => void save()}
        className="rounded-lg bg-black px-4 py-2 text-sm text-white disabled:opacity-50"
      >
        {saving ? 'Запис…' : 'Запази'}
      </button>
    </div>
  );
}

function StaticField({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <span className="text-sm font-medium text-gray-700">{label}</span>
      <p className="mt-1 font-mono text-sm text-gray-800">{value}</p>
    </div>
  );
}