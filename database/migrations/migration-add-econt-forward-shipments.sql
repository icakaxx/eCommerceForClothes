-- Forward (препрати) uncollected Econt parcels — Phase 1+ schema

ALTER TABLE public.econt_shipments
  ADD COLUMN IF NOT EXISTS internal_forward_status text NOT NULL DEFAULT 'pending_contact',
  ADD COLUMN IF NOT EXISTS office_dwell_started_at timestamptz,
  ADD COLUMN IF NOT EXISTS office_dwell_office_name text,
  ADD COLUMN IF NOT EXISTS active_forward_operation_id uuid,
  ADD COLUMN IF NOT EXISTS forward_manual_order_id text REFERENCES public.orders(orderid) ON DELETE SET NULL;

COMMENT ON COLUMN public.econt_shipments.internal_forward_status IS
  'Internal forward workflow: pending_contact, no_answer, will_collect, refused, ready_for_forwarding, forwarding_in_progress, forwarded, forwarding_failed, requires_manual_review';

CREATE INDEX IF NOT EXISTS idx_econt_shipments_internal_forward_status
  ON public.econt_shipments(internal_forward_status);

CREATE INDEX IF NOT EXISTS idx_econt_shipments_office_dwell
  ON public.econt_shipments(office_dwell_started_at)
  WHERE office_dwell_started_at IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.econt_forward_contact_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shipment_id uuid NOT NULL REFERENCES public.econt_shipments(id) ON DELETE CASCADE,
  contacted_at timestamptz NOT NULL DEFAULT now(),
  admin_id text,
  outcome text NOT NULL,
  note text,
  callback_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_econt_forward_contacts_shipment
  ON public.econt_forward_contact_logs(shipment_id, contacted_at DESC);

CREATE TABLE IF NOT EXISTS public.econt_shipment_forward_operations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_shipment_id uuid NOT NULL REFERENCES public.econt_shipments(id) ON DELETE CASCADE,
  source_order_id text REFERENCES public.orders(orderid) ON DELETE SET NULL,
  target_order_id text REFERENCES public.orders(orderid) ON DELETE SET NULL,
  internal_status text NOT NULL DEFAULT 'draft',
  mode text NOT NULL DEFAULT 'new_customer',
  receiver_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  delivery_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  source_cod_amount numeric(12,2),
  target_order_amount numeric(12,2),
  total_shipping_amount numeric(12,2),
  suggested_deduction_amount numeric(12,2),
  suggested_cod_amount numeric(12,2),
  final_cod_amount numeric(12,2),
  cod_manually_overridden boolean NOT NULL DEFAULT false,
  shipping_quote_source text,
  new_shipment_number text,
  econt_payload jsonb,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_econt_forward_ops_shipment
  ON public.econt_shipment_forward_operations(source_shipment_id);