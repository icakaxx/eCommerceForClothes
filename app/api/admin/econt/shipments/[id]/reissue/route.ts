export const runtime = 'nodejs';

import { NextRequest, NextResponse } from 'next/server';
import { withAdminAuth, structuredAdminErrorResponse } from '@/lib/admin-api-auth';
import { prepareShipmentReissue } from '@/lib/econt/shipment-service';
import { toStructuredError } from '@/lib/econt/errors';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  return withAdminAuth(request, async (admin) => {
    try {
      const { id } = await params;
      const shipment = await prepareShipmentReissue({ shipmentId: id, adminId: admin.id });
      return NextResponse.json({ success: true, shipment });
    } catch (err) {
      const e = toStructuredError(err);
      return structuredAdminErrorResponse({
        code: e.code,
        field: e.field,
        title: e.title,
        message: e.message,
        suggestion: e.suggestion,
        retryable: e.retryable,
        status: e.httpStatus,
      });
    }
  });
}