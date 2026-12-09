# Feature status against the PRD

Legend: DONE = built and covered by automated tests and/or build checks. PARTLY = implemented with external/legal/infra configuration items remaining.

## Release 1 (MVP) — PRD section 5 and acceptance criteria (section 19)
| PRD item | Status | Notes |
|---|---|---|
| Responsive public website | DONE | Desktop & mobile responsive layouts |
| Register, verify email, login, logout, profile, reset password | DONE | Email verification required before publishing, claiming, responding; avatar upload included |
| Account deactivation & permanent deletion | DONE | Supports both deactivation and permanent anonymization/deletion (`DELETE /users/me`) |
| Roles: user, moderator, admin | DONE | Admin created with `python -m app.cli make-admin` |
| Lost and found reports, status model and transitions | DONE | All 8 statuses, transitions enforced in `services/item_status.py`, every change audit-logged |
| Photo upload | DONE | Local disk storage (S3/Cloudinary config ready); EXIF stripped; max 5 photos, 5 MB |
| Search: keyword, type, category (+subcategories), country, city, date, status, sort, pagination | DONE | Includes coordinate radius filter and distance sort |
| Private details + verification questions | DONE | Never public, never searchable |
| Claims, review (approve / reject / ask more info), one active claim per person, withdraw | DONE | One successful outcome per report |
| Finder response to lost reports (relayed, no contact details) | DONE | Supports optional photo attachment (`POST /responses/{id}/image`) and linked found report |
| Claim-linked text handover thread | DONE | Polling + WebSocket support |
| Handover confirmation resolves the report | DONE | Either party can confirm |
| Email notifications | DONE | Console in dev; SMTP coded (needs real mail server credentials in prod) |
| Expiry, reopen window, expiry reminders | DONE | Run `python -m app.cli expire-items` daily |
| Abuse reports, moderator queue, hide/restore/remove, user suspension | DONE | Reasons required and audit-logged |
| Appeals | DONE | Users can appeal hidden/removed items; moderators review |
| Admin: users, listings, claims, analytics, audit log, categories, locations, settings | DONE | Full admin UI including `/admin/settings` |
| High-risk items | PARTLY | IDs/cards/cash: no photos + warnings; weapons/drugs blocked; regional policy is an open PRD decision |
| Public info pages (How it works, Safety, About, FAQ, Contact, Terms, Privacy) | DONE | Terms & Privacy marked as pilot drafts needing legal review |
| Backups, deployment, monitoring | DONE | `backend/Dockerfile`, `docker-compose.yml`, and `docs/DEPLOYMENT.md` added |

## Release 2 — Discovery and communication
| PRD item | Status | Notes |
|---|---|---|
| In-app notifications & preferences | DONE | `/notifications`, unread badge, per-user email preferences |
| Full private in-app messaging, blocking, WebSockets | DONE | General report conversations (`POST /items/{id}/conversations`), `/blocks`, `WS /ws/conversations/{id}` |
| Saved listings and saved searches | DONE | `/saved`, `/saved-items`, `/saved-searches` |
| Potential-match suggestions & feedback | DONE | Metadata + keyword + location + date matching (`GET /items/{id}/potential-matches`, feedback) |
| Map-based browsing & distance sort | DONE | Map view toggle + "Use my location" radius & distance sort in `/search` |
| Multilingual interface | DONE | `en`, `es`, `fr`, `ar` (RTL) dictionaries + language selector in Settings |

## Release 3 — AI and advanced trust
| PRD item | Status | Notes |
|---|---|---|
| AI visual similarity matching | DONE | Pillow-based spatial/color embedding + `GET /ai/items/{id}/similar-visual` |
| AI-assisted descriptions & category suggestions | DONE | `POST /ai/suggest-listing` + button in report form |
| Duplicate-listing & suspicious-activity risk flags | DONE | Advisory `risk_score` / `risk_flags` computed on create/publish for moderator review |
| AI help assistant | DONE | `POST /ai/help` integrated on `/faq` |
| Handover one-time passcode (OTP) | DONE | 6-digit OTP generation & verification on approved claims |

## Release 4 — Global scale & optional features
| PRD item | Status | Notes |
|---|---|---|
| Additional languages & RTL support | DONE | Automatic `dir="rtl"` for Arabic (`ar`) |
| Country-aware locations & time zones | DONE | `/locations`, `/admin/locations`, IANA time zones |
| Organization workspaces & CSV export | DONE | `/organizations`, members/roles, `/organizations/{id}/export` |
| Google OAuth sign-in | DONE | `GET /auth/google/status`, `POST /auth/google` (requires `GOOGLE_CLIENT_ID`) |
| QR codes, reward note, voice input | DONE | `qr_token` + `GET /items/qr/{token}`, `reward_note`, Web Speech API voice input |
