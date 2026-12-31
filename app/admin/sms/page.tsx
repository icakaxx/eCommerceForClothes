'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { RefreshCw } from 'lucide-react';
import AdminLayout from '../components/AdminLayout';
import { AdminPage, PageHeader } from '../components/layout';
import { SmsInOfficePanel } from '../components/sms/SmsInOfficePanel';
import { SmsPipelineOpsBar } from '../components/sms/SmsPipelineOpsBar';
import { SmsMessageDetailModal } from '../components/sms/SmsMessageDetailModal';
import { getAdminSession } from '@/lib/auth';
import { adminAuthHeaders } from '@/lib/admin-auth-headers';

type Tab = 'dashboard' | 'inOffice' | 'history' | 'templates' | 'settings' | 'test';

const TEMPLATE_OPTIONS = [
  { id: 'accepted', label: 'SMS 1 — Предадена на Еконт' },
  { id: 'arrived_office', label: 'SMS 2 — Пристигнала в офис' },
  { id: 'dwell_day_1', label: 'SMS 3 — 1 ден престой' },
  { id: 'dwell_day_2', label: 'SMS 4 — 2 дни престой' },
  { id: 'dwell_day_3', label: 'SMS 5 — 3 дни престой' },
  { id: 'report', label: 'Дневен отчет' },
];

export default function AdminSmsPage() {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>('dashboard');
  const [loading, setLoading] = useState(true);
  const [dashboard, setDashboard] = useState<Record<string, unknown> | null>(null);
  const [messages, setMessages] = useState<any[]>([]);
  const [templates, setTemplates] = useState<any[]>([]);
  const [settings, setSettings] = useState<Record<string, unknown> | null>(null);
  const [testResult, setTestResult] = useState<string>('');
  const [saving, setSaving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [refreshFeedback, setRefreshFeedback] = useState<string | null>(null);
  const [detailMessageId, setDetailMessageId] = useState<string | null>(null);
  const [resendingId, setResendingId] = useState<string | null>(null);
  const [bulkResending, setBulkResending] = useState(false);
  const [historyFeedback, setHistoryFeedback] = useState<string | null>(null);

  const looksLikeBadAmountSms = (body: string) => {
    if (
      /Дължима сума:\s*0,00\s*€/.test(body) ||
      /Общо:\s*0,00\s*€/.test(body) ||
      /Дължима сума:\s*\+ доставка/.test(body)
    ) {
      return true;
    }
    const codM = body.match(/Дължима сума:\s*([\d,]+)\s*€/);
    const shipM = body.match(/\+\s*([\d,]+)\s*€\s*доставка/);
    const totM = body.match(/Общо:\s*([\d,]+)\s*€/);
    if (codM && totM) {
      const cod = Number(codM[1].replace(',', '.'));
      const ship = shipM ? Number(shipM[1].replace(',', '.')) : 0;
      const tot = Number(totM[1].replace(',', '.'));
      if (tot < cod - 0.5 || Math.abs(tot - (cod + ship)) > 1) return true;
    }
    return false;
  };

  const auth = useCallback(async () => {
    const session = await getAdminSession();
    if (!session) {
      router.replace('/admin/login');
      return false;
    }
    return true;
  }, [router]);

  const loadDashboard = useCallback(async () => {
    const res = await fetch('/api/admin/sms/dashboard', { headers: await adminAuthHeaders() });
    const json = await res.json();
    if (json.success) setDashboard(json);
  }, []);

  const loadMessages = useCallback(async () => {
    const res = await fetch('/api/admin/sms/messages?pageSize=50', { headers: await adminAuthHeaders() });
    const json = await res.json();
    if (json.success) setMessages(json.items ?? []);
  }, []);

  const loadTemplates = useCallback(async () => {
    const res = await fetch('/api/admin/sms/templates', { headers: await adminAuthHeaders() });
    const json = await res.json();
    if (json.success) setTemplates(json.items ?? []);
  }, []);

  const loadSettings = useCallback(async () => {
    const res = await fetch('/api/admin/sms/settings', { headers: await adminAuthHeaders() });
    const json = await res.json();
    if (json.success) setSettings(json.settings);
  }, []);

  useEffect(() => {
    void (async () => {
      if (!(await auth())) return;
      setLoading(true);
      await Promise.all([loadDashboard(), loadMessages(), loadTemplates(), loadSettings()]);
      setLoading(false);
    })();
  }, [auth, loadDashboard, loadMessages, loadTemplates, loadSettings]);

  const saveSettings = async () => {
    if (!settings) return;
    setSaving(true);
    const res = await fetch('/api/admin/sms/settings', {
      method: 'PATCH',
      headers: { ...(await adminAuthHeaders()), 'Content-Type': 'application/json' },
      body: JSON.stringify(settings),
    });
    const json = await res.json();
    if (json.success) setSettings(json.settings);
    setSaving(false);
  };

  const saveTemplate = async (templateType: string, body: string) => {
    await fetch('/api/admin/sms/templates', {
      method: 'PATCH',
      headers: { ...(await adminAuthHeaders()), 'Content-Type': 'application/json' },
      body: JSON.stringify({ templateType, body }),
    });
    await loadTemplates();
  };

  const refreshVisibleData = useCallback(async () => {
    setRefreshing(true);
    setRefreshFeedback(null);
    try {
      const tasks: Promise<unknown>[] = [loadDashboard(), loadMessages()];
      if (tab === 'templates') tasks.push(loadTemplates());
      if (tab === 'settings') tasks.push(loadSettings());
      await Promise.all(tasks);
      if (tab === 'inOffice') setRefreshNonce((n) => n + 1);
      setRefreshFeedback(`Обновено: ${new Date().toLocaleTimeString('bg-BG')}`);
    } finally {
      setRefreshing(false);
    }
  }, [tab, loadDashboard, loadMessages, loadTemplates, loadSettings]);

  const resendMessage = async (id: string) => {
    setResendingId(id);
    setHistoryFeedback(null);
    try {
      const res = await fetch(`/api/admin/sms/messages/${id}/resend`, {
        method: 'POST',
        headers: await adminAuthHeaders(),
      });
      const json = await res.json();
      if (json.success) {
        setHistoryFeedback(`Преизпратено (${id.slice(0, 8)}…). Нов запис: ${String(json.newMessageId ?? '').slice(0, 8)}…`);
        await loadMessages();
      } else {
        setHistoryFeedback(json.message ?? json.error?.message ?? 'Грешка при преизпращане.');
      }
    } finally {
      setResendingId(null);
    }
  };

  const resendAllZeroAmount = async () => {
    if (!window.confirm('Да се преизпратят ли всички изпратени SMS с „0,00 €“ в текста? Клиентите получават НОВ SMS.')) {
      return;
    }
    setBulkResending(true);
    setHistoryFeedback(null);
    try {
      const res = await fetch('/api/admin/sms/messages/resend-zero', {
        method: 'POST',
        headers: { ...(await adminAuthHeaders()), 'Content-Type': 'application/json' },
        body: JSON.stringify({ limit: 50 }),
      });
      const json = await res.json();
      if (json.success) {
        setHistoryFeedback(
          `Готово: ${json.sent ?? 0} изпратени, ${json.failed ?? 0} грешки (от ${json.attempted ?? 0} кандидати).`
        );
        await loadMessages();
      } else {
        setHistoryFeedback(json.message ?? 'Групово преизпращане неуспешно.');
      }
    } finally {
      setBulkResending(false);
    }
  };

  const sendTest = async (template: string, target: string) => {
    setTestResult('Изпращане…');
    const res = await fetch('/api/admin/sms/test', {
      method: 'POST',
      headers: { ...(await adminAuthHeaders()), 'Content-Type': 'application/json' },
      body: JSON.stringify({ template, target }),
    });
    const json = await res.json();
    setTestResult(JSON.stringify(json, null, 2));
    await loadMessages();
  };

  if (loading) {
    return (
      <AdminLayout currentPath="/admin/sms">
        <AdminPage>
          <p className="text-gray-500">Зареждане…</p>
        </AdminPage>
      </AdminLayout>
    );
  }

  const tabs: { id: Tab; label: string }[] = [
    { id: 'dashboard', label: 'Табло' },
    { id: 'inOffice', label: 'Пратки в офис' },
    { id: 'history', label: 'История' },
    { id: 'templates', label: 'Шаблони' },
    { id: 'test', label: 'Тестове' },
    { id: 'settings', label: 'Настройки' },
  ];

  return (
    <AdminLayout currentPath="/admin/sms">
      <AdminPage>
        <PageHeader
          title="СМСи"
          subtitle="Автоматични SMS известия, outbox и дневен отчет (SIM 2)."
          actions={
            <div className="flex flex-col items-end gap-1">
              <button
                type="button"
                disabled={refreshing}
                className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm disabled:opacity-50"
                onClick={() => void refreshVisibleData()}
              >
                <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} /> Обнови
              </button>
              {refreshFeedback ? (
                <span className="text-[11px] text-gray-500">{refreshFeedback}</span>
              ) : null}
            </div>
          }
        />

        <nav className="mb-6 flex flex-wrap gap-2 border-b pb-2">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              className={`rounded-lg px-3 py-1.5 text-sm ${tab === t.id ? 'bg-gray-900 text-white' : 'bg-gray-100'}`}
              onClick={() => setTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </nav>

        {tab === 'dashboard' ? (
          <SmsPipelineOpsBar
            showResendFailed24h
            onCompleted={() => {
              void (async () => {
                await Promise.all([loadDashboard(), loadMessages()]);
                setRefreshNonce((n) => n + 1);
              })();
            }}
          />
        ) : null}

        {tab === 'dashboard' && dashboard ? (
          <div className="grid gap-4 md:grid-cols-3">
            <StatCard title="Опашка" value={String((dashboard.stats as any)?.queued ?? 0)} />
            <StatCard title="Опити днес" value={String((dashboard.stats as any)?.attemptedToday ?? 0)} />
            <StatCard title="Грешки днес" value={String((dashboard.stats as any)?.failedToday ?? 0)} />
            <StatCard
              title="Gateway credentials"
              value={(dashboard.gateway as any)?.configured ? 'Конфигуриран' : 'Липсват env'}
            />
            <StatCard
              title="Автоматични SMS"
              value={(dashboard.pipeline as any)?.automaticActive ? 'Включени' : 'Изключени'}
            />
            <StatCard
              title="SMS_ENABLED (сървър)"
              value={
                (dashboard.pipeline as any)?.envKillSwitchOff
                  ? 'false / липсва'
                  : (dashboard.gateway as any)?.envEnabled
                    ? 'true'
                    : 'false'
              }
            />
          </div>
        ) : null}

        {tab === 'dashboard' && dashboard && !(dashboard.pipeline as any)?.automaticActive ? (
          <p className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-800">
            Автоматичният pipeline е спрян, ако липсва някое от:{' '}
            <code className="text-xs">SMS_ENABLED=true</code> в env на сървъра (Vercel Production), конфигуриран
            gateway (<code className="text-xs">SMS_GATEWAY_*</code>), и отметка{' '}
            <strong>Глобално SMS</strong> в Настройки. Тестовият режим не го изключва — само ограничава
            получателите до allowlist.
            {(dashboard.pipeline as any)?.envKillSwitchOff ? (
              <>
                {' '}
                В момента <code className="text-xs">SMS_ENABLED</code> не е <code>true</code> на този сървър.
              </>
            ) : null}
            {!(dashboard.settings as any)?.master_enabled && !(dashboard.pipeline as any)?.envKillSwitchOff ? (
              <> Отметката „Глобално SMS“ в DB е изключена.</>
            ) : null}
          </p>
        ) : null}

        {tab === 'dashboard' && dashboard && !(dashboard.gateway as any)?.configured ? (
          <p className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
            Добавете в <code className="text-xs">.env.local</code>:{' '}
            {((dashboard.gateway as any)?.missingEnv as string[] | undefined)?.join(', ') ||
              'SMS_GATEWAY_USERNAME, SMS_GATEWAY_PASSWORD, SMS_GATEWAY_DEVICE_ID'}
            . Стойностите са в приложението SMS Gateway for Android (Server mode). След запис рестартирайте{' '}
            <code className="text-xs">npm run dev</code>. За тестове не е нужно <code>SMS_ENABLED=true</code>.
          </p>
        ) : null}

        {tab === 'inOffice' ? <SmsInOfficePanel refreshNonce={refreshNonce} /> : null}

        {tab === 'history' ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={bulkResending}
                className="rounded-lg border bg-white px-3 py-2 text-sm disabled:opacity-50"
                onClick={() => void resendAllZeroAmount()}
              >
                {bulkResending ? 'Преизпращане…' : 'Преизпрати грешни суми'}
              </button>
              <span className="text-xs text-gray-500">
                Преизпраща SMS 1/2 с 0 € или грешно „Общо“ (напр. 5,07 € вместо НП + доставка).
              </span>
            </div>
            {historyFeedback ? (
              <p className="rounded border border-slate-200 bg-slate-50 px-3 py-2 text-sm">{historyFeedback}</p>
            ) : null}
            <div className="overflow-x-auto rounded-lg border">
              <table className="min-w-full text-sm">
                <thead className="bg-gray-50 text-left text-xs uppercase text-gray-500">
                  <tr>
                    <th className="p-2">Кога</th>
                    <th className="p-2">Тип</th>
                    <th className="p-2">Телефон</th>
                    <th className="p-2">Пратка</th>
                    <th className="p-2">Статус</th>
                    <th className="p-2">SIM</th>
                    <th className="p-2">Действия</th>
                  </tr>
                </thead>
                <tbody>
                  {messages.map((m) => {
                    const body = String(m.rendered_body ?? '');
                    const badAmount = looksLikeBadAmountSms(body);
                    const canResend =
                      m.econt_shipment_id &&
                      ['accepted', 'arrived_office', 'dwell_day_1', 'dwell_day_2', 'dwell_day_3'].includes(
                        String(m.event_type)
                      );
                    return (
                      <tr
                        key={m.id}
                        className={`border-t ${badAmount ? 'bg-amber-50/80' : ''}`}
                      >
                        <td className="p-2">{new Date(m.created_at).toLocaleString('bg-BG')}</td>
                        <td className="p-2">{m.event_type}</td>
                        <td className="p-2">{m.phone_e164}</td>
                        <td className="p-2">{m.shipment_number ?? '—'}</td>
                        <td className="p-2">{m.status}</td>
                        <td className="p-2">{m.configured_sim_number ?? 2}</td>
                        <td className="p-2">
                          <div className="flex flex-wrap gap-1">
                            <button
                              type="button"
                              className="rounded border px-2 py-0.5 text-xs"
                              onClick={() => setDetailMessageId(String(m.id))}
                            >
                              Текст
                            </button>
                            {canResend ? (
                              <button
                                type="button"
                                disabled={resendingId === m.id}
                                className="rounded border border-gray-900 px-2 py-0.5 text-xs disabled:opacity-50"
                                onClick={() => void resendMessage(String(m.id))}
                              >
                                {resendingId === m.id ? '…' : 'Преизпрати'}
                              </button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <SmsMessageDetailModal
              messageId={detailMessageId}
              onClose={() => setDetailMessageId(null)}
              onResend={
                detailMessageId
                  ? async () => {
                      await resendMessage(detailMessageId);
                    }
                  : undefined
              }
            />
          </div>
        ) : null}

        {tab === 'templates' ? (
          <div className="space-y-6">
            {templates.map((tpl) => (
              <TemplateEditor
                key={tpl.id}
                templateType={tpl.template_type}
                initialBody={tpl.body}
                onSave={(body) => saveTemplate(tpl.template_type, body)}
              />
            ))}
          </div>
        ) : null}

        {tab === 'test' ? (
          <div className="space-y-4 max-w-xl">
            <p className="text-sm text-gray-600">
              Тестови номера: +359879119936, +359879191128. Офис fixture: Ловеч Пазара. SIM 2.
            </p>
            {TEMPLATE_OPTIONS.map((opt) => (
              <div key={opt.id} className="flex flex-wrap gap-2 items-center">
                <span className="text-sm flex-1">{opt.label}</span>
                <button type="button" className="rounded border px-2 py-1 text-xs" onClick={() => sendTest(opt.id, 'first')}>
                  Първи
                </button>
                <button type="button" className="rounded border px-2 py-1 text-xs" onClick={() => sendTest(opt.id, 'second')}>
                  Втори
                </button>
                <button type="button" className="rounded bg-gray-900 px-2 py-1 text-xs text-white" onClick={() => sendTest(opt.id, 'both')}>
                  И двата
                </button>
              </div>
            ))}
            {testResult ? (
              <pre className="rounded bg-gray-900 p-3 text-xs text-green-100 overflow-auto">{testResult}</pre>
            ) : null}
          </div>
        ) : null}

        {tab === 'settings' && settings ? (
          <div className="max-w-lg space-y-3">
            {[
              ['master_enabled', 'Глобално SMS (DB флаг)'],
              ['test_mode', 'Тестов режим (само allowlist)'],
              ['test_send_enabled', 'Разреши ръчни тестови изпращания'],
              ['daily_report_enabled', 'Дневен отчет 19:00'],
            ].map(([key, label]) => (
              <label key={key} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={Boolean(settings[key])}
                  onChange={(e) => setSettings({ ...settings, [key]: e.target.checked })}
                />
                {label}
              </label>
            ))}
            <label className="block text-sm">
              Прозорец от
              <input
                className="mt-1 w-full rounded border px-2 py-1"
                value={String(settings.send_window_start ?? '09:00')}
                onChange={(e) => setSettings({ ...settings, send_window_start: e.target.value })}
              />
            </label>
            <label className="block text-sm">
              Прозорец до
              <input
                className="mt-1 w-full rounded border px-2 py-1"
                value={String(settings.send_window_end ?? '20:00')}
                onChange={(e) => setSettings({ ...settings, send_window_end: e.target.value })}
              />
            </label>
            <label className="block text-sm">
              Час за SMS 3–5 (престой)
              <input
                className="mt-1 w-full rounded border px-2 py-1"
                value={String(settings.reminder_time ?? '10:00')}
                onChange={(e) => setSettings({ ...settings, reminder_time: e.target.value })}
              />
            </label>
            <button
              type="button"
              disabled={saving}
              className="rounded-lg bg-gray-900 px-4 py-2 text-sm text-white"
              onClick={() => void saveSettings()}
            >
              Запази настройки
            </button>
            <button
              type="button"
              className="ml-2 rounded-lg border px-4 py-2 text-sm"
              onClick={async () => {
                await fetch('/api/admin/sms/settings', {
                  method: 'PATCH',
                  headers: { ...(await adminAuthHeaders()), 'Content-Type': 'application/json' },
                  body: JSON.stringify({ setActivationWatermarkNow: true }),
                });
                await loadSettings();
              }}
            >
              Задай activation watermark (сега)
            </button>
          </div>
        ) : null}
      </AdminPage>
    </AdminLayout>
  );
}

function StatCard({ title, value }: { title: string; value: string }) {
  return (
    <div className="rounded-xl border bg-white p-4 shadow-sm">
      <p className="text-xs uppercase text-gray-500">{title}</p>
      <p className="mt-2 text-2xl font-semibold">{value}</p>
    </div>
  );
}

function TemplateEditor({
  templateType,
  initialBody,
  onSave,
}: {
  templateType: string;
  initialBody: string;
  onSave: (body: string) => void | Promise<void>;
}) {
  const [body, setBody] = useState(initialBody);
  useEffect(() => setBody(initialBody), [initialBody]);
  return (
    <div className="rounded-lg border p-4">
      <h3 className="font-medium mb-2">{templateType}</h3>
      <textarea
        className="w-full min-h-[160px] rounded border p-2 font-mono text-sm"
        value={body}
        onChange={(e) => setBody(e.target.value)}
      />
      <button type="button" className="mt-2 rounded bg-gray-900 px-3 py-1.5 text-sm text-white" onClick={() => onSave(body)}>
        Запази шаблон
      </button>
    </div>
  );
}