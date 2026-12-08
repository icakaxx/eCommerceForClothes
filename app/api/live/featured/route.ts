export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { resolveLiveFeaturedProduct } from '@/lib/live/product-resolver';
import { logger } from '@/lib/logger';
import type { LiveFeaturedProduct } from '@/lib/live/types';

/**
 * Public endpoint returning live, uncached stock & pricing for the active featured
 * product (and recent featured history) of a live session.
 */
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const sessionId = searchParams.get('sessionId');
    if (!sessionId) {
      return NextResponse.json(
        { success: false, error: 'Missing sessionId' },
        { status: 400 }
      );
    }

    const { data: rows, error } = await supabaseAdmin
      .from('live_featured_products')
      .select('id, session_id, product_id, is_active, host_note, featured_at')
      .eq('session_id', sessionId)
      .order('featured_at', { ascending: false })
      .limit(12);

    if (error) {
      logger.error('Failed to fetch live featured products', error);
      return NextResponse.json(
        { success: false, error: 'Failed to load featured products' },
        { status: 500 }
      );
    }

    let activeProduct: LiveFeaturedProduct | null = null;
    const history: LiveFeaturedProduct[] = [];
    const seen = new Set<string>();

    const activeRow = (rows || []).find((r: any) => r.is_active);
    if (activeRow) {
      activeProduct = await resolveLiveFeaturedProduct(activeRow);
      if (activeProduct) seen.add(activeProduct.productId);
    }

    for (const row of rows || []) {
      if (seen.has(row.product_id)) continue;
      if (history.length >= 6) break;
      seen.add(row.product_id);
      const hydrated = await resolveLiveFeaturedProduct(row);
      if (hydrated) history.push(hydrated);
    }

    return NextResponse.json({
      success: true,
      featuredProduct: activeProduct,
      featuredHistory: history,
    });
  } catch (error) {
    logger.error('Error in GET /api/live/featured', error);
    return NextResponse.json(
      { success: false, error: 'Internal server error' },
      { status: 500 }
    );
  }
}
