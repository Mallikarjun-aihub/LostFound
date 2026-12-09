# Deployment, Backups, and Monitoring Guide

## 1. Environment Variables (Production)
Set in your hosting provider's secrets manager (never commit `.env`):
- `DATABASE_URL`: Managed PostgreSQL connection string (`postgresql+psycopg://...`)
- `SECRET_KEY`: 32+ byte random hex (`python -c "import secrets; print(secrets.token_hex(32))"`)
- `ENVIRONMENT=production`
- `COOKIE_SECURE=true`
- `FRONTEND_URL=https://your-domain.example`
- `EMAIL_BACKEND=smtp`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `EMAIL_FROM`
- Optional: `GOOGLE_CLIENT_ID`, `REDIS_URL`, `STORAGE_BACKEND=s3`, `S3_BUCKET`, `S3_ENDPOINT_URL`

## 2. Database Backups & Restore Verification
- Enable automated daily snapshots on managed PostgreSQL (minimum 30-day retention).
- Manual logical backup:
  `pg_dump "$DATABASE_URL" --format=custom --file=backup_$(date +%F).dump`
- Restore drill (run monthly against a staging database):
  `pg_restore --clean --if-exists --dbname="$STAGING_DATABASE_URL" backup_YYYY-MM-DD.dump`

## 3. Scheduled Jobs
Run daily via cron / platform scheduler:
- `python -m app.cli expire-items` (expires overdue listings and sends expiry reminders)

## 4. Health Checks & Monitoring
- Liveness: `GET /health` -> `{"status": "ok"}`
- Readiness: `GET /health/db` -> `{"database": "connected"}`
- Configure uptime monitoring and Sentry (`sentry-sdk` is included in `requirements.txt`).
