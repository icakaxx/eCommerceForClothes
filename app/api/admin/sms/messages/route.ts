export const runtime = 'nodejs';

import { NextRequest, NextResponse } from 'next/server';
import { withAdminAuth, structuredAdminErrorResponse } from '@/lib/admin-api-auth';
import { supabaseAdmin } from '@/lib/supabase/admin';

export async function GET(request: NextRequest) {
  return withAdminAuth(request, async (_admin, requestId) => {
    try {
      const sp = request.nextUrl.searchParams;
      const page = Math.max(1, Number(sp.get('page') ?? 1));
      const pageSize = Math.min(100, Math.max(1, Number(sp.get('pageSize') ?? 30)));
      const from = (page - 1) * pageSize;
      const to = from + pageSize - 1;

      let query = supabaseAdmin
        .from('sms_messages')
        .select('*', { count: 'exact' })
        .order('created_at', { ascending: false })
        .range(from, to);

      const status = sp.get('status');
      if (status) query = query.eq('status', status);
      const eventType = sp.get('eventType');
      if (eventType) query = query.eq('event_type', eventType);
      const phone = sp.get('phone');
      if (phone) query = query.ilike('phone_e164', `%${phone}%`);
      const shipment = sp.get('shipmentNumber');
      if (shipment) query = query.eq('shipment_number', shipment);

      const { data, error, count } = await query;
      if (error) throw error;

      return NextResponse.json({
        success: true,
        items: data ?? [],
        total: count ?? 0,
        page,
        pageSize,
        requestId,
      });
    } catch (err) {
      return structuredAdminErrorResponse({
        status: 500,
        code: 'SMS_MESSAGES_FAILED',
        title: 'Грешка',
        message: err instanceof Error ? err.message : 'Неуспешно зареждане.',
        retryable: true,
        requestId,
      });
    }
  });
}