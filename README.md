# Reclaim — Lost & Found Application

A privacy-first web platform to report, discover, verify, and safely return lost and found belongings without exposing personal phone numbers, email addresses, or photo GPS locations.

- **Live Web App (Vercel):** https://lost-found-bay-xi.vercel.app
- **Backend API (Render):** https://lostfound-api-ih0q.onrender.com

## Key Features

- **Lost & Found Reporting:** Guided forms with category/subcategory selection, optional approximate location/venue, reward notes, photo uploads (up to 5 JPEG/PNG/WebP images), and private verification questions (`1–3` owner-only questions for Found items). Prohibited categories (such as weapons and drugs) are blocked from submission.
- **AI Potential Match Engine:** Automatically cross-matches opposite report types (`LOST` vs. `FOUND`) using category matching, city and **Haversine** geo-distance, time proximity, shared keywords, and **24-dim spatial RGB color embeddings** (cosine similarity). Matches are advisory only.
- **AI Listing & Scoped FAQ Help Assistant:** Suggests categories, description tips, and verification questions while drafting reports, flags scam/duplicate risk patterns, and answers platform support queries on `/faq` while declining off-topic prompts.
- **Verified Claim & Role-Gated 6-Digit OTP Handover:**
  - Claimants submit private ownership proof via **"This is mine"** (`Under review`).
  - Finders review hidden answers and **Approve**, **Ask for more information**, or **Reject**.
  - On approved claims, **only the finder** can click **Generate OTP**, verify the 6-digit passcode (SHA-256 hashed, 15-minute expiry) spoken by the owner in person, and click **Confirm handover** to resolve the item as **Returned** (`HTTP 403` enforced on the server for claimants).
  - The claimant account only displays the generated 6-digit OTP to read aloud at meetup.
- **Private In-App Messaging & Safety:** Real-time/polling claim threads and general contact relay with unread notifications, user blocking/unblocking, and **Report a problem** abuse flags.
- **Search, Map View & Saved Alerts:** Filter by keyword, report type, category, country, city, date range, or distance; toggle between list and map views; and save listings or searches.
- **Organization Workspaces:** Multi-member workspaces (campuses, offices, venues, transport desks) with role management (`admin`, `staff`, `member`), workspace-assigned reports, and CSV exports.
- **Multilingual & RTL Support:** Interface translations (`en`, `es`, `fr`, `ar`) with automatic RTL layout for Arabic and IANA time-zone formatting.
- **Admin & Moderation Panel (`/admin`):** Manage flagged listings/appeals, users, claims, analytics, categories, locations, settings, and immutable audit logs.

## Tech Stack

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS (`react-router-dom`, `react-hook-form`, `zod`) hosted on **Vercel** (`frontend/vercel.json` rewrites `/api/*` to Render with security/CSP headers).
- **Backend:** FastAPI, SQLAlchemy 2, Alembic, Pydantic, Pillow, Argon2id (`argon2-cffi`), PyJWT hosted on **Render** (`render.yaml`).
- **Database:** PostgreSQL.

## Repository Structure

```text
backend/
  app/
    main.py                FastAPI app, CORS, security headers, CSRF middleware, router registration
    config.py              Environment settings via pydantic-settings (.env)
    database.py            SQLAlchemy engine & session dependency
    security.py            Argon2id password hashing, JWT access tokens, SHA-256 token hashing
    deps.py                Authentication & role/permission dependencies
    rate_limit.py          Scoped rate limiter
    models/                SQLAlchemy ORM models (users, items, claims, discovery, moderation, organizations)
    schemas.py             Auth, user & response schemas
    schemas_reports.py     Items, claims, handovers, organizations & moderation schemas
    routers/               REST & WebSocket routers:
                           auth, users, items, claims, conversations, media, discovery, ai,
                           organizations, misc, admin
    services/              Business logic & pipelines:
                           ai.py, audit.py, email.py, item_status.py, notifications.py,
                           serialize.py, storage.py
    jobs.py, cli.py        Expiry job and CLI commands (make-admin, expire-items)
  alembic/versions/        Migrations (0001 accounts, 0002 reports/claims/moderation, 0003 releases 2-4)
  tests/                   Automated pytest suite (runs against a separate *_test database)
frontend/
  vercel.json              Security headers, CSP & /api/* rewrite proxy to Render
  vite.config.ts           Local dev /api -> http://127.0.0.1:8000 proxy
  src/
    api.ts                 Typed API client (same-origin /api fetch + CSRF header)
    auth/                  Auth context & route guards
    components/            Shared layout, UI primitives & forms
    pages/                 Screen views (admin views under pages/admin/)
    i18n/                  Translations (en.ts, es.ts, fr.ts, ar.ts)
docs/
  DEPLOYMENT.md            Production deployment checklist
  FEATURE_STATUS.md        PRD release status breakdown
render.yaml                Render Blueprint configuration (API service + PostgreSQL DB)
```

## First-Time Local Setup (Windows)

1. **Create PostgreSQL databases:**
   ```bash
   psql -U postgres -c "CREATE DATABASE lostfound_dev;"
   psql -U postgres -c "CREATE DATABASE lostfound_test;"
   ```

2. **Configure and run the backend** (inside `backend/`):
   ```bat
   python -m venv venv
   venv\Scripts\activate
   pip install -r requirements.txt
   copy .env.example .env
   ```
   Update `backend/.env`:
   - Set `DATABASE_URL` with your PostgreSQL credentials (URL-encode special characters like `@` → `%40`).
   - Generate a random `SECRET_KEY`:
     ```bat
     python -c "import secrets; print(secrets.token_hex(32))"
     ```
   Apply migrations and start the API server:
   ```bat
   alembic upgrade head
   uvicorn app.main:app --reload
   ```

3. **Run the frontend** (new terminal inside `frontend/`):
   ```bat
   npm install
   npm run dev
   ```
   Open `http://localhost:5173`. Vite proxies `/api/*` requests directly to FastAPI on `http://127.0.0.1:8000` so login cookies stay same-origin.

## Daily & Admin Commands

| Task | Command |
|---|---|
| Start backend API (`backend/`) | `uvicorn app.main:app --reload` |
| Run backend tests (`backend/`) | `python -m pytest -q` |
| Run migrations (`backend/`) | `alembic upgrade head` |
| Promote an admin (`backend/`) | `python -m app.cli make-admin you@example.com` *(register first)* |
| Expire old reports (`backend/`) | `python -m app.cli expire-items` |
| Start frontend dev server (`frontend/`) | `npm run dev` |
| Type-check & build frontend (`frontend/`) | `npm run build` |
| Lint frontend (`frontend/`) | `npm run lint` |

## Architecture & Security Design

- **Same-Origin Cookie Proxy:** Browser → Vercel/Vite `/api/*` → FastAPI → PostgreSQL. Authentication uses `HttpOnly` access and rotating refresh cookies (`COOKIE_SECURE=true` in production).
- **CSRF Protection:** State-changing requests (`POST`, `PUT`, `PATCH`, `DELETE`) carrying auth cookies require the `X-Requested-With: fetch` header (`main.py`).
- **Privacy by Default:**
  - Uploaded images are decoded and re-encoded into fresh RGB JPEGs via **Pillow** (`services/storage.py`), automatically stripping all EXIF/GPS metadata.
  - Public item summaries and details round map coordinates to 2 decimal places (`~1.1 km` zone) via `_approx_coord` and omit `private.details` for non-owners (`services/serialize.py`).
- **Server-Side Access Control:** Permissions for reports, claims, OTP generation/verification, handover confirmation, organizations, and moderation are enforced on the server (`deps.py` and routers).
- **Audit Logging & Lifecycle Integrity:** Report status changes flow through `services/item_status.py`, writing immutable `AuditLog` and `ClaimEvent` records.

## Documentation

- [Deployment Guide](docs/DEPLOYMENT.md)
- [Feature Status](docs/FEATURE_STATUS.md)
