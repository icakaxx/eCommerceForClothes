export type LiveSessionStatus = 'scheduled' | 'live' | 'ended';

export type StreamingProviderType = 'mediamtx' | 'ovenmediaengine' | 'srs' | 'owncast';

export interface LivePlaybackConfiguration {
  provider?: StreamingProviderType;
  /** Optional custom/demo HLS URL override (e.g., for testing without a live VPS) */
  customHlsUrl?: string | null;
  /** Optional custom WebRTC WHEP URL override */
  customWebRtcUrl?: string | null;
  /** Optional poster image shown before playback starts */
  posterUrl?: string | null;
  /** Optional aspect preference ('landscape' | 'portrait') */
  orientation?: 'landscape' | 'portrait';
}

export interface LivePlaybackUrls {
  provider: StreamingProviderType;
  streamPath: string;
  webrtcWhepUrl: string | null;
  hlsUrl: string | null;
  posterUrl: string | null;
  isDemoMode: boolean;
  orientation: 'landscape' | 'portrait';
}

export interface LiveSession {
  id: string;
  title: string;
  description: string | null;
  status: LiveSessionStatus;
  stream_path: string;
  playback_configuration: LivePlaybackConfiguration;
  chat_enabled: boolean;
  scheduled_at: string | null;
  started_at: string | null;
  ended_at: string | null;
  peak_viewers: number;
  total_views: number;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface LiveFeaturedVariant {
  productvariantid: string;
  sku: string | null;
  price: number;
  originalPrice: number;
  discountPercent: number | null;
  quantity: number;
  trackquantity: boolean;
  isvisible: boolean;
  size: string | null;
  color: string | null;
  propertyValues: Record<string, string>;
  imageUrl: string | null;
}

export interface LiveFeaturedProduct {
  featuredId: string;
  sessionId: string;
  productId: string;
  hostNote: string | null;
  featuredAt: string;
  name: string;
  subtitle: string | null;
  sku: string | null;
  productUrl: string;
  category: 'clothes' | 'shoes' | 'accessories';
  brand: string;
  model: string;
  type: string;
  imageUrl: string;
  images: string[];
  price: number;
  originalPrice: number;
  discountPercent: number | null;
  isSuperPromo: boolean;
  totalStock: number;
  inStock: boolean;
  variants: LiveFeaturedVariant[];
  availableSizes: Array<{
    size: string;
    variantId: string;
    quantity: number;
    inStock: boolean;
    price: number;
    originalPrice: number;
  }>;
}

export interface LiveChatMessage {
  id: string;
  session_id: string;
  user_id: string | null;
  viewer_key: string;
  display_name: string;
  message: string;
  is_host: boolean;
  is_pinned: boolean;
  is_moderated: boolean;
  is_flagged?: boolean;
  flag_reason?: string | null;
  created_at: string;
}

export interface LiveStreamIngestConfig {
  provider: StreamingProviderType;
  streamPath: string;
  rtmpServerUrl: string;
  obsStreamKey: string;
  whipPublishUrl: string;
  rawStreamKey: string;
  keyPrefix: string;
  rotatedAt: string;
  lastPublishedAt: string | null;
  recommendedSettings: {
    resolution: string;
    fps: number;
    videoBitrateKbps: number;
    audioBitrateKbps: number;
    keyframeIntervalSec: number;
    bFrames: number;
  };
}

export type LiveAnalyticsEventType =
  | 'join'
  | 'leave'
  | 'product_click'
  | 'add_to_cart'
  | 'checkout_start'
  | 'order_completed';

export interface LiveAnalyticsSummary {
  sessionId: string | null;
  totalViewers: number;
  uniqueViewers: number;
  peakViewers: number;
  averageDurationSeconds: number;
  chatMessages: number;
  productClicks: number;
  addToCartEvents: number;
  checkoutStarts: number;
  ordersCount: number;
  conversionRatePercent: number;
  revenueEur: number;
  trafficSources: Array<{
    source: string;
    medium: string;
    campaign: string;
    joins: number;
    orders: number;
    revenueEur: number;
  }>;
}
