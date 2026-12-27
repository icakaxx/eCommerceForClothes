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
      title: 'Фаза 3',
      message:
        'Изпълнение към Еконт (execute) е изключено до завършване на техническия spike и demo тестове.',
      retryable: false,
      requestId,
    });
  });
}