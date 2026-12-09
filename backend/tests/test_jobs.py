from datetime import datetime, timedelta, timezone

from sqlalchemy import update

from app.database import SessionLocal
from app.jobs import run_expiry
from app.models import Item
from tests.claim_helpers import claim_item
from tests.helpers import make_item, signup


def set_expiry(delta: timedelta):
    with SessionLocal() as db:
        db.execute(update(Item).values(expires_at=datetime.now(timezone.utc) + delta))
        db.commit()


def run():
    with SessionLocal() as db:
        return run_expiry(db)


def test_overdue_reports_expire_and_owner_is_told(emails):
    ann = signup("ann@example.com")
    item = make_item(ann)
    set_expiry(timedelta(days=-1))
    emails.clear()
    assert run() == {"expired": 1, "reminded": 0}
    assert ann.get(f"/items/{item['id']}").json()["status"] == "expired"
    assert [e["to"] for e in emails] == ["ann@example.com"]
    assert signup("eve@example.com").get("/items").json()["total"] == 0
    assert ann.post(f"/items/{item['id']}/reopen").json()["status"] == "open"  # owner can bring it back


def test_reminder_is_sent_once(emails):
    ann = signup("ann@example.com")
    make_item(ann)
    set_expiry(timedelta(days=3))
    emails.clear()
    assert run() == {"expired": 0, "reminded": 1}
    assert run() == {"expired": 0, "reminded": 0}
    assert emails[0]["subject"] == "Your report expires soon"


def test_report_with_an_approved_handover_does_not_expire():
    finder, claimant, item, claim = claim_item(approve=True)
    set_expiry(timedelta(days=-1))
    assert run()["expired"] == 0
    assert finder.get(f"/items/{item['id']}").json()["status"] == "claim_pending"
