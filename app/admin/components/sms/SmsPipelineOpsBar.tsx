'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, Play, Stethoscope } from 'lucide-react';
import { adminAuthHeaders } from '@/lib/admin-auth-headers';

type OpsResult = {
  success?: boolean;
  tracking?: Record<string, unknown>;
  worker?: Record<string, unknown>;
  pipeline?: Record<string, unknown>;
  settings?: Record<string, unknown>;
  error?: { message?: string };
  message?: string;
};

async function readOpsResponse(res: Response): Promise<OpsResult & Record<string, unknown>> {
  const text = await res.text();
  try {
    return JSON.parse(text) as OpsResult & Record<string, unknown>;
  } catch {
    const snippet = text.replace(/\s+/g, ' ').trim().slice(0, 160);
    throw new Error(
      res.ok
        ? 'Сървърът върна неочакван отговор (не JSON). Маршрутът може да липсва или да е timeout — обновете deployment.'
        : `HTTP ${res.status}: ${snippet || 'няма тяло'}`
    );
  }
}

export function SmsPipelineOpsBar({ onCompleted }: { onCompleted?: () => void }) {
  const [running, setRunning] = useState(false);
  const [phase, setPhase] = useState<string | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [resultText, setResultText] = useState<string | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useEffect(() => clearTimer, [clearTimer]);

  const startElapsed = () => {
    setElapsedSec(0);
    clearTimer();
    timerRef.current = setInterval(() => setElapsedSec((s) => s + 1), 1000);
  };

  const runPipeline = async () => {
    setRunning(true);
    setResultText(null);
    setErrorText(null);
    startElapsed();
    try {
      const headers = { ...(await adminAuthHeaders()), 'Content-Type': 'application/json' };
      setPhase('1/2 — Econt tracking sync (до 12 пратки)…');
      const syncRes = await fetch('/api/admin/sms/ops/sync-tracking', { method: 'POST', headers });
      const syncJson = await readOpsResponse(syncRes);
      if (!syncJson.success && !syncJson.alreadyRunning) {
        setErrorText(
          (syncJson.error as { message?: string } | undefined)?.message ?? String(syncJson.message ?? 'Econt sync неуспешен.')
        );
        return;
      }

      setPhase('2/2 — SMS worker (опашка + изпращане)…');
      await new Promise((r) => setTimeout(r, 3000));
      const workerRes = await fetch('/api/admin/sms/ops/run-worker', { method: 'POST', headers });
      const w = await readOpsResponse(workerRes);
      if (!w.success) {
        setErrorText(
          (w.error as { message?: string } | undefined)?.message ?? String(w.message ?? 'SMS worker неуспешен.')
        );
        return;
      }

      setResultText(
        [
          `Econt: обработени ${syncJson.processed ?? 0}, успешни ${syncJson.successCount ?? 0}, грешки ${syncJson.failureCount ?? 0}.`,
          syncJson.alreadyRunning ? 'Econt: друг sync беше активен.' : '',
          `SMS worker: сканирани ${w.eligibilityScanned ?? 0}, изпратени ${w.sent ?? 0}, взети от опашка ${w.claimed ?? 0}, отложени ${w.deferred ?? 0}.`,
        ]
          .filter(Boolean)
          .join(' ')
      );
      onCompleted?.();
    } catch (e) {
      setErrorText(e instanceof Error ? e.message : 'Мрежова грешка.');
    } finally {
      clearTimer();
      setPhase(null);
      setRunning(false);
    }
  };

  const syncRecentLabels = async () => {
    setRunning(true);
    setResultText(null);
    setErrorText(null);
    startElapsed();
    setPhase('Tracking update…');
    try {
      const headers = { ...(await adminAuthHeaders()), 'Content-Type': 'application/json' };
      let syncRes = await fetch('/api/admin/sms/ops/sync-tracking', {
        method: 'POST',
        headers,
        body: JSON.stringify({ batchUpdate: true, limit: 24 }),
      });
      let syncJson = await readOpsResponse(syncRes);
      if (syncJson.alreadyRunning) {
        setPhase('Tracking update (повторен опит…)…');
        await new Promise((r) => setTimeout(r, 2500));
        syncRes = await fetch('/api/admin/sms/ops/sync-tracking', {
          method: 'POST',
          headers,
          body: JSON.stringify({ batchUpdate: true, limit: 24, forceUnlock: true }),
        });
        syncJson = await readOpsResponse(syncRes);
      }
      if (syncJson.alreadyRunning) {
        setErrorText(String(syncJson.message ?? 'Sync все още е зает. Изчакайте 1–2 мин и опитайте пак.'));
        return;
      }
      if (!syncJson.success) {
        setErrorText(
          (syncJson.error as { message?: string } | undefined)?.message ?? String(syncJson.message ?? 'Sync неуспешен.')
        );
        return;
      }
      setResultText(
        `Tracking update: обработени ${syncJson.processed ?? 0}, успешни ${syncJson.successCount ?? 0}, грешки ${syncJson.failureCount ?? 0}. ${
          syncJson.message ?? ''
        }`
      );
      onCompleted?.();
    } catch (e) {
      setErrorText(e instanceof Error ? e.message : 'Мрежова грешка.');
    } finally {
      clearTimer();
      setPhase(null);
      setRunning(false);
    }
  };

  const checkStatus = async () => {
    setRunning(true);
    setResultText(null);
    setErrorText(null);
    setPhase('Проверка на pipeline…');
    startElapsed();
    try {
      const res = await fetch('/api/admin/sms/ops/status', { headers: await adminAuthHeaders() });
      const json = await readOpsResponse(res);
      if (!json.success) {
        setErrorText(json.error?.message ?? 'Неуспешна проверка.');
        return;
      }
      const p = json.pipeline ?? {};
      const s = json.settings ?? {};
      setResultText(
        `automaticActive=${String(p.automaticActive)}, SMS_ENABLED=${String(p.smsEnabledEnv)}, master_enabled=${String(s.master_enabled)}, test_mode=${String(s.test_mode)}, прозорец ${String(s.send_window_start)}–${String(s.send_window_end)}.`
      );
    } catch (e) {
      setErrorText(e instanceof Error ? e.message : 'Мрежова грешка.');
    } finally {
      clearTimer();
      setPhase(null);
      setRunning(false);
    }
  };

  return (
    <div className="mb-4 rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm">
      <p className="mb-2 text-xs text-slate-600">
        Сървърни действия (без PowerShell). Същото като cron: Econt sync + SMS worker.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={running}
          className="inline-flex items-center gap-2 rounded-lg bg-gray-900 px-3 py-2 text-sm text-white disabled:opacity-50"
          onClick={() => void runPipeline()}
        >
          {running && phase?.startsWith('1/') ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Play className="h-4 w-4" />
          )}
          Синхронизация + изпращане
        </button>
        <button
          type="button"
          disabled={running}
          className="inline-flex items-center gap-2 rounded-lg border bg-white px-3 py-2 text-sm disabled:opacity-50"
          onClick={() => void checkStatus()}
        >
          {running && phase?.includes('Проверка') ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Stethoscope className="h-4 w-4" />
          )}
          Проверка pipeline
        </button>
        <button
          type="button"
          disabled={running}
          className="inline-flex items-center gap-2 rounded-lg border border-amber-600 bg-amber-50 px-3 py-2 text-sm disabled:opacity-50"
          onClick={() => void syncRecentLabels()}
        >
          {running && phase?.includes('Tracking update') ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Play className="h-4 w-4" />
          )}
          Tracking update
        </button>
        {running ? (
          <span className="text-xs font-medium text-amber-800">
            {phase} <span className="tabular-nums">({elapsedSec} с)</span>
          </span>
        ) : null}
      </div>
      {errorText ? (
        <p className="mt-2 rounded border border-red-200 bg-red-50 px-2 py-1 text-red-800">{errorText}</p>
      ) : null}
      {resultText ? (
        <p className="mt-2 rounded border border-green-200 bg-green-50 px-2 py-1 text-green-900">{resultText}</p>
      ) : null}
    </div>
  );
}