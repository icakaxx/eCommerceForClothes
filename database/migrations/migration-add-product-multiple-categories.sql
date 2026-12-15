-- Allow one product to appear in multiple leaf categories.
-- products.producttypeid remains the primary category used for variant properties.

CREATE TABLE IF NOT EXISTS public.product_product_types (
  productid uuid NOT NULL REFERENCES public.products(productid) ON DELETE CASCADE,
  producttypeid uuid NOT NULL REFERENCES public.product_types(producttypeid) ON DELETE CASCADE,
  is_primary boolean NOT NULL DEFAULT false,
  createdat timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (productid, producttypeid)
);

CREATE INDEX IF NOT EXISTS idx_product_product_types_category
  ON public.product_product_types(producttypeid, productid);

CREATE UNIQUE INDEX IF NOT EXISTS idx_product_product_types_one_primary
  ON public.product_product_types(productid)
  WHERE is_primary = true;

INSERT INTO public.product_product_types(productid, producttypeid, is_primary)
SELECT productid, producttypeid, true
FROM public.products
WHERE producttypeid IS NOT NULL
ON CONFLICT (productid, producttypeid)
DO UPDATE SET is_primary = EXCLUDED.is_primary;

GRANT SELECT ON public.product_product_types TO anon, authenticated;
GRANT ALL ON public.product_product_types TO service_role;
