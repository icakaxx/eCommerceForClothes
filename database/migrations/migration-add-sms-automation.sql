-- SMS automation (outbox, cycles, templates, settings). Service role only.

CREATE TABLE IF NOT EXISTS public.sms_settings (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  master_enabled boolean NOT NULL DEFAULT false,
  test_mode boolean NOT NULL DEFAULT true,
  test_send_enabled boolean NOT NULL DEFAULT true,
  template_accepted_enabled boolean NOT NULL DEFAULT true,
  template_arrived_enabled boolean NOT NULL DEFAULT true,
  template_dwell_1_enabled boolean NOT NULL DEFAULT true,
  template_dwell_2_enabled boolean NOT NULL DEFAULT true,
  template_dwell_3_enabled boolean NOT NULL DEFAULT true,
  daily_report_enabled boolean NOT NULL DEFAULT true,
  send_window_start time NOT NULL DEFAULT '09:00',
  send_window_end time NOT NULL DEFAULT '20:00',
  daily_sms_limit integer NOT NULL DEFAULT 500,
  activation_watermark timestamptz,
  daily_report_time time NOT NULL DEFAULT '19:00',
  reminder_time time NOT NULL DEFAULT '10:00',
  holiday_dates jsonb NOT NULL DEFAULT '[]'::jsonb,
  admin_report_phones jsonb NOT NULL DEFAULT '["+359879119936","+359879191128"]'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.sms_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.sms_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  template_type text NOT NULL UNIQUE,
  body text NOT NULL,
  enabled boolean NOT NULL DEFAULT true,
  version integer NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.sms_recipient_cycles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  econt_shipment_id uuid NOT NULL REFERENCES public.econt_shipments(id) ON DELETE CASCADE,
  order_id text REFERENCES public.orders(orderid) ON DELETE SET NULL,
  shipment_number text,
  cycle_revision integer NOT NULL DEFAULT 1,
  status text NOT NULL DEFAULT 'active',
  phone_e164 text,
  office_name text,
  reminders_paused_until timestamptz,
  pause_reason text,
  started_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  superseded_by uuid REFERENCES public.sms_recipient_cycles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_sms_cycles_shipment ON public.sms_recipient_cycles(econt_shipment_id, status);
CREATE UNIQUE INDEX IF NOT EXISTS idx_sms_cycles_active_shipment
  ON public.sms_recipient_cycles(econt_shipment_id) WHERE status = 'active';

CREATE TABLE IF NOT EXISTS public.sms_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dedup_key text NOT NULL UNIQUE,
  recipient_cycle_id uuid REFERENCES public.sms_recipient_cycles(id) ON DELETE SET NULL,
  econt_shipment_id uuid REFERENCES public.econt_shipments(id) ON DELETE SET NULL,
  order_id text,
  shipment_number text,
  event_type text NOT NULL,
  mode text NOT NULL DEFAULT 'production',
  phone_e164 text NOT NULL,
  rendered_body text NOT NULL,
  template_type text,
  template_version integer,
  context_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'queued',
  provider_state text,
  gateway_message_id text,
  provider_error text,
  estimated_segments integer,
  configured_sim_number integer NOT NULL DEFAULT 2,
  scheduled_at timestamptz NOT NULL DEFAULT now(),
  expiry_at timestamptz,
  submitted_at timestamptz,
  sent_at timestamptz,
  delivered_at timestamptz,
  last_checked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_sms_messages_status_scheduled ON public.sms_messages(status, scheduled_at);
CREATE INDEX IF NOT EXISTS idx_sms_messages_shipment ON public.sms_messages(econt_shipment_id, event_type);
CREATE INDEX IF NOT EXISTS idx_sms_messages_created ON public.sms_messages(created_at DESC);

CREATE TABLE IF NOT EXISTS public.sms_status_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id uuid NOT NULL REFERENCES public.sms_messages(id) ON DELETE CASCADE,
  source text NOT NULL,
  provider_state text,
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  observed_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_sms_status_history_msg ON public.sms_status_history(message_id, observed_at DESC);

CREATE TABLE IF NOT EXISTS public.sms_daily_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  report_date date NOT NULL,
  report_type text NOT NULL DEFAULT 'admin_daily',
  recipient_phone text NOT NULL,
  dedup_key text NOT NULL UNIQUE,
  metrics jsonb NOT NULL DEFAULT '{}'::jsonb,
  rendered_body text,
  sms_message_id uuid REFERENCES public.sms_messages(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_sms_daily_report_date_phone
  ON public.sms_daily_reports(report_date, recipient_phone, report_type);

ALTER TABLE public.sms_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sms_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sms_recipient_cycles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sms_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sms_status_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sms_daily_reports ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.sms_settings FROM anon, authenticated;
REVOKE ALL ON public.sms_templates FROM anon, authenticated;
REVOKE ALL ON public.sms_recipient_cycles FROM anon, authenticated;
REVOKE ALL ON public.sms_messages FROM anon, authenticated;
REVOKE ALL ON public.sms_status_history FROM anon, authenticated;
REVOKE ALL ON public.sms_daily_reports FROM anon, authenticated;

GRANT ALL ON public.sms_settings TO service_role;
GRANT ALL ON public.sms_templates TO service_role;
GRANT ALL ON public.sms_recipient_cycles TO service_role;
GRANT ALL ON public.sms_messages TO service_role;
GRANT ALL ON public.sms_status_history TO service_role;
GRANT ALL ON public.sms_daily_reports TO service_role;