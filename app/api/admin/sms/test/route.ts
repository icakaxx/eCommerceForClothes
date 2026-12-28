export const runtime = 'nodejs';

import { NextRequest, NextResponse } from 'next/server';
import { withAdminAuth, structuredAdminErrorResponse } from '@/lib/admin-api-auth';
import { sendAdminTestSms } from '@/lib/sms/admin-test-send';
import type { SmsEventType } from '@/lib/sms/config';

export async function POST(request: NextRequest) {
  return withAdminAuth(request, async (_admin, requestId) => {
    try {
      const body = await request.json();
      const template = String(body.template ?? 'accepted') as SmsEventType | 'report';
      const target = String(body.target ?? 'both');
      const phones =
        target === 'first'
          ? ['+359879119936']
          : target === 'second'
            ? ['+359879191128']
            : ['+359879119936', '+359879191128'];

      const results = await sendAdminTestSms({ template, phones });
      return NextResponse.json({ success: true, results, requestId });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Грешка';
      return structuredAdminErrorResponse({
        status: msg === 'TEST_SEND_DISABLED' ? 403 : msg === 'PHONE_NOT_ALLOWLISTED' ? 400 : 500,
        code: msg,
        title: 'Тестово изпращане',
        message:
          msg === 'TEST_SEND_DISABLED'
            ? 'Тестовото изпращане е изключено. Включете „Разреши ръчни тестови изпращания“, SMS_TEST_SEND_ENABLED=true или оставете SMS_TEST_MODE включен (само allowlist номера).'
            : msg === 'PHONE_NOT_ALLOWLISTED'
              ? 'Номерът не е в allowlist.'
              : msg,
        retryable: msg !== 'TEST_SEND_DISABLED',
        requestId,
      });
    }
  });
}