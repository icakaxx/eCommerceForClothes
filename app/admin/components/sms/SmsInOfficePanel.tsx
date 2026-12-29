'use client';

import { Fragment, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ChevronDown, ChevronUp, ExternalLink, Phone, RefreshCw } from 'lucide-react';
import { adminAuthHeaders } from '@/lib/admin-auth-headers';
import { FORWARD_STATUS_LABELS_BG } from '@/lib/econt/forward-labels';
import { STATUS_LABELS_BG } from '@/lib/econt/status-mapper';
import { formatEur } from '@/lib/econt/money';
import { SmsMilestoneStrip } from './SmsMilestoneStrip';
import { SmsMessageDetailModal } from './SmsMessageDetailModal';
import { SmsPipelineOpsBar } from './SmsPipelineOpsBar';

type Filter =
  | 'all'
  | 'day0'
  | 'day1'
  | 'day2'
  | 'day3'
  | 'over3'
  | 'incomplete'
  | 'no_sms'
  | 'failed_sms'
  | 'pending_sms'
  | 'paused'
  | 'needs_call';

function fmtTime(value?: string | null) {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString('bg-BG');
}

function fmtHours(h: number | null | undefined) {
  if (h === null || h === undefined || Number.isNaN(h)) return '—';
  if (h < 48) return `${Math.floor(h)} ч`;
  return `${(h / 24).toFixed(1)} д`;
}

const CONTACT_OUTCOME_BG: Record<string, string> = {
  no_answer: 'Не вдига',
  will_collect: 'Ще вземе',
  refused: 'Отказ',
  callback: 'Обратно обаждане',
  other: 'Друго',
};

export function SmsInOfficePanel({ refreshNonce = 0 }: { refreshNonce?: number }) {
  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState<any[]>([]);
  const [incompleteShipments, setIncompleteShipments] = useState<any[]>([]);
  const [summary, setSummary] = useState<Record<string, number>>({});
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');
  const [lastSync, setLastSync] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [messageModalId, setMessageModalId] = useState<string | null>(null);
  const [contactOutcome, setContactOutcome] = useState('no_answer');
  const [contactNote, setContactNote] = useState('');
  const [actionMsg, setActionMsg] = useState('');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [pendingTracking, setPendingTracking] = useState<{
    pendingCount?: number;
    staleSample?: Array<Record<string, unknown>>;
  } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    const params = new URLSearchParams({
      page: String(page),
      pageSize: '20',
      filter,
    });
    if (search.trim()) params.set('search', search.trim());
    const res = await fetch(`/api/admin/sms/in-office?${params}`, { headers: await adminAuthHeaders() });
    const json = await res.json();
    if (json.success) {
      setItems(json.items ?? []);
      setIncompleteShipments(json.incompleteShipments ?? []);
      setSummary(json.summary ?? {});
      setTotal(Number(json.total ?? 0));
      setLastSync(json.lastTrackingSyncAt ?? null);
      setPendingTracking(json.pendingTracking ?? null);
    } else {
      setItems([]);
      setLoadError(json.error?.message ?? json.message ?? 'Неуспешно зареждане на пратките в офис.');
    }
    setLoading(false);
  }, [page, filter, search]);

  useEffect(() => {
    void load();
  }, [load, refreshNonce]);

  const logContact = async (shipmentId: string) => {
    await fetch(`/api/admin/econt/forward/shipments/${shipmentId}/contacts`, {
      method: 'POST',
      headers: { ...(await adminAuthHeaders()), 'Content-Type': 'application/json' },
      body: JSON.stringify({ outcome: contactOutcome, note: contactNote }),
    });
    setContactNote('');
    setActionMsg('Контактът е записан.');
    await load();
  };

  const pauseReminders = async (cycleId: string | undefined, days: number) => {
    if (!cycleId) return;
    await fetch(`/api/admin/sms/cycles/${cycleId}/pause`, {
      method: 'POST',
      headers: { ...(await adminAuthHeaders()), 'Content-Type': 'application/json' },
      body: JSON.stringify({ days, reason: 'admin_in_office_dashboard' }),
    });
    setActionMsg(`Напомнянията са паузирани ${days} дни.`);
    await load();
  };

  const resumeReminders = async (cycleId: string | undefined) => {
    if (!cycleId) return;
    await fetch(`/api/admin/sms/cycles/${cycleId}/resume`, {
      method: 'POST',
      headers: await adminAuthHeaders(),
    });
    setActionMsg('Напомнянията са възобновени.');
    await load();
  };

  const statCards = [
    { label: 'Общо в офис', value: summary.total ?? 0 },
    { label: 'Ден 0 (днес)', value: summary.day0 ?? 0 },
    { label: 'Бизнес ден 1', value: summary.day1 ?? 0 },
    { label: 'Бизнес ден 2', value: summary.day2 ?? 0 },
    { label: 'Бизнес ден 3', value: summary.day3 ?? 0 },
    { label: 'Над 3 дни', value: summary.over3 ?? 0 },
    { label: 'Непълен tracking', value: summary.incomplete ?? 0 },
    { label: 'Неплатен НП', value: formatEur(Number(summary.totalOutstandingCod ?? 0)) },
    { label: 'СМС чакащи/грешка', value: summary.failedOrPendingSms ?? 0 },
  ];

  return (
    <div>
      <SmsPipelineOpsBar onCompleted={() => void load()} />

      {pendingTracking && (pendingTracking.pendingCount ?? 0) > 0 ? (
        <div className="mb-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950">
          <strong>{pendingTracking.pendingCount}</strong> етикета от последните 7 дни още{' '}
          <strong>не са „в офис“</strong> в Modabox (само след Econt sync + „Пристигнала в офис“ влизат тук и получават SMS
          2). Натисни <strong>Навакси tracking (30)</strong> няколко пъти, после „Синхронизация + изпращане“.
          {(pendingTracking.staleSample ?? []).length > 0 ? (
            <ul className="mt-1 max-h-24 overflow-auto text-xs font-mono">
              {(pendingTracking.staleSample ?? []).map((r) => (
                <li key={String(r.shipmentNumber)}>
                  {String(r.shipmentNumber)} · {String(r.status)} · sync {fmtTime(r.lastSyncAt as string)}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="inline-flex items-center gap-2 rounded border px-3 py-1.5 text-sm"
          onClick={() => void load()}
        >
          <RefreshCw size={14} /> Обнови списъка
        </button>
        {lastSync ? (
          <span className="text-xs text-gray-500">Последен tracking sync в данните: {fmtTime(lastSync)}</span>
        ) : null}
        <span className="text-xs text-gray-500">
          Данните идват от същата Econt синхронизация — тази страница не стартира нов sync.
        </span>
      </div>

      {loadError ? (
        <p className="mb-3 rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{loadError}</p>
      ) : null}
      {actionMsg ? <p className="mb-3 text-sm text-green-800">{actionMsg}</p> : null}

      <div className="mb-6 grid gap-2 sm:grid-cols-3 lg:grid-cols-5">
        {statCards.map((c) => (
          <div key={c.label} className="rounded-lg border bg-white p-3 shadow-sm">
            <div className="text-[11px] text-gray-500">{c.label}</div>
            <div className="text-lg font-semibold">{c.value}</div>
          </div>
        ))}
      </div>

      <div className="mb-4 flex flex-wrap items-end gap-3">
        <label className="text-sm">
          Филтър
          <select
            className="ml-2 rounded border px-2 py-1"
            value={filter}
            onChange={(e) => {
              setPage(1);
              setFilter(e.target.value as Filter);
            }}
          >
            <option value="all">Всички в офис</option>
            <option value="day0">Пристигнали днес (ден 0)</option>
            <option value="day1">Бизнес ден 1</option>
            <option value="day2">Бизнес ден 2</option>
            <option value="day3">Бизнес ден 3</option>
            <option value="over3">Над 3 бизнес дни</option>
            <option value="incomplete">Непълен tracking</option>
            <option value="no_sms">Без изпратени СМС</option>
            <option value="failed_sms">Неуспешни СМС</option>
            <option value="pending_sms">Чакащи СМС</option>
            <option value="paused">Паузирани напомняния</option>
            <option value="needs_call">За обаждане</option>
          </select>
        </label>
        <label className="flex-1 text-sm">
          Търсене
          <input
            className="mt-1 w-full max-w-md rounded border px-2 py-1"
            placeholder="Товарителница, клиент, телефон, продукт, поръчка…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && (setPage(1), void load())}
          />
        </label>
        <button type="button" className="rounded border px-3 py-1.5 text-sm" onClick={() => void load()}>
          Приложи
        </button>
      </div>

      <div className="overflow-x-auto rounded-lg border bg-white shadow-sm">
        {loading ? (
          <p className="p-6 text-gray-500">Зареждане…</p>
        ) : items.length === 0 ? (
          <p className="p-6 text-gray-500">Няма пратки за избрания филтър.</p>
        ) : (
          <table className="w-full min-w-[1100px] text-left text-sm">
            <thead className="border-b bg-gray-50 text-xs uppercase text-gray-500">
              <tr>
                <th className="p-2" />
                <th className="p-2">Артикули</th>
                <th className="p-2">Пратка / поръчка</th>
                <th className="p-2">Клиент</th>
                <th className="p-2">Офис</th>
                <th className="p-2">НП</th>
                <th className="p-2">Престой</th>
                <th className="p-2">СМСи</th>
                <th className="p-2">Следващ СМС</th>
                <th className="p-2">Контакт</th>
              </tr>
            </thead>
            <tbody>
              {items.map((row) => {
                const isOpen = expanded[row.id];
                const phone = row.customer?.phone;
                const paused =
                  row.sms?.remindersPausedUntil &&
                  new Date(row.sms.remindersPausedUntil) > new Date();
                return (
                  <Fragment key={row.id}>
                    <tr className="border-b align-top hover:bg-gray-50/80">
                      <td className="p-2">
                        <button
                          type="button"
                          onClick={() => setExpanded((e) => ({ ...e, [row.id]: !isOpen }))}
                          aria-label="Детайли"
                        >
                          {isOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                        </button>
                      </td>
                      <td className="p-2">
                        <div className="flex gap-1">
                          {(row.lines ?? []).slice(0, 3).map((line: any, idx: number) =>
                            line.imageUrl ? (
                              <img
                                key={idx}
                                src={line.imageUrl}
                                alt=""
                                className="h-10 w-10 rounded border object-cover"
                              />
                            ) : (
                              <span
                                key={idx}
                                className="flex h-10 w-10 items-center justify-center rounded border bg-gray-100 text-[9px] text-gray-400"
                              >
                                —
                              </span>
                            )
                          )}
                        </div>
                        <ul className="mt-1 max-w-[200px] text-[11px] text-gray-600">
                          {(row.lines ?? []).map((line: any, i: number) => (
                            <li key={i}>
                              {line.name} ×{line.quantity}
                              {line.size ? ` · ${line.size}` : ''}
                              {line.color ? ` · ${line.color}` : ''}
                            </li>
                          ))}
                        </ul>
                      </td>
                      <td className="p-2">
                        <div className="font-medium">{row.shipmentNumber}</div>
                        <div className="text-xs text-gray-500">{row.orderId}</div>
                        <Link href="/admin/shipments" className="text-xs text-blue-600 hover:underline">
                          Товарителници
                        </Link>
                      </td>
                      <td className="p-2">
                        <div>{row.customer?.name || '—'}</div>
                        {phone ? (
                          <a href={`tel:${phone}`} className="inline-flex items-center gap-1 text-xs text-blue-700">
                            <Phone size={12} /> {phone}
                          </a>
                        ) : null}
                      </td>
                      <td className="p-2 max-w-[140px] text-xs">{row.officeName ?? '—'}</td>
                      <td className="p-2 whitespace-nowrap">{formatEur(Number(row.codAmount ?? 0))}</td>
                      <td className="p-2 text-xs">
                        <div title="Календарен престой">{fmtHours(row.elapsedHours)}</div>
                        <div className="text-gray-500" title="Бизнес ден за СМС">
                          бизн. ден: {row.businessDwellDays ?? '—'}
                        </div>
                        <div className="text-gray-400">{fmtTime(row.officeArrivalAt)}</div>
                      </td>
                      <td className="p-2">
                        <SmsMilestoneStrip
                          shipmentId={row.id}
                          linkToSmsAdmin={false}
                          data={{
                            sentCount: row.sms?.sentCount ?? 0,
                            milestones: row.sms?.milestones ?? {},
                          }}
                          onOpenMessage={(id) => setMessageModalId(id)}
                        />
                        {paused ? <span className="text-[10px] text-amber-700">пауза</span> : null}
                      </td>
                      <td className="p-2 max-w-[140px] text-xs">
                        <div>{row.nextSms?.label ?? '—'}</div>
                        <div className="text-gray-500">{fmtTime(row.nextSms?.expectedAt)}</div>
                      </td>
                      <td className="p-2 text-xs">
                        <div>{row.contactAttempts ?? 0} обажд.</div>
                        {row.latestContact ? (
                          <div className="text-gray-500">
                            {CONTACT_OUTCOME_BG[row.latestContact.outcome] ?? row.latestContact.outcome}
                          </div>
                        ) : null}
                      </td>
                    </tr>
                    {isOpen ? (
                      <tr className="border-b bg-gray-50/50">
                        <td colSpan={10} className="p-4">
                          <div>
                            <div className="grid gap-4 md:grid-cols-2">
                              <div className="space-y-2 text-sm">
                                <div>
                                  <span className="text-gray-500">Еконт: </span>
                                  {(STATUS_LABELS_BG as Record<string, string>)[String(row.econtStatus)] ??
                                    row.econtStatus}
                                </div>
                                <div>
                                  <span className="text-gray-500">Вътрешен: </span>
                                  {FORWARD_STATUS_LABELS_BG[row.internalStatus as keyof typeof FORWARD_STATUS_LABELS_BG] ??
                                    row.internalStatus}
                                </div>
                                {row.forwardEligible ? (
                                  <Link
                                    href="/admin/shipments/forward"
                                    className="inline-flex items-center gap-1 text-blue-700"
                                  >
                                    Препращане (eligible) <ExternalLink size={12} />
                                  </Link>
                                ) : null}
                                {row.orderId ? (
                                  <Link
                                    href={`/admin/orders?search=${encodeURIComponent(row.orderId)}`}
                                    className="block text-blue-700"
                                  >
                                    Виж поръчка
                                  </Link>
                                ) : null}
                              </div>
                              <div className="space-y-2">
                                <div className="text-sm font-medium">Контакт</div>
                                <select
                                  className="rounded border px-2 py-1 text-sm"
                                  value={contactOutcome}
                                  onChange={(e) => setContactOutcome(e.target.value)}
                                >
                                  <option value="no_answer">Не вдига</option>
                                  <option value="will_collect">Ще вземе</option>
                                  <option value="refused">Отказ</option>
                                  <option value="callback">Обратно обаждане</option>
                                  <option value="other">Друго</option>
                                </select>
                                <textarea
                                  className="w-full rounded border p-2 text-sm"
                                  rows={2}
                                  placeholder="Бележка"
                                  value={contactNote}
                                  onChange={(e) => setContactNote(e.target.value)}
                                />
                                <button
                                  type="button"
                                  className="rounded bg-gray-900 px-3 py-1.5 text-sm text-white"
                                  onClick={() => void logContact(row.id)}
                                >
                                  Запиши обаждане
                                </button>
                              </div>
                            </div>
                            <div className="mt-3 flex flex-wrap gap-2">
                                <button
                                  type="button"
                                  className="rounded border px-2 py-1 text-xs"
                                  onClick={() => void pauseReminders(row.sms?.cycleId, 7)}
                                >
                                  Пауза 7 дни
                                </button>
                                <button
                                  type="button"
                                  className="rounded border px-2 py-1 text-xs"
                                  onClick={() => void resumeReminders(row.sms?.cycleId)}
                                >
                                  Възобнови СМС
                                </button>
                                <Link
                                  href="/admin/sms"
                                  className="rounded border px-2 py-1 text-xs hover:bg-white"
                                  onClick={() => {
                                    sessionStorage.setItem('smsHistoryFilterShipment', row.shipmentNumber ?? '');
                                  }}
                                >
                                  История СМС
                                </Link>
                            </div>
                          </div>
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {total > 20 ? (
        <div className="mt-4 flex items-center gap-3 text-sm">
          <button
            type="button"
            className="rounded border px-2 py-1 disabled:opacity-40"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            Назад
          </button>
          <span>
            Страница {page} / {Math.max(1, Math.ceil(total / 20))}
          </span>
          <button
            type="button"
            className="rounded border px-2 py-1 disabled:opacity-40"
            disabled={page * 20 >= total}
            onClick={() => setPage((p) => p + 1)}
          >
            Напред
          </button>
        </div>
      ) : null}

      {incompleteShipments.length > 0 ? (
        <div>
          <h3 className="mt-8 mb-2 text-sm font-semibold">Несигурни / непълен tracking (в офис без престой)</h3>
          <ul className="rounded border bg-amber-50/50 p-3 text-sm">
            {incompleteShipments.map((u) => (
              <li key={u.id}>
                {u.shipmentNumber} · поръчка {u.orderId ?? '—'} — {u.reason}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <SmsMessageDetailModal messageId={messageModalId} onClose={() => setMessageModalId(null)} />
    </div>
  );
}