export const runtime = 'nodejs';

import { NextRequest, NextResponse } from 'next/server';
import { withAdminAuth, structuredAdminErrorResponse } from '@/lib/admin-api-auth';
import { renderSmsForEvent } from '@/lib/sms/shipment-context';
import { syntheticTestContext } from '@/lib/sms/test-fixtures';
import { estimateSmsSegments } from '@/lib/sms/segments';
import { renderTemplate, sanitizeTemplateBody } from '@/lib/sms/template-render';
import type { SmsEventType } from '@/lib/sms/config';

export async function POST(request: NextRequest) {
  return withAdminAuth(request, async (_admin, requestId) => {
    try {
      const body = await request.json();
      const templateType = String(body.templateType ?? 'accepted') as SmsEventType;
      const ctx = syntheticTestContext();
      if (typeof body.body === 'string') {
        const text = renderTemplate(sanitizeTemplateBody(body.body), {
          products: ctx.productsLine,
          office_name: ctx.officeName ?? '',
          payment_block: 'Дължима сума: 59,00 € + 4,53 € доставка.',
          total_due_line: 'Дължима сума: 59,00 € + доставка.',
        });
        return NextResponse.json({
          success: true,
          text,
          segments: estimateSmsSegments(text),
          requestId,
        });
      }
      const rendered = await renderSmsForEvent(templateType, ctx);
      return NextResponse.json({
        success: true,
        text: rendered.body,
        segments: estimateSmsSegments(rendered.body),
        requestId,
      });
    } catch (err) {
      return structuredAdminErrorResponse({
        status: 500,
        code: 'SMS_PREVIEW_FAILED',
        title: 'Грешка',
        message: err instanceof Error ? err.message : 'Неуспешен преглед.',
        retryable: true,
        requestId,
      });
    }
  });
}