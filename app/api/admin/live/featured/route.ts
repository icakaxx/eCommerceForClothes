export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { withAdminAuth } from '@/lib/admin-api-auth';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { resolveLiveFeaturedProduct } from '@/lib/live/product-resolver';
import { isSizePropertyKey } from '@/lib/variant-stock';
import { logger } from '@/lib/logger';

const featureSchema = z.object({
  sessionId: z.string().uuid(),
  productId: z.string().uuid(),
  hostNote: z.string().trim().max(180).optional().nullable(),
});

/**
 * GET: Search existing Modabox products with live variant stock per size
 * so the host can pick the next featured product without leaving /admin/live.
 */
export async function GET(request: NextRequest) {
  return withAdminAuth(request, async () => {
    try {
      const { searchParams } = new URL(request.url);
      const q = (searchParams.get('q') || '').trim();
      const sessionId = searchParams.get('sessionId');

      let query = supabaseAdmin
        .from('products')
        .select(
          `
          productid,
          name,
          sku,
          subtitle,
          promodiscountpercent,
          isdisabled,
          product_images(imageurl, isprimary, sortorder),
          product_variants(
            productvariantid,
            price,
            promotional_price,
            quantity,
            trackquantity,
            isvisible,
            product_variant_property_values(value, properties(name))
          )
        `
        )
        .neq('isdeleted', true)
        .eq('isdisabled', false)
        .order('updatedat', { ascending: false })
        .limit(40);

      if (q) {
        query = query.or(`name.ilike.%${q}%,sku.ilike.%${q}%`);
      }

      const { data: products, error } = await query;
      if (error) {
        logger.error('Admin live product search failed', error);
        return NextResponse.json(
          { success: false, error: 'Failed to search catalog' },
          { status: 500 }
        );
      }

      const catalog = (products || []).map((p: any) => {
        const imgs = Array.isArray(p.product_images) ? p.product_images : [];
        const sortedImgs = [...imgs].sort((a: any, b: any) => {
          if (a.isprimary && !b.isprimary) return -1;
          if (!a.isprimary && b.isprimary) return 1;
          return (a.sortorder ?? 0) - (b.sortorder ?? 0);
        });
        const variants = (Array.isArray(p.product_variants) ? p.product_variants : []).filter(
          (v: any) => v.isvisible !== false
        );

        const sizes: Array<{ size: string; qty: number }> = [];
        let totalStock = 0;
        let minPrice = Infinity;

        for (const v of variants) {
          const qty = v.trackquantity === false ? 99 : Math.max(0, Number(v.quantity) || 0);
          totalStock += qty;
          const price = Number(v.promotional_price || v.price || 0);
          if (price > 0 && price < minPrice) minPrice = price;

          const pvvList = Array.isArray(v.product_variant_property_values)
            ? v.product_variant_property_values
            : [];
          for (const pvv of pvvList) {
            const prop = Array.isArray(pvv.properties) ? pvv.properties[0] : pvv.properties;
            if (prop?.name && isSizePropertyKey(prop.name, prop.name) && pvv.value) {
              sizes.push({ size: String(pvv.value), qty });
            }
          }
        }

        return {
          productId: p.productid,
          name: p.name,
          sku: p.sku || null,
          imageUrl: sortedImgs[0]?.imageurl || '/images/placeholder.png',
          price: Number.isFinite(minPrice) ? minPrice : 0,
          totalStock,
          sizes,
        };
      });

      let activeFeatured = null;
      if (sessionId) {
        const { data: activeRow } = await supabaseAdmin
          .from('live_featured_products')
          .select('id, session_id, product_id, host_note, featured_at')
          .eq('session_id', sessionId)
          .eq('is_active', true)
          .maybeSingle();

        if (activeRow) {
          activeFeatured = await resolveLiveFeaturedProduct(activeRow);
        }
      }

      return NextResponse.json({
        success: true,
        catalog,
        activeFeatured,
      });
    } catch (err) {
      logger.error('GET /api/admin/live/featured error', err);
      return NextResponse.json(
        { success: false, error: 'Internal server error' },
        { status: 500 }
      );
    }
  });
}

export async function POST(request: NextRequest) {
  return withAdminAuth(request, async () => {
    try {
      const body = await request.json().catch(() => null);
      const parsed = featureSchema.safeParse(body);
      if (!parsed.success) {
        return NextResponse.json(
          { success: false, error: parsed.error.issues[0]?.message || 'Invalid payload' },
          { status: 400 }
        );
      }

      const { sessionId, productId, hostNote } = parsed.data;
      const nowIso = new Date().toISOString();

      // Deactivate any currently featured product in this session
      await supabaseAdmin
        .from('live_featured_products')
        .update({ is_active: false, unfeatured_at: nowIso })
        .eq('session_id', sessionId)
        .eq('is_active', true);

      // Insert new active featured product row (triggers Supabase Realtime for all viewers)
      const { data: inserted, error } = await supabaseAdmin
        .from('live_featured_products')
        .insert({
          session_id: sessionId,
          product_id: productId,
          is_active: true,
          host_note: hostNote || null,
          featured_at: nowIso,
        })
        .select('id, session_id, product_id, host_note, featured_at')
        .single();

      if (error || !inserted) {
        logger.error('Failed to feature product', error);
        return NextResponse.json(
          { success: false, error: 'Failed to feature product' },
          { status: 500 }
        );
      }

      const featuredProduct = await resolveLiveFeaturedProduct(inserted);
      return NextResponse.json({ success: true, featuredProduct });
    } catch (err) {
      logger.error('POST /api/admin/live/featured error', err);
      return NextResponse.json(
        { success: false, error: 'Internal server error' },
        { status: 500 }
      );
    }
  });
}

export async function DELETE(request: NextRequest) {
  return withAdminAuth(request, async () => {
    try {
      const sessionId = new URL(request.url).searchParams.get('sessionId');
      if (!sessionId) {
        return NextResponse.json(
          { success: false, error: 'Missing sessionId' },
          { status: 400 }
        );
      }

      await supabaseAdmin
        .from('live_featured_products')
        .update({ is_active: false, unfeatured_at: new Date().toISOString() })
        .eq('session_id', sessionId)
        .eq('is_active', true);

      return NextResponse.json({ success: true });
    } catch (err) {
      logger.error('DELETE /api/admin/live/featured error', err);
      return NextResponse.json(
        { success: false, error: 'Internal server error' },
        { status: 500 }
      );
    }
  });
}
