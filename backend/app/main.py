from fastapi import Depends, FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.config import settings
from app.database import get_db
from app.routers import admin, ai, auth, claims, conversations, discovery, items, media, misc, organizations, users

is_prod = settings.environment == "production"

app = FastAPI(
    title="Lost & Found API",
    docs_url=None if is_prod else "/docs",  # hide API docs in production
    redoc_url=None,
    openapi_url=None if is_prod else "/openapi.json",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[settings.frontend_url],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    return response


@app.middleware("http")
async def csrf_guard(request: Request, call_next):
    """CSRF defence: when a request changes data AND carries login cookies, it must
    also send a custom header. Other websites cannot add it (CORS blocks them)."""
    has_cookie = "access_token" in request.cookies or "refresh_token" in request.cookies
    if request.method in {"POST", "PUT", "PATCH", "DELETE"} and has_cookie:
        if request.headers.get("x-requested-with") != "fetch":
            return JSONResponse({"detail": "csrf_check_failed"}, status_code=403)
    return await call_next(request)


app.include_router(auth.router)
app.include_router(users.router)
app.include_router(items.router)
app.include_router(claims.router)
app.include_router(conversations.router)
app.include_router(media.router)
app.include_router(misc.router)
app.include_router(discovery.router)
app.include_router(ai.router)
app.include_router(organizations.router)
app.include_router(admin.router)


@app.get("/health")
def health_check():
    return {"status": "ok"}


@app.get("/health/db")
def database_health_check(db: Session = Depends(get_db)):
    db.execute(text("SELECT 1"))
    return {"database": "connected"}
