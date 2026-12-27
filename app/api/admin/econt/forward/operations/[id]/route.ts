export const runtime = 'nodejs';

import { NextRequest, NextResponse } from 'next/server';
import { withAdminAuth, structuredAdminErrorResponse } from '@/lib/admin-api-auth';
import { supabaseAdmin } from '@/lib/supabase/admin';

type Params = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, { params }: Params) {
  return withAdminAuth(request, async (_admin, requestId) => {
    const { id } = await params;
    const { data, error } = await supabaseAdmin
      .from('econt_shipment_forward_operations')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (error || !data) {
      return structuredAdminErrorResponse({
        status: 404,
        code: 'NOT_FOUND',
        title: 'Операцията не е намерена',
        message: 'Няма запис за тази операция.',
        retryable: false,
        requestId,
      });
    }
    return NextResponse.json({ success: true, operation: data, requestId });
  });
}