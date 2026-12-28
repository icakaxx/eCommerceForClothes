export const runtime = 'nodejs';

import { NextRequest, NextResponse } from 'next/server';
import { withAdminAuth, structuredAdminErrorResponse } from '@/lib/admin-api-auth';
import { listInOfficeShipments, type InOfficeFilter } from '@/lib/sms/in-office-queue';

const FILTERS: InOfficeFilter[] = [
  'all',
  'day0',
  'day1',
  'day2',
  'day3',
  'over3',
  'incomplete',
  'no_sms',
  'failed_sms',
  'pending_sms',
  'paused',
  'needs_call',
];

export async function GET(request: NextRequest) {
  return withAdminAuth(request, async (_admin, requestId) => {
    try {
      const sp = request.nextUrl.searchParams;
      const page = Number(sp.get('page') ?? '1');
      const pageSize = Number(sp.get('pageSize') ?? '20');
      const rawFilter = sp.get('filter') ?? 'all';
      const filter = FILTERS.includes(rawFilter as InOfficeFilter) ? (rawFilter as InOfficeFilter) : 'all';
      const search = sp.get('search') ?? undefined;

      const data = await listInOfficeShipments({ page, pageSize, filter, search });
      return NextResponse.json({ success: true, ...data, requestId });
    } catch (err) {
      return structuredAdminErrorResponse({
        status: 500,
        code: 'IN_OFFICE_LIST_FAILED',
        title: 'Грешка',
        message: err instanceof Error ? err.message : 'Неуспешно зареждане.',
        retryable: true,
        requestId,
      });
    }
  });
}