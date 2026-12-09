-- Modabox LIVE Shopping Platform Schema Migration
-- Reuses existing public.products, public.product_variants, public.orders,
-- public.users (storefront customers), and public.profiles (Supabase Auth admins).

-- 1. Live Broadcast Sessions
CREATE TABLE IF NOT EXISTS public.live_sessions (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  title text NOT NULL,
  description text,
  status text NOT NULL DEFAULT 'scheduled'
    CHECK (status IN ('scheduled', 'live', 'ended')),
  stream_path text NOT NULL DEFAULT 'modabox-live',
  playback_configuration jsonb NOT NULL DEFAULT '{}'::jsonb,
  chat_enabled boolean NOT NULL DEFAULT true,
  scheduled_at timestamp with time zone,
  started_at timestamp with time zone,
  ended_at timestamp with time zone,
  peak_viewers integer NOT NULL DEFAULT 0 CHECK (peak_viewers >= 0),
  total_views integer NOT NULL DEFAULT 0 CHECK (total_views >= 0),
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT live_sessions_pkey PRIMARY KEY (id)
);

CREATE INDEX IF NOT EXISTS idx_live_sessions_status_scheduled
  ON public.live_sessions (status, scheduled_at DESC, created_at DESC);

-- 2. Stream Publishing Credentials (server-side / admin only — zero public RLS access)
CREATE TABLE IF NOT EXISTS public.live_stream_credentials (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  stream_path text NOT NULL UNIQUE,
  key_hash text NOT NULL,
  key_prefix text NOT NULL,
  encrypted_key text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  last_published_at timestamp with time zone,
  rotated_at timestamp with time zone NOT NULL DEFAULT now(),
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT live_stream_credentials_pkey PRIMARY KEY (id)
);

-- 3. Featured Products per Live Session
CREATE TABLE IF NOT EXISTS public.live_featured_products (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES public.live_sessions(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES public.products(productid) ON DELETE CASCADE,
  is_active boolean NOT NULL DEFAULT false,
  host_note text,
  sort_order integer NOT NULL DEFAULT 0,
  featured_at timestamp with time zone NOT NULL DEFAULT now(),
  unfeatured_at timestamp with time zone,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT live_featured_products_pkey PRIMARY KEY (id)
);

CREATE INDEX IF NOT EXISTS idx_live_featured_products_session
  ON public.live_featured_products (session_id, is_active, featured_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_live_featured_one_active_per_session
  ON public.live_featured_products (session_id)
  WHERE is_active = true;

-- 4. Real-Time Chat Messages
CREATE TABLE IF NOT EXISTS public.live_chat_messages (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES public.live_sessions(id) ON DELETE CASCADE,
  user_id uuid REFERENCES public.users(userid) ON DELETE SET NULL,
  viewer_key text NOT NULL,
  display_name text NOT NULL CHECK (char_length(display_name) BETWEEN 1 AND 40),
  message text NOT NULL CHECK (char_length(message) BETWEEN 1 AND 300),
  is_host boolean NOT NULL DEFAULT false,
  is_pinned boolean NOT NULL DEFAULT false,
  is_moderated boolean NOT NULL DEFAULT false,
  moderated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT live_chat_messages_pkey PRIMARY KEY (id)
);

CREATE INDEX IF NOT EXISTS idx_live_chat_messages_session_created
  ON public.live_chat_messages (session_id, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_live_chat_messages_session_pinned
  ON public.live_chat_messages (session_id)
  WHERE is_pinned = true AND is_moderated = false;

-- 5. Temporary / Session Chat Restrictions (server-side / admin only)
CREATE TABLE IF NOT EXISTS public.live_chat_restrictions (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  session_id uuid REFERENCES public.live_sessions(id) ON DELETE CASCADE,
  viewer_key text NOT NULL,
  user_id uuid REFERENCES public.users(userid) ON DELETE SET NULL,
  display_name text,
  reason text,
  expires_at timestamp with time zone,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT live_chat_restrictions_pkey PRIMARY KEY (id)
);

CREATE INDEX IF NOT EXISTS idx_live_chat_restrictions_viewer
  ON public.live_chat_restrictions (viewer_key, session_id);

-- 6. High-Value Viewer & Funnel Analytics Events (no raw heartbeat spam)
CREATE TABLE IF NOT EXISTS public.live_viewer_events (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES public.live_sessions(id) ON DELETE CASCADE,
  anonymous_viewer_id text NOT NULL,
  event_type text NOT NULL CHECK (
    event_type IN (
      'join',
      'leave',
      'product_click',
      'add_to_cart',
      'checkout_start',
      'order_completed'
    )
  ),
  product_id uuid REFERENCES public.products(productid) ON DELETE SET NULL,
  order_id text REFERENCES public.orders(orderid) ON DELETE SET NULL,
  revenue_amount numeric,
  duration_seconds integer CHECK (duration_seconds IS NULL OR duration_seconds >= 0),
  utm_source text,
  utm_medium text,
  utm_campaign text,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT live_viewer_events_pkey PRIMARY KEY (id)
);

CREATE INDEX IF NOT EXISTS idx_live_viewer_events_session_type
  ON public.live_viewer_events (session_id, event_type, created_at DESC);

-- 7. Opt-In Broadcast Notifications (Web Push VAPID + Email Reminders)
CREATE TABLE IF NOT EXISTS public.live_notifications (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES public.users(userid) ON DELETE SET NULL,
  session_id uuid REFERENCES public.live_sessions(id) ON DELETE CASCADE,
  channel text NOT NULL CHECK (channel IN ('web_push', 'email')),
  endpoint text,
  p256dh text,
  auth_secret text,
  email text,
  notification_type text NOT NULL DEFAULT 'all'
    CHECK (notification_type IN ('upcoming', 'live_started', 'all')),
  unsubscribe_token text NOT NULL UNIQUE DEFAULT encode(gen_random_bytes(24), 'hex'),
  is_active boolean NOT NULL DEFAULT true,
  last_notified_at timestamp with time zone,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT live_notifications_pkey PRIMARY KEY (id)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_live_notifications_push_endpoint
  ON public.live_notifications (endpoint)
  WHERE endpoint IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_live_notifications_email_session
  ON public.live_notifications (lower(email), COALESCE(session_id, '00000000-0000-0000-0000-000000000000'::uuid))
  WHERE email IS NOT NULL;

-- 8. Optional Attribution Columns on Existing Orders Table
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS live_session_id uuid REFERENCES public.live_sessions(id) ON DELETE SET NULL;

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS utm_source text;

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS utm_campaign text;

CREATE INDEX IF NOT EXISTS idx_orders_live_session_id
  ON public.orders (live_session_id)
  WHERE live_session_id IS NOT NULL;

-- 9. Row Level Security
ALTER TABLE public.live_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.live_stream_credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.live_featured_products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.live_chat_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.live_chat_restrictions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.live_viewer_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.live_notifications ENABLE ROW LEVEL SECURITY;

-- Public read-only policies for safe storefront live data (all mutations go through Next.js API routes)
DROP POLICY IF EXISTS "Public can read live sessions" ON public.live_sessions;
CREATE POLICY "Public can read live sessions"
  ON public.live_sessions
  FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "Public can read live featured products" ON public.live_featured_products;
CREATE POLICY "Public can read live featured products"
  ON public.live_featured_products
  FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "Public can read live chat messages" ON public.live_chat_messages;
CREATE POLICY "Public can read live chat messages"
  ON public.live_chat_messages
  FOR SELECT
  TO anon, authenticated
  USING (true);

-- Note: live_stream_credentials, live_chat_restrictions, live_viewer_events, and live_notifications
-- intentionally have NO anon/authenticated policies and are strictly accessed via service-role API routes.

-- 10. Enable Supabase Realtime on live tables
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'live_sessions'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.live_sessions;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'live_featured_products'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.live_featured_products;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'live_chat_messages'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.live_chat_messages;
  END IF;
END
$$;
