import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase';
import { logger } from '@/lib/logger';
import { apiErrorResponse } from '@/lib/api-error';
import { filterOutSuperPromoProductTypes } from '@/lib/excluded-product-types';


// GET - Fetch all product types with counts
// First tries to use PostgreSQL function with LEFT OUTER JOINs and GROUP BY (if exists)
// Falls back to optimized batch queries if function doesn't exist
export async function GET(request: NextRequest) {
  try {
    const supabase = createServerClient();
    const { searchParams } = new URL(request.url);
    const rfproducttypeid = searchParams.get('rfproducttypeid');

    
    // Try to use PostgreSQL function with LEFT OUTER JOINs and GROUP BY
    try {
      const { data: rpcData, error: rpcError } = await supabase.rpc('get_product_types_with_counts', {
        p_rfproducttypeid: rfproducttypeid ? parseInt(rfproducttypeid) : null
      });

      if (!rpcError && rpcData) {
        const rpcRows = filterOutSuperPromoProductTypes(
          (rpcData as any[]).map((item: any) => ({
            producttypeid: item.producttypeid,
            name: item.name,
            parent_producttypeid: item.parent_producttypeid || null,
          }))
        );
        const allowedIds = new Set(rpcRows.map((r) => r.producttypeid));
        const parentById = new Map(rpcRows.map((r) => [r.producttypeid, r.parent_producttypeid]));

        // Transform the data to match expected format
        const productTypesWithCounts = (rpcData as any[])
          .filter((item: any) => allowedIds.has(item.producttypeid))
          .map((item: any) => ({
          producttypeid: item.producttypeid,
          name: item.name,
          code: item.code || '',
          rfproducttypeid: item.rfproducttypeid,
          parent_producttypeid: parentById.get(item.producttypeid) ?? null,
          createdat: item.createdat,
          updatedat: item.updatedat,
          propertiesCount: item.propertiescount || 0,
          productsCount: item.productscount || 0
        }));

        const productTypeIds = productTypesWithCounts.map((pt: any) => pt.producttypeid);
        const { data: propertyLinks } = await supabase
          .from('product_type_properties')
          .select(`
            producttypeid,
            properties (
              propertyid,
              name
            )
          `)
          .in('producttypeid', productTypeIds);

        const propertiesMap: Record<string, Array<{ propertyid: string; name: string }>> = {};
        (propertyLinks || []).forEach((link: any) => {
          if (!propertiesMap[link.producttypeid]) {
            propertiesMap[link.producttypeid] = [];
          }
          if (link.properties?.propertyid && link.properties?.name) {
            propertiesMap[link.producttypeid].push({
              propertyid: link.properties.propertyid,
              name: link.properties.name
            });
          }
        });

        // Build hierarchical structure for RPC path too
        const productTypesWithProperties = productTypesWithCounts.map((pt: any) => ({
          ...pt,
          properties: propertiesMap[pt.producttypeid] || []
        }));

        // Build parent-child relationships
        const productTypesMap = new Map<string, any>();
        productTypesWithProperties.forEach((pt: any) => {
          productTypesMap.set(pt.producttypeid, { ...pt, children: [] });
        });

        const rootProductTypes: any[] = [];
        productTypesWithProperties.forEach((pt: any) => {
          const productType = productTypesMap.get(pt.producttypeid);
          if (pt.parent_producttypeid) {
            const parent = productTypesMap.get(pt.parent_producttypeid);
            if (parent) {
              parent.children = parent.children || [];
              parent.children.push(productType);
            } else {
              rootProductTypes.push(productType);
            }
          } else {
            rootProductTypes.push(productType);
          }
        });

        // Mark leaf categories
        const markLeaves = (types: any[]) => {
          types.forEach((pt: any) => {
            pt.isLeaf = !pt.children || pt.children.length === 0;
            if (pt.children && pt.children.length > 0) {
              markLeaves(pt.children);
            }
          });
        };
        markLeaves(rootProductTypes);

        const flattened = productTypesWithProperties.map((pt: any) => {
          const withChildren = productTypesMap.get(pt.producttypeid);
          return {
            ...pt,
            children: withChildren?.children || [],
            isLeaf: withChildren?.isLeaf ?? (!withChildren?.children || withChildren.children.length === 0)
          };
        });

        return NextResponse.json({
          success: true,
          productTypes: flattened,
          hierarchy: rootProductTypes
        });
      }
    } catch (rpcErr) {
      // Function doesn't exist, fall through to batch query approach
    }

    // Fallback: Use optimized batch queries (much better than N+1 queries)
    let query = supabase
      .from('product_types')
      .select('*');

    // Filter by rfproducttypeid if provided
    if (rfproducttypeid) {
    }

    const { data: productTypes, error } = await query
      .order('name', { ascending: true });

    if (error) {
      logger.error('Error fetching product types:', error);
      return apiErrorResponse({ code: 'INTERNAL_ERROR', status: 500, error: error });
    }

    const visibleProductTypes = filterOutSuperPromoProductTypes(productTypes);

    if (!visibleProductTypes || visibleProductTypes.length === 0) {
      return NextResponse.json({
        success: true,
        productTypes: []
      });
    }

    // Get all product type IDs
    const productTypeIds = visibleProductTypes.map((pt: any) => pt.producttypeid);

    // Batch fetch all property counts in one query
    const { data: propertiesData, error: propertiesError } = await supabase
      .from('product_type_properties')
      .select('producttypeid')
      .in('producttypeid', productTypeIds);

    const { data: propertyLinks } = await supabase
      .from('product_type_properties')
      .select(`
        producttypeid,
        properties (
          propertyid,
          name
        )
      `)
      .in('producttypeid', productTypeIds);

    // Batch fetch all product counts in one query (excluding deleted)
    const { data: productsData, error: productsError } = await supabase
      .from('products')
      .select('producttypeid')
      .in('producttypeid', productTypeIds)
      .eq('isdeleted', false);

    if (propertiesError) {
      logger.error('Error fetching property counts:', propertiesError);
    }

    if (productsError) {
      logger.error('Error fetching product counts:', productsError);
    }

    // Count occurrences for each product type
    const propertiesCountMap: Record<string, number> = {};
    const productsCountMap: Record<string, number> = {};

    // Initialize all counts to 0
    productTypeIds.forEach((id: string) => {
      propertiesCountMap[id] = 0;
      productsCountMap[id] = 0;
    });

    // Count properties
    (propertiesData || []).forEach((item: any) => {
      const id = item.producttypeid;
      propertiesCountMap[id] = (propertiesCountMap[id] || 0) + 1;
    });

    // Count products
    (productsData || []).forEach((item: any) => {
      const id = item.producttypeid;
      productsCountMap[id] = (productsCountMap[id] || 0) + 1;
    });

    // Combine results
    const productTypesWithCounts = visibleProductTypes.map((pt: any) => ({
      ...pt,
      propertiesCount: propertiesCountMap[pt.producttypeid] || 0,
      productsCount: productsCountMap[pt.producttypeid] || 0
    }));

    const propertiesMap: Record<string, Array<{ propertyid: string; name: string }>> = {};
    (propertyLinks || []).forEach((link: any) => {
      if (!propertiesMap[link.producttypeid]) {
        propertiesMap[link.producttypeid] = [];
      }
      if (link.properties?.propertyid && link.properties?.name) {
        propertiesMap[link.producttypeid].push({
          propertyid: link.properties.propertyid,
          name: link.properties.name
        });
      }
    });

    // Build hierarchical structure
    const productTypesWithProperties = productTypesWithCounts.map((pt: any) => ({
      ...pt,
      properties: propertiesMap[pt.producttypeid] || []
    }));

    // Build parent-child relationships
    const productTypesMap = new Map<string, any>();
    productTypesWithProperties.forEach((pt: any) => {
      productTypesMap.set(pt.producttypeid, { ...pt, children: [] });
    });

    // Build tree structure
    const rootProductTypes: any[] = [];
    productTypesWithProperties.forEach((pt: any) => {
      const productType = productTypesMap.get(pt.producttypeid);
      if (pt.parent_producttypeid) {
        const parent = productTypesMap.get(pt.parent_producttypeid);
        if (parent) {
          parent.children = parent.children || [];
          parent.children.push(productType);
        } else {
          // Parent not found, treat as root
          rootProductTypes.push(productType);
        }
      } else {
        rootProductTypes.push(productType);
      }
    });

    // Mark leaf categories (categories with no children)
    const markLeaves = (types: any[]) => {
      types.forEach((pt: any) => {
        pt.isLeaf = !pt.children || pt.children.length === 0;
        if (pt.children && pt.children.length > 0) {
          markLeaves(pt.children);
        }
      });
    };
    markLeaves(rootProductTypes);

    // Flatten for backward compatibility (but include hierarchy info)
    const flattened = productTypesWithProperties.map((pt: any) => {
      const withChildren = productTypesMap.get(pt.producttypeid);
      return {
        ...pt,
        children: withChildren?.children || [],
        isLeaf: withChildren?.isLeaf ?? (!withChildren?.children || withChildren.children.length === 0)
      };
    });

    return NextResponse.json({
      success: true,
      productTypes: flattened,
      hierarchy: rootProductTypes // Also return tree structure
    });

  } catch (error) {
    logger.error('Failed to fetch product types:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}

// POST - Create new product type
export async function POST(request: NextRequest) {
  try {
    const supabase = createServerClient();
    const body = await request.json();

    const { name, rfproducttypeid, parent_producttypeid } = body;

    if (!name) {
      return NextResponse.json(
        { error: 'Missing required field: name' },
        { status: 400 }
      );
    }

    // Validate parent_producttypeid if provided
    if (parent_producttypeid) {
      // Check if parent exists
      const { data: parent, error: parentError } = await supabase
        .from('product_types')
        .select('producttypeid, parent_producttypeid')
        .eq('producttypeid', parent_producttypeid)
        .single();

      if (parentError || !parent) {
        return NextResponse.json(
          { error: 'Parent category not found' },
          { status: 400 }
        );
      }

      // Check depth: if parent has a parent, we're at max depth (3 levels)
      if (parent.parent_producttypeid) {
        return NextResponse.json(
          { error: 'Maximum hierarchy depth of 3 levels reached. Cannot add subcategory to a subcategory.' },
          { status: 400 }
        );
      }

      // Check if parent has products - if so, it cannot have children
      const { data: parentProducts, error: productsError } = await supabase
        .from('products')
        .select('productid')
        .eq('producttypeid', parent_producttypeid)
        .eq('isdeleted', false)
        .limit(1);

      if (productsError) {
        logger.error('Error checking parent products:', productsError);
      } else if (parentProducts && parentProducts.length > 0) {
        return NextResponse.json(
          { error: 'Parent category has products. Categories with products cannot have child categories.' },
          { status: 400 }
        );
      }
    }

    const insertData: any = {
      name,
      updatedat: new Date().toISOString()
    };

    if (parent_producttypeid) {
      insertData.parent_producttypeid = parent_producttypeid;
    }

    const { data: productType, error } = await supabase
      .from('product_types')
      .insert(insertData)
      .select()
      .single();

    if (error) {
      logger.error('Error creating product type:', error);
      return apiErrorResponse({ code: 'INTERNAL_ERROR', status: 500, error: error });
    }

    return NextResponse.json({
      success: true,
      productType
    });

  } catch (error) {
    logger.error('Failed to create product type:', error);
    return apiErrorResponse({ code: 'INTERNAL_ERROR', status: 500, error });
  }
}




