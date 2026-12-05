# Deployment Guide — WAHA Pulse (Next.js + WAHA API + PostgreSQL)

This guide explains step by step how to deploy the **WAHA API**, **PostgreSQL**, and the **Next.js WAHA Pulse app** on a VPS using Docker, point your **domains/DNS** with HTTPS, and connect the Next.js app to WAHA.

---

## Architecture Overview

When deployed with `docker-compose.yml`, four containers work together:

| Service | Container Name | Purpose | Port |
| --- | --- | --- | --- |
| `postgres` | `waha_postgres` | PostgreSQL 17 database (users, CSV lists, campaigns, logs) | Internal `5432` |
| `migrate` | `waha_migrate` | Runs Prisma 7 `npx prisma db push` once and exits | — |
| `waha` | `waha_api` | WAHA WhatsApp HTTP API (`devlikeapro/waha:latest`) | Host `3001` -> Container `3000` |
| `app` | `waha_pulse_app` | Next.js 16 WAHA Pulse UI & Campaign Worker | Host `3000` -> Container `3000` |

> **Important:** Inside Docker, the Next.js container can talk directly to WAHA using the internal address `http://waha:3000`, OR over HTTPS via your domain `https://waha.yourdomain.com` if WAHA runs on a separate server.

---

## Prerequisites (Fresh Ubuntu/Debian VPS)

1. SSH into your VPS (`root` or a `sudo` user):
   ```bash
   ssh root@YOUR_VPS_IP
   ```
2. Install Docker Engine & Docker Compose plugin:
   ```bash
   curl -fsSL https://get.docker.com | sh
   docker --version
   docker compose version
   ```
3. Configure firewall (`ufw`) to allow SSH, HTTP, and HTTPS:
   ```bash
   ufw allow OpenSSH
   ufw allow 80/tcp
   ufw allow 443/tcp
   ufw enable
   ```
   *(If you want to test directly on IP ports before setting up a domain, temporarily allow `3000/tcp` and `3001/tcp`, then remove them once Nginx/Caddy is active.)*

---

## Step 1: Upload Project & Configure `.env`

1. Clone your repository (or upload the project folder via `scp`/`rsync`) onto your VPS:
   ```bash
   git clone <YOUR_REPO_URL> /opt/waha-pulse
   cd /opt/waha-pulse
   ```
2. Create your production `.env` file from `.env.example`:
   ```bash
   cp .env.example .env
   ```
3. Generate strong random secrets for `JWT_SECRET`, `WAHA_API_KEY`, and `POSTGRES_PASSWORD`:
   ```bash
   openssl rand -base64 32
   openssl rand -hex 24
   ```
4. Edit `.env`:
   ```bash
   nano .env
   ```
   Set your production values:
   ```env
   # PostgreSQL
   POSTGRES_USER=waha_admin
   POSTGRES_PASSWORD=YOUR_STRONG_PG_PASSWORD
   POSTGRES_DB=waha_bulk
   DATABASE_URL="postgresql://waha_admin:YOUR_STRONG_PG_PASSWORD@postgres:5432/waha_bulk?schema=public"

   # JWT Authentication
   JWT_SECRET="PASTE_YOUR_GENERATED_32_CHAR_SECRET"

   # Initial Admin Account (auto-created on first sign-in)
   ADMIN_EMAIL="admin@yourdomain.com"
   ADMIN_PASSWORD="YourStrongAdminPassword!"
   ADMIN_NAME="Workspace Admin"
   ALLOW_REGISTRATION="false"

   # WAHA API & Dashboard Security
   WAHA_API_URL="http://waha:3000"
   WAHA_API_KEY="PASTE_YOUR_GENERATED_WAHA_API_KEY"
   WAHA_DASHBOARD_ENABLED="true"
   WAHA_DASHBOARD_USERNAME="admin"
   WAHA_DASHBOARD_PASSWORD="YourStrongDashboardPassword!"
   WAHA_PRINT_QR="false"

   # Ports & Cookies
   APP_PORT=3000
   WAHA_PORT=3001
   # Set to "true" once HTTPS domain is configured; keep "false" for plain http://IP:3000
   COOKIE_SECURE="false"
   ```

> **Tip:** If you are testing over `http://YOUR_VPS_IP:3000` without HTTPS yet, keep `COOKIE_SECURE="false"`. Once you switch to `https://app.yourdomain.com`, set `COOKIE_SECURE="true"` and restart the `app` container so the JWT login cookie works securely over HTTPS.

---

## Step 2: Start WAHA API, PostgreSQL & Next.js App

Build and start the entire stack:

```bash
docker compose up -d --build
```

Check container status:

```bash
docker compose ps
```

Expected state:
- `waha_postgres` -> `Up (healthy)`
- `waha_migrate` -> `Exited (0)` (schema pushed to PostgreSQL)
- `waha_api` -> `Up`
- `waha_pulse_app` -> `Up`

Verify the Next.js health endpoint and WAHA API locally on the VPS:

```bash
curl http://127.0.0.1:3000/api/health
# Expected: {"status":"ok","database":"connected"}

curl -H "X-Api-Key: YOUR_WAHA_API_KEY" http://127.0.0.1:3001/api/sessions?all=true
# Expected: [] or JSON list of sessions
```

If anything fails, inspect logs:
```bash
docker compose logs -f app
docker compose logs -f waha
docker compose logs migrate
```

---

## Step 3: Connect Domain & DNS

In your DNS provider (Cloudflare, Namecheap, Route53, GoDaddy, etc.), add two **A** records pointing to your VPS IPv4 address:

| Type | Host / Name | Value | TTL |
| --- | --- | --- | --- |
| `A` | `app` (for `app.yourdomain.com`) | `YOUR_VPS_IP` | Auto / 300 |
| `A` | `waha` (for `waha.yourdomain.com`) | `YOUR_VPS_IP` | Auto / 300 |

Verify DNS propagation from your local terminal or VPS:
```bash
dig +short app.yourdomain.com
dig +short waha.yourdomain.com
```
Both should return `YOUR_VPS_IP`.

> **If using Cloudflare:** During SSL certificate issuance with Certbot or Caddy, either set the orange cloud to **DNS Only (grey cloud)** first, or use **SSL/TLS Mode: Full (Strict)** once Let's Encrypt is installed.

---

## Step 4: Set Up Reverse Proxy & HTTPS (Choose Option A or B)

### Option A: Caddy (Easiest — Automatic HTTPS)

1. Install Caddy on Ubuntu/Debian:
   ```bash
   apt update && apt install -y debian-keyring debian-archive-keyring apt-transport-https curl
   curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
   curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | tee /etc/apt/sources.list.d/caddy-stable.list
   apt update && apt install -y caddy
   ```
2. Edit `/etc/caddy/Caddyfile`:
   ```caddyfile
   app.yourdomain.com {
       reverse_proxy 127.0.0.1:3000
   }

   waha.yourdomain.com {
       reverse_proxy 127.0.0.1:3001
   }
   ```
3. Reload Caddy:
   ```bash
   systemctl reload caddy
   ```
Caddy automatically obtains and renews free Let's Encrypt SSL certificates for both domains!

---

### Option B: Nginx + Certbot

1. Install Nginx and Certbot:
   ```bash
   apt update && apt install -y nginx certbot python3-certbot-nginx
   ```
2. Create `/etc/nginx/sites-available/waha-pulse`:
   ```nginx
   server {
       listen 80;
       server_name app.yourdomain.com;

       client_max_body_size 25M;

       location / {
           proxy_pass http://127.0.0.1:3000;
           proxy_http_version 1.1;
           proxy_set_header Upgrade $http_upgrade;
           proxy_set_header Connection "upgrade";
           proxy_set_header Host $host;
           proxy_set_header X-Real-IP $remote_addr;
           proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
           proxy_set_header X-Forwarded-Proto $scheme;
       }
   }

   server {
       listen 80;
       server_name waha.yourdomain.com;

       client_max_body_size 25M;

       location / {
           proxy_pass http://127.0.0.1:3001;
           proxy_http_version 1.1;
           proxy_set_header Upgrade $http_upgrade;
           proxy_set_header Connection "upgrade";
           proxy_set_header Host $host;
           proxy_set_header X-Real-IP $remote_addr;
           proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
           proxy_set_header X-Forwarded-Proto $scheme;
       }
   }
   ```
3. Enable the site and test Nginx:
   ```bash
   ln -s /etc/nginx/sites-available/waha-pulse /etc/nginx/sites-enabled/
   rm -f /etc/nginx/sites-enabled/default
   nginx -t
   systemctl reload nginx
   ```
4. Issue SSL certificates with Certbot:
   ```bash
   certbot --nginx -d app.yourdomain.com -d waha.yourdomain.com
   ```
5. Update `.env` so secure cookies are enabled on HTTPS, and restart the app:
   ```bash
   sed -i 's/COOKIE_SECURE="false"/COOKIE_SECURE="true"/' /opt/waha-pulse/.env
   cd /opt/waha-pulse && docker compose up -d app
   ```

---

## Step 5: Connect the Next.js App to WAHA API

1. Open your Next.js app in the browser:
   `https://app.yourdomain.com`
2. You will be redirected to `/login`. Sign in with the `ADMIN_EMAIL` and `ADMIN_PASSWORD` from `.env`. You will land on `/dashboard`.
3. Go to **VPS Settings** (`/dashboard/settings`) to verify or customize the WAHA connection:

   - **Case 1 — WAHA & Next.js on the Same VPS (Recommended):**
     - **WAHA Server Base URL:** `http://waha:3000` *(Docker internal network — fastest and does not need to go out over the internet)*
     - **WAHA API Key:** Your `WAHA_API_KEY` from `.env` *(if left blank, it already uses `.env` automatically)*
     - **Default Country Code:** e.g. `91` or `1` (used when CSV rows omit country codes)
     - Click **Test Connection** -> should say `Connection succeeded!`, then click **Save Credentials**.

   - **Case 2 — WAHA Hosted on a Separate VPS / Domain:**
     - **WAHA Server Base URL:** `https://waha.yourdomain.com`
     - **WAHA API Key:** The `WAHA_API_KEY` configured on that remote WAHA server
     - Click **Test Connection**, then click **Save Credentials**.

---

## Step 6: Link Your WhatsApp Number & Send Messages

1. In the sidebar, click **WAHA Numbers** (`/dashboard/sessions`).
2. Create a session:
   - On free **WAHA Core** (`devlikeapro/waha:latest`), enter `default` and click **Create**.
   - On **WAHA Plus** (`devlikeapro/waha-plus`), you can create multiple named sessions (e.g. `sales-1`, `support-2`).
3. Click **Scan QR / Link** on the session card.
4. On your phone: open **WhatsApp -> Linked Devices -> Link a Device** and scan the QR code (or use **Phone Pairing Code** right below the QR).
5. Once the status turns to `WORKING`, go back to **Bulk Sender** (`/dashboard`):
   - Select your active WAHA session.
   - Upload a `.csv` file (or click **Download Demo CSV** to see the format), add manual numbers, or load a saved list from **CSV & Contacts**.
   - Add multiple message variants under **Message Templates & Rotation** (supports `{{name}}`, `{{phone}}`, and any CSV column like `{{company}}`).
   - Pick an **Anti-Ban Delay Preset** (`Ultra Safe`, `Balanced`, `Fast`) or set custom min/max sleep seconds and batch cooling pauses.
   - Click **Launch Bulk Campaign**.

You can also inspect the built-in WAHA Dashboard anytime at `https://waha.yourdomain.com/dashboard` using `WAHA_DASHBOARD_USERNAME` and `WAHA_DASHBOARD_PASSWORD`.

---

## Step 7: Common Operations & Troubleshooting

### Update the App After Code Changes
```bash
cd /opt/waha-pulse
git pull
docker compose up -d --build
```

### Backup PostgreSQL & WhatsApp Sessions
```bash
# Backup Postgres database
docker exec waha_postgres pg_dump -U waha_admin waha_bulk > backup_$(date +%F).sql

# Backup WAHA WhatsApp session auth files
tar -czf waha_sessions_$(date +%F).tar.gz /opt/waha-pulse/waha-sessions
```

### Troubleshooting
- **Can't stay logged in on `http://IP:3000`:** Ensure `COOKIE_SECURE="false"` in `.env` when using plain HTTP. Set it to `"true"` only when accessing via `https://`.
- **`WAHA Unreachable` in the header:**
  - Verify `waha` container is running (`docker compose ps`).
  - If WAHA and Next.js are in the same `docker-compose.yml`, use `http://waha:3000` (not `http://localhost:3001`, because `localhost` inside the Next.js container refers to the Next.js container itself!).
  - If connecting via `https://waha.yourdomain.com`, verify DNS + SSL are active and `WAHA_API_KEY` matches.
- **Error creating a second session:** Free `devlikeapro/waha:latest` (WAHA Core) only supports a single session named `default`. Upgrade the image to `devlikeapro/waha-plus` in `docker-compose.yml` if you need multiple concurrent WhatsApp numbers.
- **Locking down ports `3000` and `3001` after setting up domain + SSL:**
  In `docker-compose.yml`, change `"${APP_PORT:-3000}:3000"` to `"127.0.0.1:3000:3000"` and `"${WAHA_PORT:-3001}:3000"` to `"127.0.0.1:3001:3000"`, then run `docker compose up -d` so only Nginx/Caddy can reach them.
