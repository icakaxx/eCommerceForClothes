-- Previous Econt AWB numbers when admin creates a replacement label on the same shipment row.

ALTER TABLE public.econt_shipments
  ADD COLUMN IF NOT EXISTS previous_shipment_numbers text[] NOT NULL DEFAULT '{}';

COMMENT ON COLUMN public.econt_shipments.previous_shipment_numbers IS
  'Older shipment_number values replaced via admin reissue (new label on same order shipment row)';