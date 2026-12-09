"""Command-line tools:
    python -m app.cli make-admin you@example.com
    python -m app.cli expire-items
"""
import sys

from sqlalchemy import select

from app.database import SessionLocal
from app.jobs import run_expiry
from app.models import User
from app.services import audit


def main(argv: list[str]) -> int:
    if len(argv) >= 2 and argv[0] == "make-admin":
        with SessionLocal() as db:
            user = db.scalar(select(User).where(User.email == argv[1].strip().lower()))
            if user is None:
                print("No user with that email. Register first, then run this again.")
                return 1
            user.role = "admin"
            audit.log(db, None, "user.role_changed", "user", user.id, "make-admin CLI", {"to": "admin"})
            db.commit()
            print(f"{user.email} is now an admin.")
            return 0
    if argv and argv[0] == "expire-items":
        with SessionLocal() as db:
            print(run_expiry(db))
        return 0
    print(__doc__)
    return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
