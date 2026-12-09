'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  Mic,
  MicOff,
  Radio,
  RefreshCw,
  Square,
  AlertTriangle,
  Smartphone,
  Loader2,
  Zap,
} from 'lucide-react';
import { useTheme } from '@/context/ThemeContext';

type BroadcastState = 'idle' | 'preview' | 'connecting' | 'live' | 'error';

interface MobileCameraBroadcasterProps {
  whipPublishUrl: string | null;
  sessionStatus: 'scheduled' | 'live' | 'ended' | null;
  language?: 'bg' | 'en';
  onGoLiveSession?: (orientation: 'portrait' | 'landscape') => Promise<void>;
  onStopLiveSession?: () => Promise<void>;
}

export default function MobileCameraBroadcaster({
  whipPublishUrl,
  sessionStatus,
  language = 'bg',
  onGoLiveSession,
  onStopLiveSession,
}: MobileCameraBroadcasterProps) {
  const { theme } = useTheme();

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const whipResourceUrlRef = useRef<string | null>(null);
  const wakeLockRef = useRef<any>(null);

  const [state, setState] = useState<BroadcastState>('idle');
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [orientation, setOrientation] = useState<'portrait' | 'landscape'>('portrait');
  const [micMuted, setMicMuted] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [torchSupported, setTorchSupported] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [isSecure, setIsSecure] = useState(true);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      setIsSecure(window.isSecureContext);
    }
  }, []);

  // Broadcast timer
  useEffect(() => {
    if (state !== 'live') {
      setElapsedSec(0);
      return;
    }
    const timer = setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [state]);

  const releaseWakeLock = useCallback(async () => {
    if (wakeLockRef.current) {
      try {
        await wakeLockRef.current.release();
      } catch {}
      wakeLockRef.current = null;
    }
  }, []);

  const acquireWakeLock = useCallback(async () => {
    try {
      const nav = navigator as any;
      if (nav?.wakeLock?.request) {
        wakeLockRef.current = await nav.wakeLock.request('screen');
      }
    } catch {
      // Wake lock optional on older Safari versions
    }
  }, []);

  const stopWhipConnection = useCallback(async () => {
    const resourceUrl = whipResourceUrlRef.current;
    whipResourceUrlRef.current = null;

    if (resourceUrl) {
      fetch(resourceUrl, { method: 'DELETE' }).catch(() => {});
    }

    if (pcRef.current) {
      try {
        pcRef.current.onconnectionstatechange = null;
        pcRef.current.close();
      } catch {}
      pcRef.current = null;
    }

    await releaseWakeLock();
  }, [releaseWakeLock]);

  const stopCameraTracks = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setTorchOn(false);
    setTorchSupported(false);
  }, []);

  // Full cleanup on unmount
  useEffect(() => {
    return () => {
      void stopWhipConnection();
      stopCameraTracks();
    };
  }, [stopWhipConnection, stopCameraTracks]);

  const checkTorchSupport = (track?: MediaStreamTrack) => {
    try {
      const caps = (track as any)?.getCapabilities?.();
      setTorchSupported(Boolean(caps?.torch));
    } catch {
      setTorchSupported(false);
    }
  };

  const openCamera = useCallback(
    async (
      desiredFacing: 'environment' | 'user',
      desiredOrientation: 'portrait' | 'landscape'
    ): Promise<MediaStream | null> => {
      setErrorMsg(null);

      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setErrorMsg(
          language === 'bg'
            ? 'Достъпът до камерата изисква HTTPS връзка (напр. https://modabox.eu/admin/live или localhost).'
            : 'Camera access requires an HTTPS connection (e.g. https://modabox.eu/admin/live or localhost).'
        );
        setState('error');
        return null;
      }

      const idealWidth = desiredOrientation === 'portrait' ? 720 : 1280;
      const idealHeight = desiredOrientation === 'portrait' ? 1280 : 720;

      const constraints: MediaStreamConstraints = {
        video: {
          facingMode: { ideal: desiredFacing },
          width: { ideal: idealWidth },
          height: { ideal: idealHeight },
          frameRate: { ideal: 30, max: 30 },
        },
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      };

      try {
        const mediaStream = await navigator.mediaDevices.getUserMedia(constraints);
        mediaStream.getAudioTracks().forEach((t) => {
          t.enabled = !micMuted;
        });

        const videoTrack = mediaStream.getVideoTracks()[0];
        checkTorchSupport(videoTrack);

        streamRef.current = mediaStream;
        if (videoRef.current) {
          videoRef.current.srcObject = mediaStream;
          videoRef.current.muted = true;
          videoRef.current.play().catch(() => {});
        }
        return mediaStream;
      } catch (err: any) {
        // Fallback with relaxed video constraints (helps on some iPhones / desktop webcams)
        try {
          const fallbackStream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: desiredFacing },
            audio: true,
          });
          fallbackStream.getAudioTracks().forEach((t) => {
            t.enabled = !micMuted;
          });
          streamRef.current = fallbackStream;
          checkTorchSupport(fallbackStream.getVideoTracks()[0]);
          if (videoRef.current) {
            videoRef.current.srcObject = fallbackStream;
            videoRef.current.muted = true;
            videoRef.current.play().catch(() => {});
          }
          return fallbackStream;
        } catch {
          const name = err?.name || '';
          setErrorMsg(
            name === 'NotAllowedError'
              ? language === 'bg'
                ? 'Разрешението за камера/микрофон беше отказано. Разрешете достъпа в настройките на браузъра.'
                : 'Camera/microphone permission was denied. Please allow access in Safari/browser settings.'
              : language === 'bg'
                ? 'Не може да се отвори камерата. Проверете дали друго приложение не я използва.'
                : 'Could not open camera. Check if another app is using it.'
          );
          setState('error');
          return null;
        }
      }
    },
    [language, micMuted]
  );

  const handleStartPreview = async () => {
    stopCameraTracks();
    const media = await openCamera(facingMode, orientation);
    if (media) {
      setState('preview');
    }
  };

  const handleStopEverything = async () => {
    const wasLive = state === 'live';
    await stopWhipConnection();
    stopCameraTracks();
    setState('idle');
    if (wasLive && onStopLiveSession) {
      await onStopLiveSession();
    }
  };

  const handleGoLive = async () => {
    if (!whipPublishUrl) {
      setErrorMsg(
        language === 'bg'
          ? 'Липсва WHIP адрес за стрийминг сървъра.'
          : 'Streaming server WHIP publish URL is not configured.'
      );
      return;
    }

    setErrorMsg(null);
    setState('connecting');

    let media = streamRef.current;
    if (!media || media.getTracks().every((t) => t.readyState === 'ended')) {
      media = await openCamera(facingMode, orientation);
      if (!media) return;
    }

    try {
      await stopWhipConnection();

      const pc = new RTCPeerConnection({
        iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
      });
      pcRef.current = pc;

      for (const track of media.getTracks()) {
        const sender = pc.addTrack(track, media);
        if (track.kind === 'video') {
          // Cap upload bitrate to ~2.5 Mbps for steady iPhone 4G/5G/Wi-Fi streaming
          try {
            const params = sender.getParameters();
            if (!params.encodings || params.encodings.length === 0) {
              params.encodings = [{}];
            }
            params.encodings[0].maxBitrate = 2_500_000;
            await sender.setParameters(params);
          } catch {
            // Some browsers ignore setParameters before SDP negotiation
          }
        }
      }

      pc.onconnectionstatechange = () => {
        const conn = pc.connectionState;
        if (conn === 'connected') {
          setState('live');
          void acquireWakeLock();
        } else if (conn === 'failed' || conn === 'disconnected') {
          setErrorMsg(
            language === 'bg'
              ? 'Връзката със стрийминг сървъра прекъсна. Натиснете „Стартирай LIVE“, за да се свържете отново.'
              : 'Connection to streaming server dropped. Tap Go Live to reconnect.'
          );
          setState('preview');
          void stopWhipConnection();
        }
      };

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);

      // Gather ICE candidates briefly (max 1.5s) before posting SDP to MediaMTX WHIP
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

      const response = await fetch(whipPublishUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/sdp' },
        body: pc.localDescription?.sdp || offer.sdp,
      });

      if (!response.ok) {
        const statusText = `${response.status}`;
        await stopWhipConnection();
        setState('preview');
        setErrorMsg(
          response.status === 401
            ? language === 'bg'
              ? 'Невалиден stream key (401). Опитайте да опресните страницата.'
              : 'Stream key unauthorized (401). Try refreshing the page.'
            : language === 'bg'
              ? `Сървърът отказа връзката (HTTP ${statusText}). Уверете се, че MediaMTX работи.`
              : `Streaming server rejected publish (HTTP ${statusText}). Ensure MediaMTX is running.`
        );
        return;
      }

      const locationHeader = response.headers.get('location');
      if (locationHeader) {
        try {
          whipResourceUrlRef.current = new URL(locationHeader, whipPublishUrl).toString();
        } catch {
          whipResourceUrlRef.current = null;
        }
      }

      const answerSdp = await response.text();
      await pc.setRemoteDescription({ type: 'answer', sdp: answerSdp });

      // Mark session LIVE in Supabase so /live viewers immediately see it
      if (onGoLiveSession && sessionStatus !== 'live') {
        await onGoLiveSession(orientation);
      }

      setState('live');
      await acquireWakeLock();
    } catch {
      await stopWhipConnection();
      setState('preview');
      setErrorMsg(
        language === 'bg'
          ? 'Неуспешна връзка с MediaMTX WHIP. Проверете дали стрийминг сървърът е достъпен през HTTPS (или localhost).'
          : 'Could not reach MediaMTX WHIP endpoint. Verify the streaming server is reachable over HTTPS (or localhost).'
      );
    }
  };

  // Seamless front <-> back camera switch WITHOUT dropping the active WebRTC broadcast
  const handleFlipCamera = async () => {
    const nextFacing = facingMode === 'environment' ? 'user' : 'environment';
    setFacingMode(nextFacing);
    setTorchOn(false);

    if (!streamRef.current) return;

    const idealWidth = orientation === 'portrait' ? 720 : 1280;
    const idealHeight = orientation === 'portrait' ? 1280 : 720;

    try {
      const nextVideoMedia = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: nextFacing },
          width: { ideal: idealWidth },
          height: { ideal: idealHeight },
          frameRate: { ideal: 30, max: 30 },
        },
        audio: false,
      });

      const newVideoTrack = nextVideoMedia.getVideoTracks()[0];
      if (!newVideoTrack) return;

      // Replace video track inside active RTCPeerConnection
      if (pcRef.current) {
        const videoSender = pcRef.current
          .getSenders()
          .find((s) => s.track?.kind === 'video');
        if (videoSender) {
          await videoSender.replaceTrack(newVideoTrack);
        }
      }

      // Swap track in local preview stream
      const oldVideoTracks = streamRef.current.getVideoTracks();
      oldVideoTracks.forEach((t) => {
        streamRef.current?.removeTrack(t);
        t.stop();
      });
      streamRef.current.addTrack(newVideoTrack);
      checkTorchSupport(newVideoTrack);

      if (videoRef.current) {
        videoRef.current.srcObject = streamRef.current;
      }
    } catch {
      setErrorMsg(
        language === 'bg'
          ? 'Неуспешно превключване на камерата.'
          : 'Could not switch camera on this device.'
      );
    }
  };

  const handleToggleMic = () => {
    const nextMuted = !micMuted;
    setMicMuted(nextMuted);
    streamRef.current?.getAudioTracks().forEach((t) => {
      t.enabled = !nextMuted;
    });
  };

  const handleToggleTorch = async () => {
    const videoTrack = streamRef.current?.getVideoTracks()[0];
    if (!videoTrack) return;
    const nextTorch = !torchOn;
    try {
      await (videoTrack as any).applyConstraints({
        advanced: [{ torch: nextTorch }],
      });
      setTorchOn(nextTorch);
    } catch {
      setTorchSupported(false);
    }
  };

  const formatDuration = (sec: number) => {
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    return h > 0
      ? `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
      : `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  return (
    <div
      className="rounded-2xl border p-4 sm:p-5 space-y-4"
      style={{
        backgroundColor: theme.colors.surface,
        borderColor: theme.colors.border,
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Smartphone className="h-5 w-5" style={{ color: theme.colors.primary }} />
          <div>
            <h2 className="text-base font-semibold" style={{ color: theme.colors.text }}>
              {language === 'bg'
                ? 'Излъчване директно от iPhone / Камера (WebRTC WHIP)'
                : 'Go Live from iPhone / Browser Camera (WebRTC WHIP)'}
            </h2>
            <p className="text-xs" style={{ color: theme.colors.textSecondary }}>
              {language === 'bg'
                ? 'Без нужда от OBS или външни приложения — отворете /admin/live в Safari на iPhone и стартирайте.'
                : 'No OBS or external app needed — open /admin/live in iPhone Safari and tap Go Live.'}
            </p>
          </div>
        </div>

        {/* Orientation Toggle (before going live) */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={state === 'live' || state === 'connecting'}
            onClick={() => setOrientation('portrait')}
            className="rounded-lg border px-2.5 py-1 text-xs font-semibold transition disabled:opacity-50"
            style={{
              backgroundColor:
                orientation === 'portrait' ? theme.colors.primary : theme.colors.background,
              color: orientation === 'portrait' ? '#ffffff' : theme.colors.text,
              borderColor:
                orientation === 'portrait' ? theme.colors.primary : theme.colors.border,
            }}
          >
            9:16 iPhone
          </button>
          <button
            type="button"
            disabled={state === 'live' || state === 'connecting'}
            onClick={() => setOrientation('landscape')}
            className="rounded-lg border px-2.5 py-1 text-xs font-semibold transition disabled:opacity-50"
            style={{
              backgroundColor:
                orientation === 'landscape' ? theme.colors.primary : theme.colors.background,
              color: orientation === 'landscape' ? '#ffffff' : theme.colors.text,
              borderColor:
                orientation === 'landscape' ? theme.colors.primary : theme.colors.border,
            }}
          >
            16:9
          </button>
        </div>
      </div>

      {/* HTTPS Warning Banner when opened over insecure HTTP LAN IP */}
      {!isSecure && (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-semibold">
              {language === 'bg'
                ? 'Изисква се HTTPS за камерата на iPhone'
                : 'HTTPS required for iPhone camera access'}
            </p>
            <p className="mt-0.5">
              {language === 'bg'
                ? 'iOS Safari разрешава камера само на https:// (работи директно на https://modabox.eu/admin/live или на localhost).'
                : 'iOS Safari only grants camera access on https:// (works automatically on https://modabox.eu/admin/live or on localhost).'}
            </p>
          </div>
        </div>
      )}

      {/* Camera Stage */}
      <div
        className={`relative mx-auto w-full overflow-hidden rounded-2xl bg-neutral-950 text-white ${
          orientation === 'portrait'
            ? 'aspect-[9/16] max-w-[340px]'
            : 'aspect-video max-w-2xl'
        }`}
      >
        <video
          ref={videoRef}
          playsInline
          autoPlay
          muted
          className={`h-full w-full object-cover ${
            facingMode === 'user' ? 'scale-x-[-1]' : ''
          }`}
        />

        {/* Top Live Badge */}
        <div className="absolute inset-x-0 top-0 flex items-center justify-between bg-gradient-to-b from-black/70 to-transparent p-3">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold tracking-wide ${
              state === 'live'
                ? 'bg-red-600 text-white'
                : state === 'connecting'
                  ? 'bg-amber-500 text-neutral-950'
                  : 'bg-black/60 text-white/85'
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                state === 'live' ? 'bg-white animate-pulse' : 'bg-current opacity-70'
              }`}
            />
            {state === 'live'
              ? `LIVE · ${formatDuration(elapsedSec)}`
              : state === 'connecting'
                ? language === 'bg'
                  ? 'Свързване...'
                  : 'Connecting...'
                : state === 'preview'
                  ? language === 'bg'
                    ? 'ПРЕГЛЕД (Готов)'
                    : 'PREVIEW (Ready)'
                  : language === 'bg'
                    ? 'Камерата е спряна'
                    : 'Camera Off'}
          </span>

          {/* Quick Camera Controls */}
          {state !== 'idle' && (
            <div className="flex items-center gap-1.5">
              {torchSupported && facingMode === 'environment' && (
                <button
                  type="button"
                  onClick={handleToggleTorch}
                  aria-label="Toggle flash"
                  className={`flex h-9 w-9 items-center justify-center rounded-full backdrop-blur-md transition ${
                    torchOn ? 'bg-amber-400 text-neutral-950' : 'bg-black/55 text-white'
                  }`}
                >
                  <Zap className="h-4 w-4" />
                </button>
              )}
              <button
                type="button"
                onClick={handleFlipCamera}
                aria-label="Switch front/back camera"
                title={language === 'bg' ? 'Предна / Задна камера' : 'Flip camera'}
                className="flex h-9 w-9 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-md transition hover:bg-black/80"
              >
                <RefreshCw className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={handleToggleMic}
                aria-label={micMuted ? 'Unmute mic' : 'Mute mic'}
                className={`flex h-9 w-9 items-center justify-center rounded-full backdrop-blur-md transition ${
                  micMuted ? 'bg-red-600 text-white' : 'bg-black/55 text-white'
                }`}
              >
                {micMuted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
              </button>
            </div>
          )}
        </div>

        {/* Empty State Placeholder */}
        {state === 'idle' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-full bg-white/10">
              <Camera className="h-6 w-6 text-white/85" />
            </div>
            <p className="text-sm font-medium text-white/90">
              {language === 'bg'
                ? 'Включете камерата, за да видите преглед преди старта'
                : 'Turn on camera to preview before going live'}
            </p>
            <button
              type="button"
              onClick={handleStartPreview}
              className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-xs font-bold text-neutral-950 transition hover:opacity-90"
            >
              <Camera className="h-4 w-4" />
              {language === 'bg' ? 'Отвори камерата' : 'Open Camera'}
            </button>
          </div>
        )}

        {/* Bottom Primary Broadcast Action Bar */}
        {state !== 'idle' && (
          <div className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-2.5 bg-gradient-to-t from-black/85 via-black/45 to-transparent p-4">
            {state === 'live' ? (
              <button
                type="button"
                onClick={handleStopEverything}
                className="inline-flex items-center gap-2 rounded-full bg-red-600 px-6 py-3 text-xs sm:text-sm font-bold text-white shadow-lg transition hover:bg-red-700"
              >
                <Square className="h-4 w-4 fill-current" />
                {language === 'bg' ? 'Спри излъчването' : 'Stop Broadcast'}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={state === 'connecting'}
                  onClick={handleGoLive}
                  className="inline-flex items-center gap-2 rounded-full bg-red-600 px-6 py-3 text-xs sm:text-sm font-bold text-white shadow-lg transition hover:bg-red-700 disabled:opacity-60"
                >
                  {state === 'connecting' ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Radio className="h-4 w-4" />
                  )}
                  {state === 'connecting'
                    ? language === 'bg'
                      ? 'Свързване...'
                      : 'Going Live...'
                    : language === 'bg'
                      ? 'Стартирай LIVE от камерата'
                      : 'Go LIVE from Camera'}
                </button>
                <button
                  type="button"
                  onClick={handleStopEverything}
                  aria-label="Turn off camera"
                  className="flex h-11 w-11 items-center justify-center rounded-full bg-white/15 text-white backdrop-blur-md hover:bg-white/25"
                >
                  <CameraOff className="h-4 w-4" />
                </button>
              </>
            )}
          </div>
        )}
      </div>

      {errorMsg && (
        <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      <p className="text-[11px] leading-relaxed" style={{ color: theme.colors.textSecondary }}>
        {language === 'bg'
          ? 'Съвет: Можете да превключвате между предна и задна камера и да включвате светкавицата по време на живото излъчване без прекъсване.'
          : 'Tip: You can flip between front and rear cameras, mute your mic, or toggle flash mid-broadcast without dropping viewers.'}
      </p>
    </div>
  );
}
