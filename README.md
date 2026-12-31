# Birthday Buddy

Birthday Buddy is a full-stack, responsive birthday reminder application with persistent relational storage, per-user authentication, timezone-aware recurring reminders, real browser Web Push notifications via Service Workers, and optional Google Gemini API birthday wish generation (English and Hindi).

> **Stack Note:** This workspace runs Node.js (React 19, Vite, Express, Drizzle ORM, Cloud SQL for PostgreSQL, Firebase Authentication, `web-push`, `luxon`, and `@google/genai`). All core Birthday Buddy features—user isolation, recurring yearly scheduling, leap-year handling, idempotent Web Push delivery, delivery history, automated tests, and optional Gemini AI wish drafting—are implemented end-to-end with real persistence.

---

## Features

- **User Authentication & Isolation**: Google Sign-In via Firebase Authentication with server-side ID token verification (`firebase-admin`). Every birthday, reminder, device subscription, and notification log is strictly scoped to its authenticated owner.
- **Birthday Management**: Add, edit, view (slide-over drawer), and delete birthdays with name, month/day, optional birth year, relationship, and personal notes. Supports live search, relationship filtering, timeframe filters (`All`, `Today`, `7 Days`, `30 Days`), countdowns, and leap-year (Feb 29) handling.
- **Customized Recurring Reminders**: Configure multiple reminders per person—on the birthday, 1 day before, 1 week before, or any custom lead time (0–365 days)—with preferred `HH:mm` time, IANA timezone, optional personalized message, pause/resume toggle, edit/delete, and automatic yearly rollover.
- **Real Browser Web Push Notifications**: Registers a real Service Worker (`/sw.js`) and `PushManager` subscription, persists device endpoints in PostgreSQL, supports a live **Send test** button, delivers notifications even when the tab is closed (where supported by the browser), enforces unique idempotency keys to prevent duplicates, retries transient failures up to 3 times, automatically deactivates expired (`404`/`410`) subscriptions, and maintains full delivery history. Standard system notification sounds are used.
- **Optional AI Wish Studio (Gemini API)**: Drafts 3 personalized wishes in **English** or **Hindi** across **Emotional**, **Funny**, **Formal**, and **Short** tones with one-click copy. Works completely optionally—without `GEMINI_API_KEY`, all reminders and push notifications continue functioning normally.

---

## Project Structure

```
server.ts                           Express + Vite entry point & background scheduler startup
public/
  sw.js                             Service Worker (real Web Push + click navigation)
  manifest.webmanifest              Installable PWA manifest
  icon.svg, pwa-*.png               Brand icons for browser tabs, Android, and iOS
src/
  db/
    schema.ts                       Drizzle PostgreSQL schema, foreign keys & indexes
    index.ts                        Lazy pg.Pool connection using structured SQL_* env vars
    drizzle.config.ts               Drizzle Kit migration config
    users.ts                        Atomic user upsert & preference helpers
  lib/
    firebase.ts                     Firebase Auth client SDK & Bearer authFetch helper
    firebase-admin.ts               Server-side Firebase ID token verifier
    pushClient.ts                   Browser PushManager & Service Worker registration
    timezones.ts                    IANA timezone list, countdown & date formatters
  middleware/auth.ts                Express requireAuth middleware
  server/
    routes.ts                       REST API routes for all Birthday Buddy resources
    validators.ts                   Zod validation schemas
    services/
      birthdayMath.ts               Timezone-aware countdown, leap-year & rollover math
      pushService.ts                Real Web Push VAPID management & dispatch
      scheduler.ts                  Recurring background worker with dedupe & retries
      aiService.ts                  Optional Google Gemini API wish generator
  components/                       Modular React UI views, drawers & dialogs
  App.tsx                           Main responsive dashboard shell
tests/
  birthdayBuddy.test.ts             Automated unit tests (node:test)
```

---

## Environment Variables

Copy `.env.example` to `.env` and populate the required values:

- `SQL_HOST`, `SQL_USER`, `SQL_PASSWORD`, `SQL_DB_NAME`: PostgreSQL connection parameters (provided automatically inside AI Studio Cloud SQL runtime).
- `SQL_ADMIN_USER`, `SQL_ADMIN_PASSWORD`: Used by `drizzle-kit` schema pushes.
- `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`: Optional. Generate with `npx web-push generate-vapid-keys`. When omitted, Birthday Buddy generates a persistent keypair once and stores it securely in the `app_configs` table so Web Push works out of the box.
- `GEMINI_API_KEY`: Optional. Enables the AI Wish Studio via Google Gemini API.

---

## Setup Instructions

### Linux / macOS

```bash
npm install
cp .env.example .env
# Populate SQL_* values in .env (and optionally GEMINI_API_KEY / VAPID_*)
npx drizzle-kit push --config=src/db/drizzle.config.ts --force
npm run test
npm run dev
```

### Windows (PowerShell)

```powershell
npm install
Copy-Item .env.example .env
# Populate SQL_* values in .env (and optionally GEMINI_API_KEY / VAPID_*)
npx drizzle-kit push --config=src/db/drizzle.config.ts --force
npm run test
npm run dev
```

Open `http://localhost:3000`.

---

## Running Automated Tests

```bash
npm test
```

The test suite verifies leap-year detection, Feb 29 non-leap-year observance (Feb 28), year-transition countdowns (Dec → Jan), optional birth-year age computation, timezone & DST-aware scheduling (`Asia/Kolkata`, `America/New_York`), automatic yearly rollover, deterministic idempotency keys, and custom reminder messages.

---

## Configuring Real Web Push Notifications

1. Ensure the app is served over **HTTPS** (or `http://localhost` for local testing).
2. Sign in and open **Notifications** from the sidebar.
3. Click **Enable push** and accept the browser notification prompt.
4. Click **Send test** to confirm real OS notification delivery.
5. (Optional) To pin your own VAPID keys across environments:
   ```bash
   npx web-push generate-vapid-keys
   ```
   Set `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and `VAPID_SUBJECT` in your environment.

---

## Production Build & Deployment

```bash
npm run build
NODE_ENV=production npm start
```

The production server listens on `PORT` (default `3000`), serves the compiled frontend from `dist/`, exposes `/api/*` REST routes, serves `/sw.js` with `Service-Worker-Allowed: /`, and runs the recurring background reminder scheduler cleanly.

---

## Extended Features & External Service Setup

### 1. Nearby Cake, Bakery, Flower & Gift Shops (Google Maps Platform)
- Uses the official `@vis.gl/react-google-maps` SDK with **Maps JavaScript API** (`AdvancedMarker`, `InfoWindow`) and **Places API (New)** (`AutocompleteSuggestion`, `Place.fetchFields`, `Place.searchByText`), plus an optional server-side **Geocoding API** proxy for pin-drop reverse geocoding.
- Set `VITE_GOOGLE_MAPS_API_KEY` (automatically provisioned when Google Maps is enabled in AI Studio) and optionally `GOOGLE_MAPS_API_KEY` for the server-side `/api/maps/geocode` proxy.
- Supports searching near your browser's current geolocation, manual city/locality/PIN code search, **or directly near any birthday person's saved private delivery address** (via the **Send a Gift** button on every birthday card).
- No fake prices, stock availability, order confirmations, or tracking are shown. Clicking **Official website**, **Call**, or **Directions** hands off directly to the verified shop.

### 2. Digital Birthday Cards, PNG/PDF Export & Public Links
- Includes 18 customizable templates across all 9 categories (`Friends`, `Family`, `Parents`, `Siblings`, `Romantic`, `Funny`, `Minimalist`, `Professional`, `Kids`).
- Customize names, messages, colors, fonts, decorations, uploaded photos (resized JPEG/PNG/WebP), and optional AI-generated wishes.
- Export cards as crisp **PNG** or **PDF** directly in the browser, or save them to generate a read-only shareable link at `/card/:shareToken`.

### 3. Transactional Gift-Order Email (SMTP or Resend — Optional)
Reserved exclusively for future cake/gift order confirmations, payment receipts, refund/cancellation updates, delivery status notifications, and purchase summaries (sent to the sender by default). Birthday wishes and greeting cards are not sent by email.

Configure either standard SMTP credentials:
```bash
SMTP_HOST="smtp.example.com"
SMTP_PORT="587"
SMTP_SECURE="false"
SMTP_USER="your-user"
SMTP_PASS="your-password"
EMAIL_FROM="Birthday Buddy <no-reply@example.com>"
```
Or Resend HTTP API credentials:
```bash
RESEND_API_KEY="re_..."
EMAIL_FROM="Birthday Buddy <no-reply@example.com>"
```
Missing email credentials never prevent the app from starting or working.

### 4. WhatsApp Sharing (No API Credentials Required)
- Uses free official **WhatsApp Click to Chat** (`https://wa.me/...`), **WhatsApp Web** (`https://web.whatsapp.com/`), and the **native Web Share API** with pre-rendered 1200×1600 PNG greeting cards.
- On supported mobile browsers, **Share on WhatsApp** shares the PNG card image directly with your wish (no website URL appended).
- On desktop browsers, **Share on WhatsApp** opens WhatsApp Desktop with your wish prefilled, **WhatsApp Web** jumps straight to the browser client, and inline fallbacks provide **Download Card** (PNG), **Try Again**, **Open WhatsApp Web**, and **Copy Message**.
- **Share Card Link** remains available separately when you want to send a shareable link.

### 5. Scheduled Birthday Surprises & Unified History
- Schedule cake-order reminders, gift purchase reminders, scheduled wishes, and WhatsApp reminders via the background scheduler with unique dedupe keys and up to 3 automatic retries.
- Track all Web Push notifications, prepared WhatsApp share links, surprise reminders, and future transactional gift-order emails under **History**.
