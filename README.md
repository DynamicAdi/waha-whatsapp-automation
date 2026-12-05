# WAHA Pulse — Bulk WhatsApp Sender & Session Manager

Self-hosted Next.js 16 + Tailwind CSS + Prisma 7 + PostgreSQL application for managing [WAHA (WhatsApp HTTP API)](https://github.com/devlikeapro/waha) sessions and sending bulk WhatsApp messages with **message rotation**, **anti-ban randomized sleep delays**, **CSV & manual contact lists**, **JWT authentication**, and full **PostgreSQL history**.

## Features

- **WAHA Session & Number Manager (`/sessions`)**: Create, start, stop, restart, logout, and delete WAHA sessions directly from Next.js. Scan live auto-refreshing QR codes or request phone pairing codes, and verify if target numbers exist on WhatsApp.
- **CSV Upload + Manual Numbers (`/`)**: Drag-and-drop CSV upload with automatic column mapping (`phone`, `name`, plus custom `{{variable}}` columns), manual single/bulk paste entry, automatic deduplication, and reusable contact lists saved to PostgreSQL.
- **Message Rotation**: Add multiple message templates (`Variant #1`, `#2`, ...) with `{{name}}`, `{{phone}}`, and CSV column interpolation, rotating either sequentially (Round-Robin) or randomly.
- **Anti-Ban Protection**:
  - Randomized sleep delay (`minDelaySec` – `maxDelaySec`) between every message.
  - Batch cooling pauses (e.g., sleep 60s after every 25 messages).
  - Optional human typing simulation (`startTyping` / `stopTyping`) and pre-send WhatsApp existence verification.
  - Pause, Resume, Stop, and Retry Failed controls with live countdown progress.
- **Campaign & CSV History (`/history`, `/contacts`)**: Persist all uploaded CSV lists, manual audiences, campaigns, rotated message snapshots, and per-recipient delivery logs in PostgreSQL, with 1-click CSV report export.
- **JWT Auth & VPS Settings (`/login`, `/settings`)**: HS256 JWT authentication via HttpOnly cookies, automatic default admin bootstrap from `.env`, and UI-editable WAHA VPS credentials (`baseUrl`, `X-Api-Key`, default country code).

## Quick VPS Deployment with Docker Compose

1. Copy the environment template and set your secrets:

```bash
cp .env.example .env
```

Update `POSTGRES_PASSWORD`, `JWT_SECRET`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `WAHA_API_KEY`, and `WAHA_DASHBOARD_PASSWORD` in `.env`.
*(If serving behind HTTPS on a domain, set `COOKIE_SECURE="true"`.)*

2. Build and start PostgreSQL, schema migration, WAHA, and the Next.js app:

```bash
docker compose up -d --build
```

3. Open the app:
   - **WAHA Pulse UI**: `http://YOUR_VPS_IP:3000`
   - **WAHA Built-in Dashboard**: `http://YOUR_VPS_IP:3001/dashboard`

4. Sign in with `ADMIN_EMAIL` and `ADMIN_PASSWORD`, go to **WAHA Numbers**, create/start `default` (or custom session names if using `devlikeapro/waha-plus`), scan the QR code, and launch your first campaign!

## Sample CSV Format

```csv
phone,name,company
+919876543210,Priya Sharma,Acme Labs
+14155550199,Marcus Lee,Northstar Co
```

Then in your message rotation templates, use:
- `Hi {{name}} from {{company}}, quick update regarding your account!`
- `Hello {{name}}, reaching out from our team regarding {{company}}.`

## Local Development

```bash
npm install
npx prisma generate
npx prisma db push
npm run dev
```

## Notes on WAHA Core vs WAHA Plus

- The free `devlikeapro/waha:latest` image (WAHA Core) supports **one** active session named `default`.
- If you run multiple WhatsApp numbers concurrently on one WAHA instance, use `devlikeapro/waha-plus` in `docker-compose.yml`, or point **VPS Settings** to a remote WAHA Plus server.
