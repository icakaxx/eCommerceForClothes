export const runtime = 'nodejs';

import { NextRequest, NextResponse } from 'next/server';
import { withAdminAuth, structuredAdminErrorResponse } from '@/lib/admin-api-auth';

type Params = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, { params }: Params) {
  return withAdminAuth(request, async (_admin, requestId) => {
    await params;
    return structuredAdminErrorResponse({
      status: 501,
      code: 'NOT_IMPLEMENTED',
      title: 'Фаза 2',
      message:
        'Калкулацията на доставка и COD за препращане ще бъде активирана след Econt API spike (calculate без execute).',
      retryable: false,
      requestId,
    });
  });
}