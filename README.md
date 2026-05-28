# T-WAKAS HARDWARE — Point of Sale System

Multi-branch POS for T-WAKAS Hardware stores: **KABUCHO GEE**, **T-WAKAS**, **T-TWO**, **HARDWOOD JUNIOR**.

---

## Stack

| Layer    | Technology                     |
|----------|-------------------------------|
| Frontend | React 18 + TypeScript + Vite  |
| Styling  | Tailwind CSS (dark navy + copper theme) |
| Backend  | Plain PHP 8.1+ API (no framework) |
| Database | PostgreSQL 15+                |

---

## Quick Start

### Option A — Everything in Docker (same setup locally and on a VPS)

From the **repository root**:

```bash
cp .env.example .env
cp backend/.env.example backend/.env
docker compose up -d --build
docker compose exec php php seed/seed.php
```

Open **http://localhost:8080** unless `.env` sets `HTTP_PORT` (see `.env.example`).

- **Nginx** serves the built React app and proxies `/api/*` to PHP-FPM.
- **Postgres** listens on **`127.0.0.1:5432`** on the host (local tools / SSH tunnel only — not exposed publicly).

### Option C — Native server (**recommended on cPanel / no Docker**)

Same app: **PostgreSQL + PHP 8.1+ FPM + Nginx**. Template config: **`deploy/nginx-twakas-pos.conf`**. DB helper: **`deploy/create-databases.sh`**.

**1) Paths without spaces**

```bash
ln -sfn '/opt/T-WAKAS HARDWARE POS' /opt/twakas-pos
```

**2) Packages** (names vary by OS; AlmaLinux/RHEL-style example)

```bash
dnf install -y nginx postgresql-server postgresql-contrib php-fpm php-pgsql php-json php-mbstring
systemctl enable --now postgresql nginx php-fpm
```

Initialize Postgres if needed (`postgresql-setup --initdb` or distro equivalent). Ensure **`postgresql.conf`** listens on `localhost` and **`pg_hba.conf`** allows password auth from `127.0.0.1` for the DB user you put in `backend/.env`.

**3) Databases**

```bash
bash deploy/create-databases.sh
```

**4) App config & migrations**

```bash
cd /opt/twakas-pos
cp backend/.env.example backend/.env
# Set DB_HOST=localhost DB_USER DB_PASSWORD AUTH_DB + BRANCH_DB_* to match Postgres
php backend/seed/seed.php
```

**5) Frontend build** (needs Node once)

```bash
cd /opt/twakas-pos/frontend
npm ci
npm run build
```

**6) Nginx**

- Copy **`deploy/nginx-twakas-pos.conf`** → e.g. **`/etc/nginx/conf.d/twakas-pos.conf`**.
- Set **`server_name`** to your domain (or `_` for any host).
- Fix **`fastcgi_pass`**: must match your PHP-FPM socket, e.g.
  - `unix:/run/php-fpm/www.sock`
  - cPanel EasyApache: often under **`/opt/cpanel/ea-php82/root/usr/var/run/php-fpm/`** (exact `.sock` varies — check WHM / `php-fpm.conf`).
- **`nginx -t`** then **`systemctl reload nginx`**.

**7) Permissions**

PHP-FPM worker user (often `apache` or `nginx`) must **read** `/opt/twakas-pos/backend`. Static files: **`frontend/dist`** readable by nginx.

**8) HTTPS**

Use your panel (AutoSSL) or Certbot on **Nginx** for port **443**.

Optional stock import (from repo root, Postgres reachable with `backend/.env`):

```bash
php data/import/import_stock.php all
```

### Run online (VPS + internet — Docker path)

If you are **not** using Docker on the server (e.g. cPanel), use **Option C** above instead of this subsection.

You need: a **VPS** (public IP), **Docker**, this repo on the server, and firewall ports **22** (SSH) + **80** (HTTP). Optional: a **domain name** + HTTPS.

**1. Upload the project** (from your PC; enter password when prompted):

```bash
scp -r "/path/to/T-WAKAS HARDWARE POS" root@YOUR_SERVER_IP:/opt/twakas-pos
```

**Upload size:** do **not** ship `frontend/node_modules` — it is slow over SCP and **not used on the server** (the Docker image runs `npm ci` during build). Before uploading from Windows you can delete that folder locally, or remove it after upload: `rm -rf /opt/twakas-pos/frontend/node_modules`.

**2. On the server** (`ssh root@YOUR_SERVER_IP`):

```bash
cd /opt/twakas-pos
bash scripts/vps-install-docker.sh
bash scripts/vps-deploy.sh
```

The deploy script creates `.env` and `backend/.env` from examples if missing. For public HTTP on port **80**, ensure `.env` contains `HTTP_PORT=80` (default in `.env.example`).

**3. Firewall** (Ubuntu example):

```bash
ufw allow 22/tcp && ufw allow 80/tcp && ufw allow 443/tcp && ufw enable
```

**4. Open the app:** `http://YOUR_SERVER_IP` (or your domain if DNS points to that IP). Default login: **admin / admin123** — change immediately.

**5. HTTPS (recommended)** — easiest pattern on the same VPS:

- Set **`HTTP_PORT=8080`** in `.env`, then `docker compose up -d`.
- Install **[Caddy](https://caddyserver.com/)** (or Nginx) on **80/443** with a reverse proxy to **`http://127.0.0.1:8080`** for your domain.

Point your domain’s **A record** to the VPS IP. Set **`CORS_ORIGINS=https://your-domain.com`** in `backend/.env` only if you load the UI from a different origin than the API (usually not needed when everything is served through one host).

**Hardening:** change Postgres/API passwords (compose `postgres` / `php` env + `backend/.env`), use SSH keys instead of password login, and keep the DB bound to localhost (already default in `docker-compose.yml`).

Optional bulk stock import (requires `stock summary.txt` in the project root):

```bash
docker compose exec php php /var/workspace/data/import/import_stock.php all
```

### Option B — PostgreSQL in Docker only (PHP + Vite on your machine)

### 1. Start PostgreSQL

```bash
cd docker
docker compose up -d
```

This creates 5 databases:
- `twakas_auth` — shared auth/users/sessions
- `twakas_kabucho_gee`
- `twakas_t_wakas`
- `twakas_t_two`
- `twakas_hardwood_junior`

### 2. Configure backend

```bash
cp backend/.env.example backend/.env
# Edit DB_PASSWORD if needed
```

### 3. Run migrations + seed admin

```bash
php backend/seed/seed.php
```

This will:
- Run SQL migrations on auth DB and all branch DBs
- Create the default admin user:
  - **Username:** `admin`
  - **Password:** `admin123`
  - ⚠️ Change the password after first login!

### 4. Import stock data

```bash
# Import into ALL branches:
php data/import/import_stock.php all

# Or a specific branch:
php data/import/import_stock.php t_wakas
```

### 5. Start PHP API server

```bash
php -S 0.0.0.0:8000 -t backend/
```

The API will be available at `http://localhost:8000`

### 6. Start frontend

```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173` in your browser.

---

## Deployment on Local Network

1. Find the server's LAN IP: `ipconfig` (Windows) or `ip a` (Linux)
2. Clients connect to `http://[SERVER-IP]:5173`
3. Edit `frontend/vite.config.ts` to expose:
   ```ts
   server: { host: '0.0.0.0', port: 5173 }
   ```
4. For production, build the frontend (`npm run build`) and serve via Apache/Nginx with PHP.

---

## User Roles

| Role             | POS | Sales | Inventory | Purchases | Reports | Admin |
|------------------|-----|-------|-----------|-----------|---------|-------|
| Admin            | ✅  | ✅    | ✅        | ✅        | ✅      | ✅    |
| Manager          | ✅  | ✅    | ✅        | ✅        | ✅      | —     |
| Cashier          | ✅  | View  | —         | —         | —       | —     |
| Stock Controller | —   | —     | ✅        | ✅        | —       | —     |

---

## API Endpoints

| Method | Path                         | Description              |
|--------|------------------------------|--------------------------|
| POST   | `/api/auth/login`            | Login → returns token    |
| GET    | `/api/auth/me`               | Current session info     |
| POST   | `/api/auth/select-branch`    | Set branch context       |
| POST   | `/api/auth/logout`           | Invalidate token         |
| GET    | `/api/branches`              | List branches            |
| GET    | `/api/products`              | List products w/ stock   |
| POST   | `/api/products`              | Create product           |
| POST   | `/api/sales`                 | Checkout (create sale)   |
| GET    | `/api/sales`                 | Sales history            |
| POST   | `/api/sales/{id}/void`       | Void a sale              |
| GET    | `/api/inventory`             | Stock levels             |
| POST   | `/api/inventory/adjust`      | Manual adjustment        |
| GET    | `/api/purchases`             | GRN list                 |
| POST   | `/api/purchases`             | New GRN                  |
| GET    | `/api/reports/sales`         | Sales report             |
| GET    | `/api/reports/stock`         | Stock valuation          |
| GET    | `/api/reports/top-products`  | Top sellers              |
| GET    | `/api/admin/users`           | User list (admin only)   |
| POST   | `/api/admin/users`           | Create user (admin only) |

---

## Branch Databases

Each branch has its own isolated PostgreSQL database with:
- Products & categories
- Stock movements (audit trail)
- Sales, sale lines, payments
- Purchases / GRN
- Stock adjustments
- Customers & suppliers

The shared `twakas_auth` database holds:
- Users, roles, sessions
- Branch definitions
- Audit events

---

## Project Structure

```
T-WAKAS HARDWARE POS/
├── backend/
│   ├── index.php          ← Front controller / router
│   ├── config/config.php  ← DB config (reads .env)
│   ├── lib/               ← Db, Auth, Response helpers
│   ├── routes/            ← Route handlers
│   ├── migrations/        ← SQL schemas
│   └── seed/seed.php      ← DB setup + admin user
├── frontend/
│   ├── src/
│   │   ├── pages/         ← POS, Inventory, Sales, etc.
│   │   ├── components/    ← Shared UI components
│   │   ├── api/           ← API client functions
│   │   └── context/       ← Auth state
│   └── package.json
├── data/
│   └── import/import_stock.php  ← Stock importer
├── deploy/
│   ├── nginx-twakas-pos.conf  ← Nginx template (native / no Docker)
│   └── create-databases.sh    ← PostgreSQL DB bootstrap (native)
├── docker-compose.yml   ← Full stack (Postgres + PHP-FPM + Nginx SPA)
├── docker/
│   ├── docker-compose.yml ← Postgres-only (optional)
│   ├── init-db.sh
│   ├── nginx/
│   └── php/
└── README.md
```
