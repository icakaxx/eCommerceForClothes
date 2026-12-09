'use client';

import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  Volume2,
  VolumeX,
  Maximize2,
  Minimize2,
  RefreshCw,
  Radio,
  WifiOff,
  Loader2,
  Calendar,
} from 'lucide-react';
import type { LivePlaybackUrls, LiveSessionStatus } from '@/lib/live/types';

export type PlayerConnectionState =
  | 'idle'
  | 'connecting_webrtc'
  | 'playing_webrtc'
  | 'connecting_hls'
  | 'playing_hls'
  | 'reconnecting'
  | 'offline'
  | 'error';

interface LiveVideoPlayerProps {
  playback: LivePlaybackUrls | null;
  sessionStatus: LiveSessionStatus | null;
  sessionTitle?: string;
  scheduledAt?: string | null;
  language?: 'bg' | 'en';
  compact?: boolean;
  /** On mobile (< lg), fills 100dvh edge-to-edge by default like eBay / TikTok LIVE */
  mobileFullScreen?: boolean;
  overlay?: React.ReactNode;
  onStatusChange?: (status: PlayerConnectionState) => void;
}

function formatCountdown(targetIso: string, language: 'bg' | 'en'): string {
  const diffMs = new Date(targetIso).getTime() - Date.now();
  if (diffMs <= 0) {
    return language === 'bg' ? 'Започва всеки момент' : 'Starting momentarily';
  }
  const totalSec = Math.floor(diffMs / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;

  if (days > 0) {
    return language === 'bg'
      ? `${days}д ${hours}ч ${mins}м`
      : `${days}d ${hours}h ${mins}m`;
  }
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export default function LiveVideoPlayer({
  playback,
  sessionStatus,
  sessionTitle,
  scheduledAt,
  language = 'bg',
  compact = false,
  mobileFullScreen = false,
  overlay,
  onStatusChange,
}: LiveVideoPlayerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const hlsRef = useRef<any>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const frameWatchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryCountRef = useRef(0);

  const [state, setState] = useState<PlayerConnectionState>('idle');
  const [isMuted, setIsMuted] = useState(true);
  const [isNativeFullscreen, setIsNativeFullscreen] = useState(false);
  const [isCssFullscreen, setIsCssFullscreen] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [countdown, setCountdown] = useState<string>('');
  const [reloadNonce, setReloadNonce] = useState(0);

  const updateState = useCallback(
    (next: PlayerConnectionState) => {
      setState(next);
      onStatusChange?.(next);
    },
    [onStatusChange]
  );

  const cleanupMedia = useCallback(() => {
    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (frameWatchdogRef.current) {
      clearTimeout(frameWatchdogRef.current);
      frameWatchdogRef.current = null;
    }
    if (pcRef.current) {
      try {
        pcRef.current.ontrack = null;
        pcRef.current.onconnectionstatechange = null;
        pcRef.current.close();
      } catch {
        // ignore close errors
      }
      pcRef.current = null;
    }
    if (hlsRef.current) {
      try {
        hlsRef.current.destroy();
      } catch {
        // ignore destroy errors
      }
      hlsRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
      videoRef.current.removeAttribute('src');
      videoRef.current.load();
    }
  }, []);

  // Countdown tick for scheduled broadcasts
  useEffect(() => {
    if (sessionStatus !== 'scheduled' || !scheduledAt) {
      setCountdown('');
      return;
    }
    setCountdown(formatCountdown(scheduledAt, language));
    const interval = setInterval(() => {
      setCountdown(formatCountdown(scheduledAt, language));
    }, 1000);
    return () => clearInterval(interval);
  }, [sessionStatus, scheduledAt, language]);

  // Track native fullscreen state
  useEffect(() => {
    const onFsChange = () => {
      setIsNativeFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Lock body scroll while in CSS fullscreen mode
  useEffect(() => {
    if (!isCssFullscreen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [isCssFullscreen]);

  const isFullscreen = isNativeFullscreen || isCssFullscreen;

  // Start WebRTC WHEP -> HLS fallback playback when session is LIVE
  useEffect(() => {
    let cancelled = false;

    if (sessionStatus !== 'live' || !playback) {
      cleanupMedia();
      updateState('offline');
      setErrorMessage(null);
      return;
    }

    const scheduleReconnect = () => {
      if (cancelled) return;
      retryCountRef.current += 1;
      const delayMs = Math.min(15_000, 2000 * Math.pow(1.5, Math.min(retryCountRef.current, 5)));
      updateState('reconnecting');
      reconnectTimerRef.current = setTimeout(() => {
        if (!cancelled) {
          setReloadNonce((n) => n + 1);
        }
      }, delayMs);
    };

    const startHls = async (hlsUrl: string) => {
      if (cancelled || !videoRef.current) return;

      // Always clear any prior WebRTC PeerConnection & srcObject so MSE/HLS can render
      if (frameWatchdogRef.current) {
        clearTimeout(frameWatchdogRef.current);
        frameWatchdogRef.current = null;
      }
      if (pcRef.current) {
        try {
          pcRef.current.ontrack = null;
          pcRef.current.onconnectionstatechange = null;
          pcRef.current.close();
        } catch {}
        pcRef.current = null;
      }
      if (hlsRef.current) {
        try {
          hlsRef.current.destroy();
        } catch {}
        hlsRef.current = null;
      }

      const video = videoRef.current;
      video.srcObject = null;
      video.removeAttribute('src');
      video.load();

      updateState('connecting_hls');
      setErrorMessage(null);

      // Native Safari / iOS HLS support
      if (video.canPlayType('application/vnd.apple.mpegurl')) {
        video.src = hlsUrl;
        video.muted = isMuted;
        try {
          await video.play();
          if (!cancelled) {
            retryCountRef.current = 0;
            updateState('playing_hls');
          }
        } catch {
          if (!cancelled) {
            updateState('playing_hls');
          }
        }
        video.onerror = () => {
          if (!cancelled) {
            setErrorMessage(
              language === 'bg'
                ? 'Изчакване на видео сигнал от студиото...'
                : 'Waiting for video signal from the studio...'
            );
            scheduleReconnect();
          }
        };
        return;
      }

      // hls.js for Chrome, Firefox, Edge
      try {
        const HlsModule = await import('hls.js');
        const Hls = HlsModule.default;
        if (cancelled) return;

        if (!Hls.isSupported()) {
          updateState('error');
          setErrorMessage(
            language === 'bg'
              ? 'Браузърът не поддържа HLS възпроизвеждане.'
              : 'Your browser does not support HLS playback.'
          );
          return;
        }

        const hls = new Hls({
          lowLatencyMode: true,
          liveSyncDurationCount: 2,
          backBufferLength: 30,
          maxLiveSyncPlaybackRate: 1.5,
          enableWorker: true,
        });
        hlsRef.current = hls;

        hls.attachMedia(video);
        hls.on(Hls.Events.MEDIA_ATTACHED, () => {
          if (!cancelled) {
            hls.loadSource(hlsUrl);
          }
        });

        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          if (cancelled) return;
          retryCountRef.current = 0;
          video.muted = isMuted;
          video.play().catch(() => {
            // Autoplay blocked — user can tap unmute/play
          });
          updateState('playing_hls');
        });

        hls.on(Hls.Events.ERROR, (_event: unknown, data: { fatal?: boolean; type?: string }) => {
          if (cancelled) return;
          if (data?.fatal) {
            if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
              setErrorMessage(
                language === 'bg'
                  ? 'Свързване към видео потока...'
                  : 'Connecting to live video stream...'
              );
              hls.destroy();
              hlsRef.current = null;
              scheduleReconnect();
            } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
              hls.recoverMediaError();
            } else {
              hls.destroy();
              hlsRef.current = null;
              scheduleReconnect();
            }
          }
        });
      } catch {
        if (!cancelled) {
          scheduleReconnect();
        }
      }
    };

    const startWebRtc = async (whepUrl: string): Promise<boolean> => {
      if (cancelled || typeof RTCPeerConnection === 'undefined') return false;
      updateState('connecting_webrtc');
      setErrorMessage(null);

      try {
        const pc = new RTCPeerConnection({
          iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
        });
        pcRef.current = pc;

        pc.addTransceiver('video', { direction: 'recvonly' });
        pc.addTransceiver('audio', { direction: 'recvonly' });

        const remoteStream = new MediaStream();
        if (videoRef.current) {
          videoRef.current.srcObject = remoteStream;
          videoRef.current.muted = isMuted;
        }

        pc.ontrack = (event) => {
          // Always attach event.track directly (MediaMTX WHEP may omit event.streams[0])
          if (event.track && !remoteStream.getTracks().some((t) => t.id === event.track.id)) {
            remoteStream.addTrack(event.track);
          }
          event.streams[0]?.getTracks().forEach((track) => {
            if (!remoteStream.getTracks().some((t) => t.id === track.id)) {
              remoteStream.addTrack(track);
            }
          });
          if (videoRef.current) {
            if (videoRef.current.srcObject !== remoteStream) {
              videoRef.current.srcObject = remoteStream;
            }
            videoRef.current.muted = isMuted;
            videoRef.current.play().catch(() => {});
          }
        };

        pc.onconnectionstatechange = () => {
          if (cancelled) return;
          const connState = pc.connectionState;
          if (connState === 'connected') {
            retryCountRef.current = 0;
            updateState('playing_webrtc');

            // Watchdog: if WebRTC connects but renders 0 video frames (e.g. OBS B-frames enabled),
            // automatically fall back to HLS so the viewer never sees a black screen.
            if (frameWatchdogRef.current) {
              clearTimeout(frameWatchdogRef.current);
            }
            frameWatchdogRef.current = setTimeout(() => {
              if (cancelled || !videoRef.current) return;
              if (videoRef.current.videoWidth === 0 && playback.hlsUrl) {
                void startHls(playback.hlsUrl);
              }
            }, 5000);
          } else if (connState === 'failed' || connState === 'disconnected') {
            pc.close();
            pcRef.current = null;
            if (playback.hlsUrl) {
              void startHls(playback.hlsUrl);
            } else {
              scheduleReconnect();
            }
          }
        };

        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);

        // Wait briefly for ICE gathering (max 1.5s so startup stays snappy)
        await new Promise<void>((resolve) => {
          if (pc.iceGatheringState === 'complete') {
            resolve();
            return;
          }
          const timeout = setTimeout(resolve, 1500);
          pc.onicegatheringstatechange = () => {
            if (pc.iceGatheringState === 'complete') {
              clearTimeout(timeout);
              resolve();
            }
          };
        });

        const controller = new AbortController();
        const fetchTimeout = setTimeout(() => controller.abort(), 5000);

        const response = await fetch(whepUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/sdp' },
          body: pc.localDescription?.sdp || offer.sdp,
          signal: controller.signal,
        });
        clearTimeout(fetchTimeout);

        if (!response.ok) {
          pc.close();
          pcRef.current = null;
          return false;
        }

        const answerSdp = await response.text();
        if (cancelled) {
          pc.close();
          return false;
        }

        await pc.setRemoteDescription({ type: 'answer', sdp: answerSdp });
        return true;
      } catch {
        if (pcRef.current) {
          try {
            pcRef.current.close();
          } catch {}
          pcRef.current = null;
        }
        return false;
      }
    };

    const connect = async () => {
      cleanupMedia();

      if (playback.webrtcWhepUrl) {
        const ok = await startWebRtc(playback.webrtcWhepUrl);
        if (ok || cancelled) return;
      }

      if (playback.hlsUrl) {
        await startHls(playback.hlsUrl);
        return;
      }

      if (!cancelled) {
        updateState('error');
        setErrorMessage(
          language === 'bg'
            ? 'Няма конфигуриран видео поток.'
            : 'No video stream endpoint configured.'
        );
      }
    };

    void connect();

    return () => {
      cancelled = true;
      cleanupMedia();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playback?.webrtcWhepUrl, playback?.hlsUrl, sessionStatus, reloadNonce]);

  const toggleMute = () => {
    const nextMuted = !isMuted;
    setIsMuted(nextMuted);
    if (videoRef.current) {
      videoRef.current.muted = nextMuted;
      if (!nextMuted) {
        videoRef.current.play().catch(() => {});
      }
    }
  };

  const toggleFullscreen = async () => {
    // Exit CSS fullscreen if active
    if (isCssFullscreen) {
      setIsCssFullscreen(false);
      return;
    }

    // Exit native fullscreen if active
    if (document.fullscreenElement) {
      try {
        await document.exitFullscreen();
      } catch {}
      return;
    }

    // Try standard Fullscreen API on the container (preserves HTML overlays)
    const el = containerRef.current;
    if (el && typeof el.requestFullscreen === 'function') {
      try {
        await el.requestFullscreen();
        return;
      } catch {
        // Fall through to safe CSS fullscreen
      }
    }

    // iOS Safari & mobile fallback: CSS viewport fullscreen (never throws InvalidStateError
    // and keeps the eBay-style product overlay, chat, and swipe-to-buy bar visible!)
    setIsCssFullscreen(true);
  };

  const handleManualReconnect = () => {
    retryCountRef.current = 0;
    setReloadNonce((n) => n + 1);
  };

  const isPlaying = state === 'playing_webrtc' || state === 'playing_hls';
  const isConnecting =
    state === 'connecting_webrtc' ||
    state === 'connecting_hls' ||
    state === 'reconnecting';

  const statusLabel = (() => {
    switch (state) {
      case 'playing_webrtc':
        return language === 'bg' ? 'НА ЖИВО · WebRTC' : 'LIVE · WebRTC';
      case 'playing_hls':
        return playback?.isDemoMode
          ? language === 'bg'
            ? 'НА ЖИВО · ТЕСТ HLS'
            : 'LIVE · DEMO HLS'
          : language === 'bg'
            ? 'НА ЖИВО · HLS'
            : 'LIVE · HLS';
      case 'connecting_webrtc':
      case 'connecting_hls':
        return language === 'bg' ? 'Свързване...' : 'Connecting...';
      case 'reconnecting':
        return language === 'bg' ? 'Повторно свързване...' : 'Reconnecting...';
      case 'offline':
        return sessionStatus === 'scheduled'
          ? language === 'bg'
            ? 'ПРЕДСТОЯЩО'
            : 'SCHEDULED'
          : language === 'bg'
            ? 'ОФЛАЙН'
            : 'OFFLINE';
      default:
        return language === 'bg' ? 'ИЗЧАКВАНЕ' : 'STANDBY';
    }
  })();

  const hasOverlay = Boolean(overlay);
  const aspectClass = isCssFullscreen
    ? 'fixed inset-0 z-40 h-[100dvh] w-screen rounded-none'
    : compact
      ? 'relative w-full aspect-video rounded-2xl'
      : mobileFullScreen
        ? playback?.orientation === 'portrait'
          ? 'relative w-full h-[100dvh] rounded-none lg:h-auto lg:aspect-[9/16] lg:max-h-[78vh] lg:rounded-2xl mx-auto'
          : 'relative w-full h-[100dvh] rounded-none lg:h-auto lg:min-h-[580px] lg:rounded-2xl'
        : hasOverlay
          ? playback?.orientation === 'portrait'
            ? 'relative w-full min-h-[78dvh] sm:min-h-[600px] lg:aspect-[9/16] lg:max-h-[78vh] rounded-2xl mx-auto'
            : 'relative w-full min-h-[76dvh] sm:min-h-[540px] lg:min-h-[580px] rounded-2xl'
          : playback?.orientation === 'portrait'
            ? 'relative w-full aspect-[9/16] max-h-[75vh] rounded-2xl mx-auto'
            : 'relative w-full aspect-[4/5] sm:aspect-video rounded-2xl';

  return (
    <div
      ref={containerRef}
      className={`${aspectClass} overflow-hidden bg-neutral-950 text-white select-none`}
    >
      {/* Video Element */}
      <video
        ref={videoRef}
        playsInline
        autoPlay
        muted={isMuted}
        poster={playback?.posterUrl || undefined}
        className={`h-full w-full object-cover transition-opacity duration-300 ${
          isPlaying ? 'opacity-100' : 'opacity-40'
        }`}
      />

      {/* Top Status & Controls Bar */}
      <div
        className={`pointer-events-none absolute inset-x-0 top-0 z-20 flex items-center justify-between bg-gradient-to-b from-black/75 via-black/35 to-transparent p-3 sm:p-4 ${
          mobileFullScreen || isCssFullscreen
            ? 'pt-[max(3.25rem,env(safe-area-inset-top))] lg:pt-4'
            : ''
        }`}
      >
        <div className="flex items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold tracking-wide ${
              isPlaying
                ? 'bg-red-600 text-white'
                : isConnecting
                  ? 'bg-amber-500/90 text-neutral-950'
                  : 'bg-neutral-800/90 text-neutral-200'
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                isPlaying ? 'bg-white animate-pulse' : 'bg-current opacity-70'
              }`}
            />
            {statusLabel}
          </span>

          {/* Top-left compact audio/reconnect controls when eBay-style overlay occupies the bottom */}
          {hasOverlay && (
            <div className="pointer-events-auto flex items-center gap-1.5">
              <button
                type="button"
                onClick={toggleMute}
                aria-label={isMuted ? 'Unmute' : 'Mute'}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-black/50 text-white backdrop-blur-md transition hover:bg-black/75"
              >
                {isMuted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
              </button>
              {sessionStatus === 'live' && (
                <button
                  type="button"
                  onClick={handleManualReconnect}
                  aria-label="Reconnect stream"
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-black/50 text-white backdrop-blur-md transition hover:bg-black/75"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          )}
        </div>

        <div className="pointer-events-auto flex items-center gap-1.5">
          {/* Manual reconnect button when connecting/error */}
          {sessionStatus === 'live' && !isPlaying && (
            <button
              type="button"
              onClick={handleManualReconnect}
              className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1.5 text-xs font-medium text-white backdrop-blur-md transition hover:bg-white/25"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              {language === 'bg' ? 'Обнови' : 'Retry'}
            </button>
          )}
          {hasOverlay && (
            <button
              type="button"
              onClick={toggleFullscreen}
              aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
              className="flex h-8 w-8 items-center justify-center rounded-full bg-black/50 text-white backdrop-blur-md transition hover:bg-black/75"
            >
              {isFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
            </button>
          )}
        </div>
      </div>

      {/* Center Overlay when Connecting, Scheduled, or Offline */}
      {!isPlaying && (
        <div className="absolute inset-0 flex flex-col items-center justify-center px-6 text-center">
          {sessionStatus === 'live' && isConnecting ? (
            <div className="flex flex-col items-center gap-3">
              <Loader2 className="h-9 w-9 animate-spin text-white/90" />
              <p className="text-sm font-medium text-white/90">
                {errorMessage ||
                  (language === 'bg'
                    ? 'Свързване към Modabox LIVE...'
                    : 'Connecting to Modabox LIVE...')}
              </p>
              <p className="max-w-xs text-xs text-white/60">
                {language === 'bg'
                  ? 'Ако излъчването току-що започва, видеото ще се появи автоматично.'
                  : 'If the broadcast just started, video will appear automatically.'}
              </p>
            </div>
          ) : sessionStatus === 'scheduled' ? (
            <div className="flex flex-col items-center gap-3">
              <div className="flex h-14 w-14 items-center justify-center rounded-full bg-white/10 backdrop-blur-md">
                <Calendar className="h-6 w-6 text-white" />
              </div>
              <div>
                <p className="text-xs uppercase tracking-widest text-white/60">
                  {language === 'bg' ? 'Предстоящо излъчване' : 'Upcoming Broadcast'}
                </p>
                {sessionTitle && (
                  <h3 className="mt-1 font-serif text-xl sm:text-2xl text-white">
                    {sessionTitle}
                  </h3>
                )}
              </div>
              {countdown && (
                <div className="rounded-xl border border-white/15 bg-black/50 px-5 py-2.5 font-mono text-xl sm:text-2xl tracking-wider text-white backdrop-blur-md">
                  {countdown}
                </div>
              )}
              {scheduledAt && (
                <p className="text-xs text-white/70">
                  {new Date(scheduledAt).toLocaleString(language === 'bg' ? 'bg-BG' : 'en-GB', {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  })}
                </p>
              )}
            </div>
          ) : (
            <div className="flex flex-col items-center gap-3">
              <div className="flex h-14 w-14 items-center justify-center rounded-full bg-white/10">
                {state === 'error' ? (
                  <WifiOff className="h-6 w-6 text-white/80" />
                ) : (
                  <Radio className="h-6 w-6 text-white/80" />
                )}
              </div>
              <p className="font-serif text-xl text-white">
                {language === 'bg' ? 'В момента няма активно излъчване' : 'No active broadcast right now'}
              </p>
              <p className="max-w-sm text-xs text-white/65">
                {errorMessage ||
                  (language === 'bg'
                    ? 'Абонирайте се по-долу, за да получите известие веднага щом започнем следващия LIVE.'
                    : 'Subscribe below to be notified as soon as our next LIVE shopping show begins.')}
              </p>
            </div>
          )}
        </div>
      )}

      {/* Prominent Tap-to-Unmute Pill when Autoplay Starts Muted */}
      {isPlaying && isMuted && (
        <button
          type="button"
          onClick={toggleMute}
          className={`absolute left-1/2 z-20 -translate-x-1/2 inline-flex items-center gap-2 rounded-full bg-black/75 px-4 py-2 text-xs font-semibold text-white shadow-lg ring-1 ring-white/25 backdrop-blur-md transition hover:bg-black/90 ${
            mobileFullScreen ? 'top-24 lg:top-14' : hasOverlay ? 'top-14' : 'bottom-14'
          }`}
        >
          <VolumeX className="h-4 w-4" />
          {language === 'bg' ? 'Докоснете за звук' : 'Tap to unmute'}
        </button>
      )}

      {/* Custom Shopping Overlay Slot (eBay LIVE style) */}
      {overlay}

      {/* Bottom Controls Bar (hidden when custom overlay owns the bottom area) */}
      {!hasOverlay && (
        <div className="absolute inset-x-0 bottom-0 flex items-center justify-between bg-gradient-to-t from-black/80 via-black/35 to-transparent px-3 py-2.5 sm:px-4">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleMute}
              aria-label={isMuted ? 'Unmute' : 'Mute'}
              className="flex h-9 w-9 items-center justify-center rounded-full bg-black/50 text-white backdrop-blur-sm transition hover:bg-black/75"
            >
              {isMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
            </button>
            {sessionStatus === 'live' && (
              <button
                type="button"
                onClick={handleManualReconnect}
                aria-label="Reconnect stream"
                className="flex h-9 w-9 items-center justify-center rounded-full bg-black/50 text-white backdrop-blur-sm transition hover:bg-black/75"
              >
                <RefreshCw className="h-4 w-4" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={toggleFullscreen}
            aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-black/50 text-white backdrop-blur-sm transition hover:bg-black/75"
          >
            {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </button>
        </div>
      )}
    </div>
  );
}
