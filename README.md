# Lost & Found (working title)

A worldwide web platform to report, find, claim and safely return lost belongings.
This repository implements **Release 1 (the MVP)** of the PRD in `docs/prd.md`.
See `docs/FEATURE_STATUS.md` for exactly what is done and what is not.

## Stack
React + TypeScript + Tailwind (frontend) · FastAPI + SQLAlchemy + Alembic (backend) · PostgreSQL.

## Folder map
```
backend/
  app/
    main.py            app setup, CORS, CSRF guard, router list
    config.py          settings read from .env
    database.py        engine + session
    security.py        password hashing, JWT, one-time tokens
    deps.py            "who is the user / what role" checks used by routes
    rate_limit.py      in-memory rate limiter
    models/            database tables (users, items, claims, messages, moderation)
    schemas*.py        request/response shapes + validation
    routers/           HTTP endpoints (auth, users, items, claims, conversations, media, misc, admin)
    services/          business rules (status machine, image handling, email, audit)
    jobs.py, cli.py    expiry job and admin command-line tools
  alembic/versions/    database migrations (0001 accounts, 0002 reports/claims/moderation + categories)
  tests/               76 automated tests (run against a separate *_test database)
frontend/src/
  api.ts               ALL calls to the backend
  auth/                signed-in user state
  components/          layout, shared UI pieces
  pages/               one file per screen (admin screens in pages/admin)
  i18n/                translatable text (en.ts)
docs/                  PRD and feature status
```

## First-time setup (Windows, Command Prompt)
1. **Database**: `psql -U postgres -c "CREATE DATABASE lostfound_dev;"` and `psql -U postgres -c "CREATE DATABASE lostfound_test;"`
2. **Backend** (in `backend`):
   ```
   python -m venv venv
   venv\Scripts\activate
   pip install -r requirements.txt
   copy .env.example .env
   ```
   Edit `.env`: put your URL-encoded Postgres password in `DATABASE_URL` (`@` becomes `%40`, `$` becomes `%24`) and a random `SECRET_KEY`:
   `python -c "import secrets; print(secrets.token_hex(32))"`
   ```
   alembic upgrade head
   uvicorn app.main:app --reload
   ```
3. **Frontend** (new terminal, in `frontend`): `npm install` then `npm run dev`, open http://localhost:5173

In development, emails (verification, password reset, claim updates) are **printed in the backend terminal**.

## Daily commands
| What | Command (in `backend`, venv active) |
|---|---|
| Run API | `uvicorn app.main:app --reload` |
| Run tests | `python -m pytest -q` |
| Apply new migrations | `alembic upgrade head` |
| Make yourself admin | `python -m app.cli make-admin you@example.com` (register first) |
| Expire old reports + send reminders | `python -m app.cli expire-items` (schedule it daily with Windows Task Scheduler) |

Frontend (in `frontend`): `npm run dev`, `npm run build` (also type-checks), `npm run lint`.

## How the pieces talk
Browser → `http://localhost:5173/api/...` → Vite forwards to FastAPI on port 8000 → SQLAlchemy → PostgreSQL.
Login uses httpOnly cookies (JavaScript cannot read them). The page and the API share one address so cookies stay same-site.
In production serve the frontend and API under the same site (for example `/api`), set `COOKIE_SECURE=true` and `ENVIRONMENT=production`.

## Security design (what is enforced where)
- Every permission is checked **on the server** (`deps.py`, routers). Hiding a button is never the protection.
- Passwords: Argon2. Login: short-lived access cookie + rotating refresh cookie; reusing an old refresh token signs the user out everywhere.
- CSRF: SameSite cookies + a required `X-Requested-With` header on state-changing requests.
- Private item details and claim answers are never in public responses or in the search index. Strangers get 404 (not 403) for private records.
- Photos are re-encoded (proves they are images, removes GPS/EXIF data), resized, size/type limited. Identity-document categories allow no photos.
- Rate limits on login, signup, password reset, claims, responses, messages, uploads, reports.
- Status changes only go through one function that enforces the allowed transitions and writes the audit log.
