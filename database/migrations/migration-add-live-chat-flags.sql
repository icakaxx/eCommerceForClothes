-- Add automatic moderation flag columns for part-of-word profanity alerts in live chat
ALTER TABLE public.live_chat_messages
  ADD COLUMN IF NOT EXISTS is_flagged boolean NOT NULL DEFAULT false;

ALTER TABLE public.live_chat_messages
  ADD COLUMN IF NOT EXISTS flag_reason text;

CREATE INDEX IF NOT EXISTS idx_live_chat_messages_session_flagged
  ON public.live_chat_messages (session_id)
  WHERE is_flagged = true AND is_moderated = false;
