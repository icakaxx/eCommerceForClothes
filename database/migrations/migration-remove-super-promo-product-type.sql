-- Removes the legacy SUPER PROMO row from product_types (not the super_promo_items promo table).
-- Run in Supabase SQL editor after deploying the app filter.

DELETE FROM product_product_types
WHERE producttypeid IN (
  SELECT producttypeid FROM product_types
  WHERE lower(regexp_replace(trim(name), '[\s_-]+', ' ', 'g')) IN ('super promo', 'superpromo')
);

UPDATE products
SET producttypeid = NULL
WHERE producttypeid IN (
  SELECT producttypeid FROM product_types
  WHERE lower(regexp_replace(trim(name), '[\s_-]+', ' ', 'g')) IN ('super promo', 'superpromo')
);

DELETE FROM product_types
WHERE lower(regexp_replace(trim(name), '[\s_-]+', ' ', 'g')) IN ('super promo', 'superpromo');