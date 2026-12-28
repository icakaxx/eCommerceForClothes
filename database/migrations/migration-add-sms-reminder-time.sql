-- Configurable dwell reminder send time (Europe/Sofia), default 10:00
ALTER TABLE public.sms_settings
  ADD COLUMN IF NOT EXISTS reminder_time time NOT NULL DEFAULT '10:00';