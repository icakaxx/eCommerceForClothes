'use client';

import { Fragment, useCallback, useEffect, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { ChevronDown, ChevronUp, Forward, RefreshCw, Phone } from 'lucide-react';
import AdminLayout from '../../components/AdminLayout';
import EcontDemoBanner from '../../components/econt/EcontDemoBanner';
import { AdminPage, PageHeader } from '../../components/layout';
import { getAdminSession } from '@/lib/auth';
import { adminAuthHeaders } from '@/lib/admin-auth-headers';
import { FORWARD_STATUS_LABELS_BG } from '@/lib/econt/forward-labels';
import { STATUS_LABELS_BG } from '@/lib/econt/status-mapper';
import { formatEur } from '@/lib/econt/money';
import { SmsMilestoneStrip } from '../../components/sms/SmsMilestoneStrip';

type ViewMode = 'eligible' | 'pipeline' | 'all';

function fmtHours(h: number | null | undefined) {
  if (h === null || h === undefined || Number.isNaN(h)) return '—';
  if (h < 48) return `${Math.floor(h)} ч`;
  return `${(h / 24).toFixed(1)} д`;
}

function fmtTime(value?: string | null) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('bg-BG');
}

export default function ForwardShipmentsPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [items, setItems] = useState<any[]>([]);
  const [stats, setStats] = useState<Record<string, any>>({});
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [view, setView] = useState<ViewMode>('eligible');
  const [search, setSearch] = useState('');
  const [thresholdHours, setThresholdHours] = useState(72);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [detail, setDetail] = useState<Record<string, any> | null>(null);
  const [matches, setMatches] = useState<any[]>([]);
  const [syncMessage, setSyncMessage] = useState('');
  const [contactOutcome, setContactOutcome] = useState('no_answer');
  const [contactNote, setContactNote] = useState('');
  const [mapOrderId, setMapOrderId] = useState('');
  const [forwardMessage, setForwardMessage] = useState('');
  const [modalShipmentId, setModalShipmentId] = useState<string | null>(null);
  const [queueError, setQueueError] = useState<string | null>(null);
  const [statsError, setStatsError] = useState<string | null>(null);
  const [queueLoadedAt, setQueueLoadedAt] = useState<string | null>(null);
  const [lastTrackingSyncAt, setLastTrackingSyncAt] = useState<string | null>(null);

  const loadStats = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/econt/forward/stats', { headers: await adminAuthHeaders() });
      const data = await res.json();
      if (data.success) {
        setStats(data);
        setStatsError(null);
        if (data.lastTrackingSyncAt) setLastTrackingSyncAt(String(data.lastTrackingSyncAt));
      } else {
        setStatsError(data.error?.message ?? 'Неуспешно зареждане на статистиката.');
      }
    } catch {
      setStatsError('Мрежова грешка при зареждане на статистиката.');
    }
  }, []);

  const loadQueue = useCallback(async () => {
    setLoading(true);
    setQueueError(null);
    try {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: '20',
        view,
      });
      if (search.trim()) params.set('search', search.trim());
      const res = await fetch(`/api/admin/econt/forward/queue?${params}`, { headers: await adminAuthHeaders() });
      const data = await res.json();
      if (data.success) {
        setItems(data.items ?? []);
        setTotal(Number(data.total ?? 0));
        setThresholdHours(Number(data.thresholdHours ?? 72));
        setQueueLoadedAt(new Date().toISOString());
        setQueueError(null);
      } else {
        setQueueError(data.error?.message ?? 'Неуспешно зареждане на опашката.');
      }
    } catch {
      setQueueError('Мрежова грешка при зареждане на опашката.');
    } finally {
      setLoading(false);
    }
  }, [page, view, search]);

  useEffect(() => {
    getAdminSession().then((s) => {
      if (!s) router.replace('/admin/login');
    });
  }, [router]);

  useEffect(() => {
    loadStats();
    loadQueue();
  }, [loadStats, loadQueue]);

  const runSync = async () => {
    setSyncing(true);
    setSyncMessage('');
    try {
      const res = await fetch('/api/admin/econt/forward/sync', {
        method: 'POST',
        headers: { ...(await adminAuthHeaders()), 'Content-Type': 'application/json' },
        body: '{}',
      });
      const data = await res.json();
      setSyncMessage(data.message ?? (data.success ? 'Готово' : data.error?.message ?? 'Грешка'));
      await loadStats();
      await loadQueue();
    } finally {
      setSyncing(false);
    }
  };

  const openDetail = async (id: string) => {
    setExpanded((e) => ({ ...e, [id]: true }));
    const [detailRes, matchRes] = await Promise.all([
      fetch(`/api/admin/econt/forward/shipments/${id}`, { headers: await adminAuthHeaders() }),
      fetch(`/api/admin/econt/forward/shipments/${id}/match-orders`, { headers: await adminAuthHeaders() }),
    ]);
    const detailData = await detailRes.json();
    const matchData = await matchRes.json();
    if (detailData.success) setDetail(detailData);
    if (matchData.success) setMatches(matchData.matches ?? []);
    setMapOrderId(detailData.shipment?.forward_manual_order_id ?? '');
  };

  const logContact = async (shipmentId: string) => {
    await fetch(`/api/admin/econt/forward/shipments/${shipmentId}/contacts`, {
      method: 'POST',
      headers: { ...(await adminAuthHeaders()), 'Content-Type': 'application/json' },
      body: JSON.stringify({ outcome: contactOutcome, note: contactNote }),
    });
    setContactNote('');
    await openDetail(shipmentId);
    await loadQueue();
    await loadStats();
  };

  const saveMapOrder = async (shipmentId: string) => {
    if (!mapOrderId.trim()) return;
    await fetch(`/api/admin/econt/forward/shipments/${shipmentId}/map-order`, {
      method: 'POST',
      headers: { ...(await adminAuthHeaders()), 'Content-Type': 'application/json' },
      body: JSON.stringify({ orderId: mapOrderId.trim() }),
    });
    await openDetail(shipmentId);
  };

  const startForwardDraft = async (shipmentId: string) => {
    setForwardMessage('');
    const target = mapOrderId.trim() || detail?.shipment?.forward_manual_order_id;
    const res = await fetch('/api/admin/econt/forward/operations', {
      method: 'POST',
      headers: { ...(await adminAuthHeaders()), 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sourceShipmentId: shipmentId,
        targetOrderId: target || undefined,
        mode: target ? 'existing_order' : 'new_customer',
      }),
    });
    const data = await res.json();
    if (data.success) {
      setForwardMessage(
        `Чернова № ${String(data.operation.id).slice(0, 8)}… Калкулация и изпълнение към Еконт са във Фаза 2–3 (още не са активни).`
      );
      setModalShipmentId(shipmentId);
    } else {
      setForwardMessage(data.error?.message ?? 'Грешка');
    }
    await loadQueue();
  };

  const customerLabel = (row: any) => {
    const order = Array.isArray(row.orders) ? row.orders[0] : row.orders;
    const c = order?.customers;
    const cust = Array.isArray(c) ? c[0] : c;
    if (!cust) return '—';
    return `${cust.firstname ?? ''} ${cust.lastname ?? ''}`.trim() || cust.telephone || '—';
  };

  const statCards = [
    { label: 'Готови за препращане', value: stats.eligible ?? 0 },
    { label: 'В процес (pipeline)', value: stats.pipelineTotal ?? 0 },
    { label: `Праг престой`, value: `${thresholdHours} ч` },
  ];

  return (
    <AdminLayout currentPath="/admin/shipments/forward">
      <AdminPage>
        <EcontDemoBanner />
        <PageHeader
          title="Препрати пратки"
          subtitle={`Пратки в офис на Еконт над ${thresholdHours} часа без получаване. Синхронизацията използва същия tracking sync.`}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <Link href="/admin/shipments" className="rounded border px-3 py-1.5 text-sm hover:bg-gray-50">
                Товарителници
              </Link>
              <button
                type="button"
                onClick={runSync}
                disabled={syncing}
                className="inline-flex items-center gap-2 rounded bg-black px-3 py-1.5 text-sm text-white disabled:opacity-50"
              >
                <RefreshCw size={16} className={syncing ? 'animate-spin' : ''} />
                Синхронизирай
              </button>
            </div>
          }
        />

        {syncMessage ? <p className="mb-3 text-sm text-gray-600">{syncMessage}</p> : null}

        {statsError ? (
          <p className="mb-3 rounded border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950">
            {statsError}
          </p>
        ) : null}

        {lastTrackingSyncAt ? (
          <p className="mb-3 text-xs text-gray-500">
            Последна успешна синхронизация на tracking в базата: {fmtTime(lastTrackingSyncAt)}
            {queueLoadedAt ? ` · Списъкът е зареден: ${fmtTime(queueLoadedAt)}` : null}
          </p>
        ) : null}

        <div className="mb-6 grid gap-3 sm:grid-cols-3">
          {statCards.map((card) => (
            <div key={card.label} className="rounded-lg border bg-white p-4 shadow-sm">
              <div className="text-xs text-gray-500">{card.label}</div>
              <div className="text-2xl font-semibold">{card.value}</div>
            </div>
          ))}
        </div>

        <div className="mb-4 flex flex-wrap items-end gap-3">
          <label className="text-sm">
            Изглед
            <select
              className="ml-2 rounded border px-2 py-1"
              value={view}
              onChange={(e) => {
                setPage(1);
                setView(e.target.value as ViewMode);
              }}
            >
              <option value="eligible">Само eligible ({`≥${thresholdHours}ч`})</option>
              <option value="pipeline">Pipeline</option>
              <option value="all">Всички (120 дни)</option>
            </select>
          </label>
          <label className="flex-1 text-sm">
            Търсене
            <input
              className="mt-1 w-full max-w-xs rounded border px-2 py-1"
              placeholder="Номер, поръчка, телефон…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && (setPage(1), loadQueue())}
            />
          </label>
          <button type="button" className="rounded border px-3 py-1.5 text-sm" onClick={() => loadQueue()}>
            Приложи
          </button>
        </div>

        <div className="overflow-hidden rounded-lg border bg-white shadow-sm">
          {loading ? (
            <p className="p-6 text-gray-500">Зареждане…</p>
          ) : queueError ? (
            <div className="space-y-3 p-6">
              <p className="text-sm text-red-700">{queueError}</p>
              {items.length > 0 ? (
                <p className="text-xs text-gray-500">
                  Показваме последно успешно заредените {items.length} реда от кеша на страницата.
                </p>
              ) : null}
              <button
                type="button"
                className="rounded border px-3 py-1.5 text-sm hover:bg-gray-50"
                onClick={() => {
                  void loadQueue();
                  void loadStats();
                }}
              >
                Опитай отново
              </button>
            </div>
          ) : items.length === 0 ? (
            <p className="p-6 text-gray-500">Няма пратки за избрания филтър.</p>
          ) : (
            <table className="w-full text-left text-sm">
              <thead className="border-b bg-gray-50 text-xs uppercase text-gray-500">
                <tr>
                  <th className="p-3" />
                  <th className="p-3">Пратка / поръчка</th>
                  <th className="p-3">Клиент</th>
                  <th className="p-3">Статус Еконт</th>
                  <th className="p-3">Вътрешен</th>
                  <th className="p-3">Престой</th>
                  <th className="p-3">СМСи</th>
                  <th className="p-3">Обаждания</th>
                </tr>
              </thead>
              <tbody>
                {items.map((row) => {
                  const isOpen = expanded[row.id];
                  const norm = row.normalized_delivery_status ?? 'unknown';
                  const internal = row.internalForwardStatus ?? row.internal_forward_status;
                  return (
                    <Fragment key={row.id}>
                      <tr className="border-b hover:bg-gray-50/80">
                        <td className="p-3">
                          <button
                            type="button"
                            aria-label="Детайли"
                            onClick={() => {
                              if (isOpen) {
                                setExpanded((e) => ({ ...e, [row.id]: false }));
                                setDetail(null);
                              } else {
                                openDetail(row.id);
                              }
                            }}
                          >
                            {isOpen ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
                          </button>
                        </td>
                        <td className="p-3">
                          <div className="font-medium">{row.shipment_number}</div>
                          <div className="text-xs text-gray-500">{row.order_id}</div>
                        </td>
                        <td className="p-3">{customerLabel(row)}</td>
                        <td className="p-3">{STATUS_LABELS_BG[norm as keyof typeof STATUS_LABELS_BG] ?? norm}</td>
                        <td className="p-3">
                          {FORWARD_STATUS_LABELS_BG[internal as keyof typeof FORWARD_STATUS_LABELS_BG] ?? internal}
                        </td>
                        <td className="p-3">{fmtHours(row.dwellHours)}</td>
                        <td className="p-3">
                          <SmsMilestoneStrip shipmentId={row.id} />
                        </td>
                        <td className="p-3">{row.contactAttempts ?? 0}</td>
                      </tr>
                      {isOpen && detail?.shipment?.id === row.id ? (
                        <tr key={`${row.id}-detail`} className="border-b bg-amber-50/40">
                          <td colSpan={8} className="p-4">
                            <DetailPanel
                              detail={detail!}
                              matches={matches}
                              contactOutcome={contactOutcome}
                              setContactOutcome={setContactOutcome}
                              contactNote={contactNote}
                              setContactNote={setContactNote}
                              onLogContact={() => logContact(row.id)}
                              mapOrderId={mapOrderId}
                              setMapOrderId={setMapOrderId}
                              onMapOrder={() => saveMapOrder(row.id)}
                              onForward={() => startForwardDraft(row.id)}
                              forwardMessage={modalShipmentId === row.id ? forwardMessage : ''}
                            />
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
          <div className="mt-4 flex items-center justify-center gap-2 text-sm">
            <button
              type="button"
              disabled={page <= 1}
              className="rounded border px-2 py-1 disabled:opacity-40"
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              Назад
            </button>
            <span>
              Стр. {page} / {Math.ceil(total / 20)}
            </span>
            <button
              type="button"
              disabled={page >= Math.ceil(total / 20)}
              className="rounded border px-2 py-1 disabled:opacity-40"
              onClick={() => setPage((p) => p + 1)}
            >
              Напред
            </button>
          </div>
        ) : null}
      </AdminPage>
    </AdminLayout>
  );
}

function DetailPanel(props: {
  detail: Record<string, any>;
  matches: any[];
  contactOutcome: string;
  setContactOutcome: (v: string) => void;
  contactNote: string;
  setContactNote: (v: string) => void;
  onLogContact: () => void;
  mapOrderId: string;
  setMapOrderId: (v: string) => void;
  onMapOrder: () => void;
  onForward: () => void;
  forwardMessage: string;
}) {
  const sh = props.detail.shipment;
  const order = Array.isArray(sh.orders) ? sh.orders[0] : sh.orders;
  const items = order?.order_items ?? [];

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div>
        <h3 className="mb-2 font-medium">Съдържание</h3>
        <ul className="space-y-1 text-sm">
          {items.map((item: any, i: number) => (
            <li key={i}>
              {item.products?.name ?? 'Артикул'} × {item.quantity} — {formatEur(Number(item.price ?? 0))}
            </li>
          ))}
        </ul>
        <p className="mt-2 text-xs text-gray-600">
          Офис: {sh.office_dwell_office_name ?? order?.econtoffice ?? '—'} · Престой от {fmtTime(sh.office_dwell_started_at)}
        </p>
        <h3 className="mb-2 mt-4 font-medium">Последни събития</h3>
        <ul className="max-h-32 space-y-1 overflow-y-auto text-xs text-gray-600">
          {(props.detail.trackingEvents ?? []).map((ev: any, i: number) => (
            <li key={i}>
              {fmtTime(ev.event_time)} — {ev.description || ev.event_type}
            </li>
          ))}
        </ul>
      </div>
      <div className="space-y-4">
        <PanelBlock title="Обаждане">
          <div className="flex flex-wrap gap-2">
            <select
              className="rounded border px-2 py-1 text-sm"
              value={props.contactOutcome}
              onChange={(e) => props.setContactOutcome(e.target.value)}
            >
              <option value="no_answer">Не вдига</option>
              <option value="will_collect">Ще вземе</option>
              <option value="refused">Отказ</option>
              <option value="callback">Обратно обаждане</option>
              <option value="other">Друго</option>
            </select>
            <input
              className="min-w-[140px] flex-1 rounded border px-2 py-1 text-sm"
              placeholder="Бележка"
              value={props.contactNote}
              onChange={(e) => props.setContactNote(e.target.value)}
            />
            <button
              type="button"
              className="inline-flex items-center gap-1 rounded bg-gray-900 px-3 py-1 text-sm text-white"
              onClick={props.onLogContact}
            >
              <Phone size={14} />
              Запиши
            </button>
          </div>
          <ul className="mt-2 max-h-24 overflow-y-auto text-xs text-gray-600">
            {(props.detail.contacts ?? []).map((c: any) => (
              <li key={c.id}>
                {fmtTime(c.contacted_at)} — {c.outcome}: {c.note ?? ''}
              </li>
            ))}
          </ul>
        </PanelBlock>

        <PanelBlock title="Съпадащи поръчки (същи варианти)">
          {props.matches.length === 0 ? (
            <p className="text-xs text-gray-500">Няма автоматични съвпадения.</p>
          ) : (
            <ul className="space-y-1 text-sm">
              {props.matches.map((m) => (
                <li key={m.orderid}>
                  <button
                    type="button"
                    className="text-left text-blue-700 underline"
                    onClick={() => props.setMapOrderId(m.orderid)}
                  >
                    {m.orderid}
                  </button>{' '}
                  · {m.status} · {formatEur(m.total ?? 0)}
                </li>
              ))}
            </ul>
          )}
          <div className="mt-2 flex gap-2">
            <input
              className="flex-1 rounded border px-2 py-1 text-sm"
              placeholder="ID на целева поръчка"
              value={props.mapOrderId}
              onChange={(e) => props.setMapOrderId(e.target.value)}
            />
            <button type="button" className="rounded border px-2 py-1 text-sm" onClick={props.onMapOrder}>
              Мапни
            </button>
          </div>
        </PanelBlock>

        <button
          type="button"
          className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-amber-600 px-4 py-2 text-sm font-medium text-white"
          onClick={props.onForward}
        >
          <Forward size={16} />
          Препрати (чернова)
        </button>
        {props.forwardMessage ? <p className="text-xs text-amber-900">{props.forwardMessage}</p> : null}
      </div>
    </div>
  );
}

function PanelBlock({ title, children }: { title: string; children: ReactNode }) {
  return (
    <form onSubmit={(e) => e.preventDefault()} className="rounded border bg-white p-3">
      <div className="mb-2 text-sm font-medium">{title}</div>
      {children}
    </form>
  );
}