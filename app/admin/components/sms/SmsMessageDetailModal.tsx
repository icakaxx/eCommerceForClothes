'use client';

import { useEffect, useState } from 'react';
import { adminAuthHeaders } from '@/lib/admin-auth-headers';

export function SmsMessageDetailModal({
  messageId,
  onClose,
  onResend,
}: {
  messageId: string | null;
  onClose: () => void;
  onResend?: () => void | Promise<void>;
}) {
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<Record<string, unknown> | null>(null);
  const [history, setHistory] = useState<Record<string, unknown>[]>([]);

  useEffect(() => {
    if (!messageId) return;
    setLoading(true);
    void (async () => {
      const res = await fetch(`/api/admin/sms/messages/${messageId}`, {
        headers: await adminAuthHeaders(),
      });
      const json = await res.json();
      if (json.success) {
        setMessage(json.message);
        setHistory(json.history ?? []);
      }
      setLoading(false);
    })();
  }, [messageId]);

  if (!messageId) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog">
      <div className="max-h-[90vh] w-full max-w-lg overflow-auto rounded-lg bg-white p-4 shadow-xl">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h3 className="text-lg font-semibold">Детайли за СМС</h3>
          <div className="flex gap-2">
            {onResend ? (
              <button
                type="button"
                className="rounded border border-gray-900 px-2 py-1 text-sm"
                onClick={() => void onResend()}
              >
                Преизпрати
              </button>
            ) : null}
            <button type="button" className="rounded border px-2 py-1 text-sm" onClick={onClose}>
              Затвори
            </button>
          </div>
        </div>
        {loading ? (
          <p className="text-sm text-gray-500">Зареждане…</p>
        ) : message ? (
          <div className="space-y-3 text-sm">
            <div>
              <div className="text-xs text-gray-500">Тип / статус</div>
              <div>
                {String(message.event_type ?? '')} · {String(message.status ?? '')}
              </div>
            </div>
            <div>
              <div className="text-xs text-gray-500">Телефон</div>
              <div>{String(message.phone_e164 ?? '')}</div>
            </div>
            <div>
              <div className="text-xs text-gray-500">Пратка</div>
              <div>{String(message.shipment_number ?? '—')}</div>
            </div>
            <div>
              <div className="text-xs text-gray-500">Текст</div>
              <p className="whitespace-pre-wrap rounded bg-gray-50 p-2">{String(message.rendered_body ?? '')}</p>
            </div>
            {message.provider_error ? (
              <p className="text-red-700">Грешка: {String(message.provider_error)}</p>
            ) : null}
            {history.length > 0 ? (
              <div>
                <div className="text-xs font-medium text-gray-600">История</div>
                <ul className="mt-1 max-h-40 overflow-auto text-xs">
                  {history.map((h) => (
                    <li key={String(h.id)} className="border-b py-1">
                      {String(h.observed_at ?? '')} — {String(h.provider_state ?? '')}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        ) : (
          <p className="text-red-600">Неуспешно зареждане.</p>
        )}
      </div>
    </div>
  );
}