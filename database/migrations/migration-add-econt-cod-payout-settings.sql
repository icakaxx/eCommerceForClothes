-- Singleton settings for how Econt pays out cash-on-delivery (наложен платеж).

CREATE TABLE IF NOT EXISTS public.econt_cod_payout_settings (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  method text NOT NULL DEFAULT 'bank' CHECK (method IN ('bank', 'office')),
  iban text NOT NULL DEFAULT 'BG29ECFE40141036021600',
  bic text NOT NULL DEFAULT 'ECFEBG22',
  bank_currency text NOT NULL DEFAULT 'EUR' CHECK (bank_currency IN ('EUR', 'RON')),
  pay_days integer[] NOT NULL DEFAULT '{1}',
  office_code text,
  office_name text,
  city_id integer,
  city_name text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.econt_cod_payout_settings (id, method)
VALUES (1, 'bank')
ON CONFLICT (id) DO NOTHING;

COMMENT ON TABLE public.econt_cod_payout_settings IS 'How collected COD is paid to the merchant (bank IBAN vs Econt office cash).';

-- Admin-only: app reads/writes via supabaseAdmin (service_role). Block anon/authenticated clients.
ALTER TABLE public.econt_cod_payout_settings ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.econt_cod_payout_settings FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.econt_cod_payout_settings TO service_role;