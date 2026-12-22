-- Run only if you already created econt_cod_payout_settings without RLS.

ALTER TABLE public.econt_cod_payout_settings ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.econt_cod_payout_settings FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.econt_cod_payout_settings TO service_role;