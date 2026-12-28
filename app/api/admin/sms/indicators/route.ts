export const runtime = 'nodejs';

import { NextRequest, NextResponse } from 'next/server';
import { withAdminAuth, structuredAdminErrorResponse } from '@/lib/admin-api-auth';
import { getIndicatorsForShipments } from '@/lib/sms/indicators';

export async function GET(request: NextRequest) {
  return withAdminAuth(request, async (_admin, requestId) => {
    try {
      const raw = request.nextUrl.searchParams.get('shipmentIds') ?? '';
      const shipmentIds = raw.split(',').map((s) => s.trim()).filter(Boolean);
      const indicators = await getIndicatorsForShipments(shipmentIds);
      return NextResponse.json({ success: true, indicators, requestId });
    } catch (err) {
      return structuredAdminErrorResponse({
        status: 500,
        code: 'SMS_INDICATORS_FAILED',
        title: 'Грешка',
        message: err instanceof Error ? err.message : 'Неуспешно зареждане.',
        retryable: true,
        requestId,
      });
    }
  });
}