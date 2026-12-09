MODABOX LIVE SHOPPING PLATFORM
Project Specification & Development Blueprint

Project: Modabox Live
Document type: Technical Product Requirements & Implementation Plan
Target development environment: Google Antigravity
Status: Initial specification / MVP planning

1. PROJECT OVERVIEW

Build an independent Live Shopping platform integrated into the existing Modabox e-commerce website.

The primary objective is to reduce dependency on TikTok LIVE and other social media platforms by establishing an independently controlled streaming and shopping infrastructure.

Customers should be able to watch live product presentations, interact with the host, select products, choose sizes, and place orders without leaving the live shopping experience.

TikTok should initially serve as an audience acquisition channel, while Modabox LIVE becomes the primary shopping destination.

Core concept
Host broadcasts using OBS Studio.
Video is sent to a self-hosted streaming server.
Customers watch through modabox.eu/live.
Customers interact through real-time chat.
Host can feature products during the broadcast.
Customers can order directly from the live interface.
Orders use the existing e-commerce checkout and Econt integration.
2. PRIMARY OBJECTIVES
Build an independent live streaming infrastructure.
Avoid mandatory Cloudflare Stream subscriptions.
Support simultaneous streaming to multiple destinations where officially permitted.
Provide low-latency video delivery.
Integrate live shopping with the existing Modabox inventory.
Provide real-time communication between customers and the host.
Build an audience independent of TikTok.
Maintain control over customer data and the shopping experience.
3. EXISTING TECHNOLOGY

The following technologies are understood to be part of the existing Modabox environment.

Next.js
Supabase
Econt API integration
Existing e-commerce checkout
Existing product catalog and inventory

IMPORTANT:

Before implementation, inspect the existing repository.

Do not replace, rewrite, or duplicate existing functionality.

Reuse existing authentication, database tables, product models, checkout functionality, inventory management, and delivery integration wherever possible.

Do not assume undocumented API routes or database schemas exist.

4. PROPOSED ARCHITECTURE
Streaming infrastructure

Primary recommendation:

MediaMTX
Docker
VPS hosting
OBS Studio
WebRTC for low-latency playback
HLS as a fallback delivery protocol

Alternative engines:

OvenMediaEngine
SRS
Owncast

MediaMTX should be the initial implementation.

Keep the streaming provider abstracted behind a service interface to allow future migration.

Architecture diagram
text
                  HOST
                   |
                   v
              OBS STUDIO
                   |
                   v
             RTMP INGEST
                   |
                   v
          MEDIAMTX SERVER
             /        \
            /          \
           v            v
       WEBRTC           HLS
           \            /
            \          /
             v        v
           MODABOX LIVE
                   |
          NEXT.JS FRONTEND
                   |
          SUPABASE REALTIME
                   |
       ------------------------
       |          |           |
      CHAT      PRODUCTS    VIEWERS
       |          |           |
       ------------------------
                   |
                   v
            ORDER CHECKOUT
                   |
                   v
              ECONT API


TikTok simulcasting should be a separate optional output from OBS, using officially available streaming access.

The external TikTok destination must not be required for the independent Modabox stream to function.

5. LIVE STREAMING REQUIREMENTS
Host functionality

The administrator should be able to:

Start a live session.
Stop a live session.
View stream status.
Preview the stream.
Monitor connected viewers.
Select the currently featured product.
Display product information.
Moderate comments.
Pin important comments.
Disable chat temporarily.
Schedule upcoming streams.
Customer functionality

Customers should be able to:

Watch without mandatory registration.
View live viewer count.
Send comments.
See other customer comments.
React to the broadcast.
View featured products.
Select product variants and sizes.
Add products to their cart.
Complete checkout.
Receive notifications about upcoming broadcasts.
Video player

Requirements:

Responsive desktop and mobile layout.
WebRTC primary playback.
HLS fallback.
Fullscreen support.
Connection status indicator.
Automatic reconnection.
Loading and error states.
Adaptive quality where supported.
6. LIVE SHOPPING INTERFACE

Main route:

/live

Suggested layout:

text
------------------------------------------------
MODABOX LOGO                 LIVE ●  248 VIEWERS
------------------------------------------------
|                              |               |
|                              |               |
|                              |    LIVE CHAT  |
|                              |               |
|          VIDEO PLAYER       |    Comments   |
|                              |               |
|                              |               |
------------------------------------------------
|             FEATURED PRODUCT                 |
|                                               |
|   PRODUCT IMAGE       Product Name            |
|                       Price                   |
|                       Available Sizes         |
|                       [ ADD TO CART ]          |
------------------------------------------------
|              COMMENT INPUT                    |
------------------------------------------------

Mobile layout

The mobile experience is especially important.

Prioritize:

Large video player.
Easily accessible chat.
Featured product panel.
Sticky purchase button.
Simple size selection.
Minimal navigation.

Avoid forcing customers to leave the live stream to purchase products.

7. PRODUCT INTEGRATION

Reuse the existing Modabox product catalog.

The live shopping system must not create duplicate products.

The host should be able to search and select existing products.

Product information displayed during a broadcast:

Product name.
Product image.
Price.
Available sizes.
Stock availability.
Product variants.
Product URL.

When a product is featured, the information should update for all connected viewers in real time.

Inventory must be checked again during checkout.

Never rely exclusively on cached stock information.

8. ORDER INTEGRATION

Reuse the existing checkout.

Expected customer flow:

Customer watches the broadcast.
Host features a product.
Customer selects a size.
Customer adds the product to the cart.
Customer completes checkout.
Existing order processing takes over.
Econt integration handles delivery.

Do not create a separate order-processing system unless the existing architecture makes it necessary.

9. DATABASE DESIGN

First inspect the existing Supabase schema.

The following are proposed logical entities, not instructions to create duplicate existing tables.

live_sessions

Suggested fields:

id
title
description
status
scheduled_at
started_at
ended_at
playback_configuration
created_by
created_at
live_chat_messages

Suggested fields:

id
session_id
user_id
display_name
message
created_at
is_pinned
is_moderated
live_featured_products

Suggested fields:

id
session_id
product_id
is_active
featured_at
live_viewer_events

Suggested fields:

id
session_id
anonymous_viewer_id
event_type
created_at
live_notifications

Suggested fields:

id
user_id
session_id
notification_type
created_at

These entities should be adapted to the existing database conventions.

Database security

Implement Supabase Row Level Security.

Customers must not be able to:

Start or stop streams.
Change featured products.
Moderate chat.
Access administrative functions.
Modify other customers' data.

Only authorized administrators should have access to host controls.

Never expose Supabase service-role credentials to the browser.

10. REAL-TIME CHAT

Use Supabase Realtime initially.

Requirements:

Broadcast new messages.
Display messages in chronological order.
Support moderation.
Rate-limit messages.
Prevent spam.
Limit message length.
Support temporary user restrictions.

Consider moving high-volume chat infrastructure to a dedicated service if necessary.

Do not assume the database should receive every viewer heartbeat or reaction event.

11. STREAMING SERVER

Initial deployment:

MediaMTX running in Docker.

Required capabilities:

RTMP ingest from OBS.
WebRTC playback.
HLS fallback.
Stream authentication.
Secure publishing.
Monitoring.
Restart policies.
HTTPS and appropriate WebRTC networking.

Use a dedicated subdomain:

stream.modabox.eu

Main website:

modabox.eu

Live shopping page:

modabox.eu/live

Administrative interface:

modabox.eu/admin/live

Security requirements
Never expose publishing credentials publicly.
Use separate publish and playback permissions.
Protect administrative endpoints.
Use HTTPS.
Restrict stream publishing to authorized users.
Configure firewall rules.
Implement logging and monitoring.
Protect against unauthorized stream publishing.
12. OBS STUDIO CONFIGURATION

The host should be able to configure OBS with:

Server URL.
Stream key.
Video resolution.
Bitrate.
Audio bitrate.
Frame rate.

Initial target:

Resolution: 720p.
Frame rate: 30 FPS.
Video bitrate: 2–3 Mbps.
Audio bitrate: 128 Kbps.

These are starting values and should be validated against actual network conditions.

Support future 1080p streaming.

13. TIKTOK INTEGRATION

TikTok is an acquisition channel, not a dependency.

Potential functionality:

Simultaneous broadcasting through OBS where account permissions allow it.
Profile links to Modabox LIVE.
Promotional videos.
LIVE announcements.
Campaign tracking.
UTM parameters.

Important platform restrictions:

TikTok may restrict external commercial redirects, particularly for TikTok Shop participants.

Do not implement methods intended to bypass platform restrictions.

Do not assume that TikTok exposes an API for automatically transferring all LIVE viewers to an external website.

The customer must voluntarily navigate to the external destination through permitted links.

The Modabox stream must continue independently if TikTok terminates its broadcast.

14. NOTIFICATIONS

Implement an opt-in notification system.

Customers should be able to subscribe to upcoming LIVE broadcasts.

Possible technologies:

Web Push.
OneSignal.
Supabase for subscription metadata.

Requirements:

Permission-based subscription.
Upcoming LIVE notifications.
LIVE started notifications.
Unsubscribe functionality.
Respect browser notification permissions.

Consider PWA support so customers can install Modabox on their mobile devices.

15. ADMIN DASHBOARD

Route:

/admin/live

Suggested sections:

Dashboard
Current LIVE status.
Active viewers.
Stream health.
Current featured product.
Recent comments.
Stream management
Start LIVE.
Stop LIVE.
Generate or rotate stream credentials.
Preview broadcast.
View connection status.
Product management
Search products.
Select featured product.
Change featured product.
View product stock.
Chat moderation
Delete comments.
Pin comments.
Restrict users.
Disable chat.
Scheduling
Create upcoming broadcasts.
Set titles and descriptions.
Schedule notification campaigns.
16. ANALYTICS

Track:

Total viewers.
Concurrent viewers.
Average viewing duration.
Peak viewers.
Chat messages.
Product clicks.
Add-to-cart events.
Conversion rate.
Revenue generated during LIVE.
Traffic source.

Use UTM tracking for TikTok and other acquisition channels.

Avoid storing unnecessary personal information.

17. INFRASTRUCTURE AND COSTS

Initial deployment target:

A European VPS provider such as Hetzner.

Suggested starting configuration:

4 vCPU.
8 GB RAM.
SSD storage.
20 TB or higher included traffic, subject to current provider terms.

Important:

Streaming capacity is primarily constrained by outbound bandwidth.

Example:

100 simultaneous viewers at 3 Mbps require approximately 300 Mbps of outbound bandwidth.

At 100 viewers, 15 broadcasts per month, one hour each and 3 Mbps, estimated video delivery is approximately 2.0 TB monthly using decimal units.

This excludes protocol overhead.

The server must be load-tested before production deployment.

A single VPS may not be sufficient for larger audiences.

18. DEVELOPMENT ROADMAP
Phase 1 — Repository inspection

Before writing code:

Inspect Next.js project structure.
Inspect Supabase schema.
Identify existing product models.
Identify existing cart and checkout.
Identify Econt integration.
Identify authentication and administrator permissions.
Document current architecture.

Deliverable: Architecture assessment.

Phase 2 — Streaming MVP
Deploy MediaMTX.
Configure Docker.
Configure RTMP ingest.
Configure WebRTC playback.
Configure HTTPS.
Test OBS integration.
Build basic video player.

Deliverable: Working private LIVE page.

Phase 3 — Live shopping
Integrate product catalog.
Build featured product interface.
Implement real-time product updates.
Integrate existing cart.
Test checkout.

Deliverable: Functional live shopping experience.

Phase 4 — Real-time interaction
Implement chat.
Implement viewer count.
Implement reactions.
Implement moderation.
Implement administrator controls.

Deliverable: Interactive LIVE experience.

Phase 5 — Notifications and PWA
Implement notification subscriptions.
Implement scheduled broadcasts.
Implement LIVE announcements.
Add PWA support.

Deliverable: Independent audience acquisition.

Phase 6 — Production readiness
Load testing.
Stream recovery testing.
Security audit.
Database performance review.
Monitoring.
Backups.
Documentation.

Deliverable: Production-ready Modabox LIVE.

19. MVP ACCEPTANCE CRITERIA

The MVP is considered functional when:

An authorized host can broadcast through OBS.
Customers can watch at /live.
Video works on desktop and mobile.
Multiple viewers can watch simultaneously.
Customers can send chat messages.
The host can moderate chat.
The host can feature existing products.
Customers can select sizes.
Customers can add products to the existing cart.
Existing checkout works.
Econt integration remains functional.
The stream works without TikTok.
The website remains functional if TikTok disconnects.
Unauthorized users cannot publish streams or access administrative controls.
20. INSTRUCTIONS FOR GOOGLE ANTIGRAVITY

You are acting as a senior full-stack engineer and DevOps architect.

Your task is to implement the Modabox LIVE Shopping platform inside the existing Modabox repository.

IMPORTANT DEVELOPMENT RULES:

Inspect the repository before making changes.
Understand the existing architecture.
Never overwrite working functionality unnecessarily.
Reuse existing components and services.
Reuse the existing Supabase database.
Reuse existing checkout and Econt integration.
Do not create duplicate product or order systems.
Keep streaming infrastructure independent from the e-commerce application.
Use environment variables for secrets.
Never expose publishing credentials to frontend code.
Implement proper authorization and Row Level Security.
Make the UI responsive and mobile-first.
Prefer maintainable, modular architecture.
Document deployment and configuration.
Test each implementation phase before proceeding.
Working methodology

Do not attempt to implement the entire platform in one operation.

First produce:

Repository assessment.
Existing architecture diagram.
Database assessment.
Proposed integration plan.
Identified risks.
Implementation sequence.

Wait for approval before making major architectural changes.

Then implement the MVP incrementally.

For each phase:

Explain the changes.
Implement the functionality.
Run relevant tests.
Report any issues.
Update project documentation.
Final goal

Build a self-hosted, independent Live Shopping platform for Modabox.

The platform should provide the experience of TikTok LIVE combined with a fully integrated online store, while maintaining independent control over video streaming, customer interaction, product presentation, and order processing.

The solution must be scalable, secure, maintainable, and economical to operate.