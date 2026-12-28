'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { RefreshCw } from 'lucide-react';
import AdminLayout from '../components/AdminLayout';
import { AdminPage, PageHeader } from '../components/layout';
import { SmsInOfficePanel } from '../components/sms/SmsInOfficePanel';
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
            <button
              type="button"
              className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm"
              onClick={() => void Promise.all([loadDashboard(), loadMessages()])}
            >
              <RefreshCw className="h-4 w-4" /> Обнови
            </button>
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

        {tab === 'inOffice' ? <SmsInOfficePanel /> : null}

        {tab === 'history' ? (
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
                </tr>
              </thead>
              <tbody>
                {messages.map((m) => (
                  <tr key={m.id} className="border-t">
                    <td className="p-2">{new Date(m.created_at).toLocaleString('bg-BG')}</td>
                    <td className="p-2">{m.event_type}</td>
                    <td className="p-2">{m.phone_e164}</td>
                    <td className="p-2">{m.shipment_number ?? '—'}</td>
                    <td className="p-2">{m.status}</td>
                    <td className="p-2">{m.configured_sim_number ?? 2}</td>
                  </tr>
                ))}
              </tbody>
            </table>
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