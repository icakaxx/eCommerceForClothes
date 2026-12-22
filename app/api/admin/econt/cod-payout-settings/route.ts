export const runtime = 'nodejs';

import { NextRequest, NextResponse } from 'next/server';
import { withAdminAuth, structuredAdminErrorResponse } from '@/lib/admin-api-auth';
import {
  getEcontCodPayoutSettings,
  saveEcontCodPayoutSettings,
  type EcontCodPayoutSettingsInput,
} from '@/lib/econt/cod-payout-settings';
import { toStructuredError } from '@/lib/econt/errors';

export async function GET(request: NextRequest) {
  return withAdminAuth(request, async () => {
    try {
      const settings = await getEcontCodPayoutSettings();
      return NextResponse.json({ success: true, settings });
    } catch (err) {
      const e = toStructuredError(err);
      return structuredAdminErrorResponse({
        code: e.code,
        title: e.title,
        message: e.message,
        suggestion: e.suggestion,
        retryable: e.retryable,
        status: e.httpStatus,
      });
    }
  });
}

export async function PUT(request: NextRequest) {
  return withAdminAuth(request, async () => {
    try {
      const body = (await request.json()) as EcontCodPayoutSettingsInput;
      if (body.method !== 'bank' && body.method !== 'office') {
        return structuredAdminErrorResponse({
          code: 'VALIDATION_FAILED',
          title: 'Невалиден начин',
          message: 'Изберете „bank“ (IBAN) или „office“ (в брой в офис).',
          retryable: false,
          status: 400,
        });
      }
      const settings = await saveEcontCodPayoutSettings(body);
      return NextResponse.json({ success: true, settings });
    } catch (err) {
      if (err instanceof Error && !('code' in err)) {
        return structuredAdminErrorResponse({
          code: 'VALIDATION_FAILED',
          title: 'Невалидни настройки',
          message: err.message,
          retryable: false,
          status: 400,
        });
      }
      const e = toStructuredError(err);
      return structuredAdminErrorResponse({
        code: e.code,
        title: e.title,
        message: e.message,
        suggestion: e.suggestion,
        retryable: e.retryable,
        status: e.httpStatus,
      });
    }
  });
}