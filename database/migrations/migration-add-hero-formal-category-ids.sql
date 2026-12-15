-- Optional category links for /hero/formal: show all storefront products in these categories
-- in addition to manually picked hero_formal_productids.

ALTER TABLE public.store_settings
  ADD COLUMN IF NOT EXISTS hero_formal_producttypeids uuid[] DEFAULT '{}';

COMMENT ON COLUMN public.store_settings.hero_formal_producttypeids IS
  'Leaf product_types IDs; products in these categories also appear on /hero/formal';