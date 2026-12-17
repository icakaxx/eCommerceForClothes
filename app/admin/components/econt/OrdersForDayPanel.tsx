'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarDays, Layers, Package, RefreshCw, ShoppingBag, TrendingUp } from 'lucide-react';
import { adminAuthHeaders } from '@/lib/admin-auth-headers';
import { formatEur } from '@/lib/econt/money';
import { sizeBarColor, type OrdersForDayReport } from '@/lib/admin/orders-for-day';

type DateFilterMode = 'last24h' | 'range';

function sofiaTodayKey(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Sofia' });
}

export default function OrdersForDayPanel() {
  const [loading, setLoading] = useState(true);
  const [report, setReport] = useState<OrdersForDayReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filterMode, setFilterMode] = useState<DateFilterMode>('last24h');
  const [startDate, setStartDate] = useState(sofiaTodayKey);
  const [endDate, setEndDate] = useState(sofiaTodayKey);

  const queryString = useMemo(() => {
    if (filterMode === 'last24h') return '?range=last24h';
    return `?start=${encodeURIComponent(startDate)}&end=${encodeURIComponent(endDate)}`;
  }, [filterMode, startDate, endDate]);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      if (filterMode === 'range' && startDate > endDate) {
        setError('Началната дата не може да е след крайната.');
        setReport(null);
        return;
      }
      const res = await fetch(`/api/admin/econt/orders-for-day${queryString}`, {
        headers: await adminAuthHeaders(),
      });
      const data = await res.json();
      if (!data.success) {
        setError(data.error?.message ?? 'Грешка при зареждане');
        setReport(null);
        return;
      }
      setReport(data.report);
    } catch {
      setError('Мрежова грешка');
      setReport(null);
    } finally {
      setLoading(false);
    }
  }, [filterMode, queryString, startDate, endDate]);

  useEffect(() => {
    void load();
  }, [load]);

  const maxHourlyUnits = useMemo(
    () => Math.max(1, ...(report?.hourly.map((h) => h.units) ?? [1])),
    [report]
  );
  const maxProductUnits = useMemo(
    () => Math.max(1, ...(report?.productBars.map((p) => p.units) ?? [1])),
    [report]
  );

  const timelineTitle =
    report?.timelineKind === 'daily'
      ? 'Поръчки по ден'
      : report?.rangeMode === 'last24h'
        ? 'Поръчки за последните 24 часа'
        : 'Поръчки по час';

  const timelineSubtitle =
    report?.timelineKind === 'daily'
      ? 'Бройки артикули по календарен ден (София)'
      : report?.rangeMode === 'last24h'
        ? '24 часови интервали назад от сега'
        : 'Бройки артикули по час (София)';

  const headerHint =
    report?.rangeMode === 'last24h'
      ? 'Поръчки за последните 24 часа — артикули и размери за подготовка.'
      : report?.rangeMode === 'multiDay'
        ? 'Поръчки за избрания период.'
        : 'Поръчки за избрания ден (София).';

  const emptyMessage =
    report?.rangeMode === 'last24h'
      ? 'Няма поръчки за последните 24 часа'
      : 'Няма поръчки за избрания период';

  const chartAxisLabels = useMemo(() => {
    const buckets = report?.hourly ?? [];
    if (!buckets.length) return null;
    if (report?.timelineKind === 'daily') {
      const first = buckets[0]?.label ?? '';
      const last = buckets[buckets.length - 1]?.label ?? '';
      const mid = buckets[Math.floor(buckets.length / 2)]?.label ?? '';
      return { left: first, mid, right: last };
    }
    if (report?.rangeMode === 'last24h') {
      return { left: buckets[0]?.label ?? '', mid: '', right: buckets[buckets.length - 1]?.label ?? '' };
    }
    return { left: '00:00', mid: '12:00', right: '23:00' };
  }, [report]);

  return (
    <div className="space-y-6">
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-slate-900 via-slate-800 to-amber-900/40 p-6 text-white shadow-lg">
        <div className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full bg-amber-400/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-20 left-1/3 h-40 w-40 rounded-full bg-sky-400/10 blur-3xl" />
        <div className="relative flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-medium uppercase tracking-[0.2em] text-amber-200/90">
              Партида за деня
            </p>
            <h2 className="mt-1 font-serif text-2xl capitalize leading-tight sm:text-3xl">
              {report?.dayLabel ?? '—'}
            </h2>
            <p className="mt-2 text-sm text-white/70">{headerHint}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className={`rounded-xl px-3 py-2 text-sm font-medium transition ${
                filterMode === 'last24h'
                  ? 'bg-amber-400 text-slate-900'
                  : 'border border-white/20 hover:bg-white/10'
              }`}
              onClick={() => setFilterMode('last24h')}
            >
              Последните 24ч
            </button>
            <div className="flex flex-wrap items-center gap-2 rounded-xl bg-white/10 px-3 py-2 text-sm backdrop-blur">
              <CalendarDays className="h-4 w-4 shrink-0 text-amber-200" aria-hidden />
              <label className="flex items-center gap-1.5">
                <span className="text-white/70">От</span>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => {
                    setFilterMode('range');
                    setStartDate(e.target.value);
                  }}
                  className="bg-transparent text-white outline-none [color-scheme:dark]"
                />
              </label>
              <label className="flex items-center gap-1.5">
                <span className="text-white/70">До</span>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => {
                    setFilterMode('range');
                    setEndDate(e.target.value);
                  }}
                  className="bg-transparent text-white outline-none [color-scheme:dark]"
                />
              </label>
            </div>
            <button
              type="button"
              className="inline-flex items-center gap-2 rounded-xl bg-white px-3 py-2 text-sm font-medium text-slate-900 hover:bg-amber-50"
              onClick={() => void load()}
              disabled={loading}
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              Обнови
            </button>
          </div>
        </div>
      </div>

      {error ? (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </div>
      ) : null}

      {loading && !report ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-24 animate-pulse rounded-2xl bg-slate-100" />
          ))}
        </div>
      ) : null}

      {report ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { icon: ShoppingBag, label: 'Поръчки', value: String(report.orderCount) },
              { icon: Package, label: 'Артикули (бр.)', value: String(report.totalUnits) },
              { icon: Layers, label: 'Различни продукта', value: String(report.uniqueProducts) },
              { icon: TrendingUp, label: 'Оборот', value: formatEur(report.totalRevenue) },
            ].map(({ icon: Icon, label, value }) => (
              <div
                key={label}
                className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm"
              >
                <div className="flex items-center gap-2 text-slate-500">
                  <Icon className="h-4 w-4" aria-hidden />
                  <span className="text-xs font-medium uppercase tracking-wide">{label}</span>
                </div>
                <p className="mt-2 text-2xl font-semibold tabular-nums text-slate-900">{value}</p>
              </div>
            ))}
          </div>

          {report.orderCount === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 px-6 py-16 text-center">
              <Package className="mx-auto h-10 w-10 text-slate-400" />
              <p className="mt-3 text-sm font-medium text-slate-700">{emptyMessage}</p>
              <p className="mt-1 text-sm text-slate-500">
                Променете периода или проверете по-късно.
              </p>
            </div>
          ) : (
            <>
              <div className="grid gap-6 lg:grid-cols-5">
                <div className="rounded-2xl border bg-white p-5 shadow-sm lg:col-span-2">
                  <h3 className="text-sm font-semibold text-slate-800">{timelineTitle}</h3>
                  <p className="mt-0.5 text-xs text-slate-500">{timelineSubtitle}</p>
                  <div
                    className={`mt-4 flex h-40 items-end gap-0.5 ${
                      report.timelineKind === 'daily' && report.hourly.length > 14
                        ? 'overflow-x-auto pb-1'
                        : ''
                    }`}
                  >
                    <div className="flex min-w-0 flex-1 items-end gap-0.5">
                      {report.hourly.map((bucket) => {
                        const height = Math.round((bucket.units / maxHourlyUnits) * 100);
                        const hasData = bucket.units > 0 || bucket.orders > 0;
                        return (
                          <div
                            key={bucket.key}
                            className="group flex min-w-[6px] flex-1 flex-col items-center justify-end"
                            title={`${bucket.label}: ${bucket.orders} поръчки, ${bucket.units} бр.`}
                          >
                            <div
                              className={`w-full max-w-[10px] rounded-t transition-all ${
                                hasData
                                  ? 'bg-gradient-to-t from-amber-600 to-amber-300'
                                  : 'bg-slate-100'
                              }`}
                              style={{ height: `${Math.max(hasData ? 8 : 2, height)}%` }}
                            />
                          </div>
                        );
                      })}
                    </div>
                  </div>
                  {chartAxisLabels ? (
                    <div className="mt-2 flex justify-between text-[10px] text-slate-400">
                      <span className="max-w-[30%] truncate">{chartAxisLabels.left}</span>
                      {chartAxisLabels.mid ? (
                        <span className="max-w-[30%] truncate">{chartAxisLabels.mid}</span>
                      ) : (
                        <span />
                      )}
                      <span className="max-w-[30%] truncate text-right">{chartAxisLabels.right}</span>
                    </div>
                  ) : null}
                </div>

                <div className="rounded-2xl border bg-white p-5 shadow-sm lg:col-span-3">
                  <h3 className="text-sm font-semibold text-slate-800">Топ артикули</h3>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Дял по размер в лентата (до 12 продукта)
                  </p>
                  <div className="mt-4 space-y-4 max-h-[280px] overflow-y-auto pr-1">
                    {report.productBars.map((product) => (
                      <div key={product.name}>
                        <div className="mb-1 flex items-baseline justify-between gap-2 text-xs">
                          <span className="line-clamp-1 font-medium text-slate-800">{product.name}</span>
                          <span className="shrink-0 font-semibold tabular-nums text-slate-600">
                            {product.units} бр.
                          </span>
                        </div>
                        <div className="h-3 w-full rounded-full bg-slate-100">
                          <div
                            className="flex h-full overflow-hidden rounded-full"
                            style={{ width: `${(product.units / maxProductUnits) * 100}%` }}
                          >
                            {product.sizes.map((seg, segIdx) => (
                              <div
                                key={`${product.name}-${seg.size}`}
                                className="h-full"
                                style={{
                                  width: `${seg.pct}%`,
                                  minWidth: seg.units > 0 ? '3px' : 0,
                                  backgroundColor: sizeBarColor(segIdx),
                                }}
                                title={`${seg.size}: ${seg.units}`}
                              />
                            ))}
                          </div>
                        </div>
                        <div className="mt-1 flex flex-wrap gap-2 text-[10px] text-slate-500">
                          {product.sizes.map((seg, segIdx) => (
                            <span key={seg.size} className="inline-flex items-center gap-1">
                              <span
                                className="h-2 w-2 rounded-full"
                                style={{ backgroundColor: sizeBarColor(segIdx) }}
                              />
                              {seg.size} ({seg.units})
                            </span>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="overflow-hidden rounded-2xl border bg-white shadow-sm">
                <div className="border-b bg-slate-50 px-5 py-4">
                  <h3 className="text-sm font-semibold text-slate-800">Таблица: артикул × размер</h3>
                  <p className="text-xs text-slate-500">Сортирано по бройки — за пикиране на стока</p>
                </div>
                <div className="overflow-x-auto">
                  <table className="min-w-full text-sm">
                    <thead>
                      <tr className="border-b text-left text-xs uppercase tracking-wide text-slate-500">
                        <th className="px-5 py-3 font-medium">Артикул</th>
                        <th className="px-5 py-3 font-medium">Размер</th>
                        <th className="px-5 py-3 font-medium text-right">Брой</th>
                        <th className="px-5 py-3 font-medium">Поръчки</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.tableRows.map((row, idx) => (
                        <tr
                          key={row.key}
                          className={idx % 2 === 0 ? 'bg-white' : 'bg-slate-50/80'}
                        >
                          <td className="px-5 py-3 font-medium text-slate-900">{row.productName}</td>
                          <td className="px-5 py-3">
                            <span className="inline-flex min-w-[2.5rem] justify-center rounded-lg bg-slate-900 px-2.5 py-1 text-xs font-bold text-white">
                              {row.size}
                            </span>
                          </td>
                          <td className="px-5 py-3 text-right font-semibold tabular-nums">{row.units}</td>
                          <td className="px-5 py-3">
                            <div className="flex flex-wrap gap-1">
                              {row.orderIds.map((id) => (
                                <span
                                  key={id}
                                  className="rounded-md border border-slate-200 bg-white px-2 py-0.5 font-mono text-xs text-slate-600"
                                >
                                  {id}
                                </span>
                              ))}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </>
      ) : null}
    </div>
  );
}