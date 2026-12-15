# Modabox LIVE — Self-Hosted Streaming Infrastructure (MediaMTX + Docker)

This directory contains the independent streaming server stack for **Modabox LIVE** (`stream.modabox.eu`). It runs completely separately from the Next.js e-commerce storefront on Vercel.

---

## 1. Recommended VPS Specification (Hetzner / EU)

- **CPU**: 4 vCPU (e.g., Hetzner CPX31 / CAX21 or higher)
- **RAM**: 8 GB
- **Storage**: 40 GB+ SSD
- **Traffic**: 20 TB included monthly traffic
- **OS**: Ubuntu 24.04 LTS with Docker Engine + Docker Compose v2

### Bandwidth Sizing Reference
- `720p @ 30 FPS / 2.5 Mbps`: ~250–300 Mbps outbound for 100 concurrent viewers.
- 100 viewers × 15 broadcasts/month × 1 hour × 3 Mbps ≈ 2.0 TB/month (decimal, before protocol overhead).
- Always load-test before major campaigns; scale horizontally or add HLS CDN caching if concurrent audiences exceed a single VPS NIC.

---

## 2. DNS & Firewall Setup

1. Create an **A record** in your DNS provider:
   - `stream.modabox.eu` → `<YOUR_VPS_PUBLIC_IP>` (DNS only / **not** proxied through Cloudflare orange cloud, because RTMP and WebRTC UDP require direct IP routing).
2. Configure UFW firewall on the VPS:

```bash
sudo ufw allow 22/tcp       # SSH
sudo ufw allow 80/tcp       # HTTP (Let's Encrypt challenge)
sudo ufw allow 443/tcp      # HTTPS (WebRTC WHEP + HLS)
sudo ufw allow 443/udp      # HTTP/3
sudo ufw allow 1935/tcp     # RTMP ingest from OBS
sudo ufw allow 8189/udp     # WebRTC ICE UDP
sudo ufw allow 8189/tcp     # WebRTC ICE TCP fallback
sudo ufw enable
```

> Never expose port `9997` (MediaMTX control API) publicly.

---

## 3. Production Deployment (VPS)

```bash
cd infrastructure/streaming
cp .env.example .env
# Edit .env if using a custom domain or staging origin
docker compose up -d
docker compose logs -f mediamtx caddy
```

Verify Caddy TLS & health:
```bash
curl -i https://stream.modabox.eu/health
```

Set these environment variables in your Next.js / Vercel project:
```env
NEXT_PUBLIC_LIVE_STREAM_BASE_URL=https://stream.modabox.eu
LIVE_RTMP_INGEST_URL=rtmp://stream.modabox.eu:1935
LIVE_STREAM_AUTH_WEBHOOK_SECRET=<generate-32-byte-hex>
LIVE_CREDENTIAL_ENCRYPTION_KEY=<generate-32-byte-hex>
```

---

## 4. Local Development & Testing (Without VPS)

Start MediaMTX locally on Windows/macOS/Linux:
```bash
cd infrastructure/streaming
docker compose -f docker-compose.yml -f docker-compose.local.yml up mediamtx
```

In `.env.local` (Next.js root):
```env
NEXT_PUBLIC_LIVE_STREAM_BASE_URL=http://localhost
NEXT_PUBLIC_LIVE_WEBRTC_BASE_URL=http://localhost:8889
NEXT_PUBLIC_LIVE_HLS_BASE_URL=http://localhost:8888
LIVE_RTMP_INGEST_URL=rtmp://localhost:1935
```

Or test `/live` without Docker at all by configuring a **Demo / Test HLS Stream URL** inside `/admin/live` (or `NEXT_PUBLIC_LIVE_DEMO_HLS_URL`).

---

## 5. OBS Studio Configuration

Open **OBS Studio → Settings → Stream**:
- **Service**: `Custom...`
- **Server**: `rtmp://stream.modabox.eu:1935` *(copy exact value from `/admin/live`)*
- **Stream Key**: `modabox-live?token=<YOUR_ROTATED_STREAM_KEY>` *(copy from `/admin/live` — never share publicly)*

> MediaMTX extracts the path (`modabox-live`) and query (`token=...`) and authenticates the publish attempt against `POST https://modabox.eu/api/live/stream-auth`. Rotating the key in `/admin/live` immediately invalidates the previous key without restarting MediaMTX.

### Recommended OBS Output & Video Settings

| Setting | Initial Target (720p) | Future High-Quality (1080p) |
|---|---|---|
| Base / Output Resolution | `1280x720` (or `720x1280` vertical) | `1920x1080` (or `1080x1920`) |
| Frame Rate (FPS) | `30` | `30` |
| Rate Control | `CBR` | `CBR` |
| Video Bitrate | `2500 Kbps` (2–3 Mbps) | `4500 Kbps` |
| Keyframe Interval | `2 s` (important for WebRTC + LL-HLS) | `2 s` |
| Encoder Preset | `veryfast` / Hardware NVENC | `veryfast` / NVENC |
| Profile / Tune | `main` / `zerolatency` | `high` / `zerolatency` |
| B-Frames | `0` (mandatory for clean WebRTC) | `0` |
| Audio Bitrate | `128 Kbps` (48 kHz AAC) | `128 Kbps` (48 kHz AAC) |

### Optional TikTok Simulcasting
- Use the official OBS **Multiple RTMP outputs** plugin (or TikTok LIVE Studio where officially permitted on your account) as a **separate secondary output**.
- Modabox LIVE does **not** depend on TikTok. If TikTok disconnects, `stream.modabox.eu` and `modabox.eu/live` continue broadcasting uninterrupted.
- Use UTM links in TikTok profile / announcements, e.g.:
  `https://modabox.eu/live?utm_source=tiktok&utm_medium=live&utm_campaign=drop-name`

---

## 6. Load Testing & Stream Recovery Checklist

Before production launch:
1. Publish a 720p30 2.5 Mbps test stream from OBS for 30+ minutes.
2. Open `/live` on desktop Chrome, Safari, iOS Safari, and Android Chrome to verify WebRTC playback and HLS fallback.
3. Disconnect OBS network for 10 seconds and reconnect — verify automatic player recovery.
4. Monitor VPS outbound bandwidth and CPU with `docker stats` and `nload` / `vnstat`.
5. Test rotating the stream key in `/admin/live` and confirm the old key is rejected (`401`) on next publish attempt.

---

## 7. Automatic Stream Recording (Keep Last 3 Broadcasts)

MediaMTX records each LIVE broadcast as a single `.mp4` file under `./recordings/<path>/` (zero CPU transcoding; ~1.1 GB per hour at 2.5 Mbps).

Install the 1-minute host cron job on the VPS to keep only the **3 newest streams** and automatically delete the 1st when a 4th is saved:

```bash
chmod +x /opt/modabox-stream/prune-recordings.sh
(crontab -l 2>/dev/null | grep -v prune-recordings.sh; echo "* * * * * /opt/modabox-stream/prune-recordings.sh /opt/modabox-stream/recordings 3") | crontab -
```

To download a recording to your PC later:
```powershell
scp root@<VPS_IP>:/opt/modabox-stream/recordings/modabox-live/*.mp4 .
```
