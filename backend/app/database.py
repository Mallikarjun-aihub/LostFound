from sqlalchemy import create_engine
from sqlalchemy.orm import DeclarativeBase, sessionmaker

from app.config import settings

# The engine manages connections to Postgres.
# pool_pre_ping=True checks a connection is alive before using it,
# so a restarted database does not cause random errors.
engine = create_engine(settings.database_url, pool_pre_ping=True)

# SessionLocal creates a new database session each time we call it.
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False)


class Base(DeclarativeBase):
    """All our database table classes will inherit from this."""
    pass


def get_db():
    """FastAPI dependency: gives a route a session, then always closes it."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
