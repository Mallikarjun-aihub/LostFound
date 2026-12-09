import io
from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy import update

from app.database import SessionLocal
from app.main import app
from app.models import User
from tests.conftest import login, register

PHONE, KEYS, ID_DOCS, WEAPONS = 2, 3, 4, 5  # category ids inserted by conftest
ELECTRONICS = 1  # parent of PHONE


def new_client() -> TestClient:
    return TestClient(app, headers={"X-Requested-With": "fetch"})


def signup(email: str, name: str = "Test User", verified: bool = True, role: str = "user") -> TestClient:
    """A fresh browser: registered, optionally verified, signed in."""
    c = new_client()
    assert register(c, email=email, name=name).status_code == 201
    values = {}
    if verified:
        values["email_verified_at"] = datetime.now(timezone.utc)
    if role != "user":
        values["role"] = role
    if values:
        with SessionLocal() as db:
            db.execute(update(User).where(User.email == email).values(**values))
            db.commit()
    assert login(c, email=email).status_code == 200
    return c


def user_id(email: str):
    with SessionLocal() as db:
        return db.query(User.id).filter(User.email == email).scalar()


def item_payload(**over) -> dict:
    data = dict(
        report_type="FOUND", title="Black leather wallet",
        description="Found near the main gate. Black leather wallet, a bit worn.",
        category_id=PHONE, event_at=(datetime.now(timezone.utc) - timedelta(hours=3)).isoformat(),
        country_code="in", city="Bengaluru", approximate_location="Indiranagar", venue="Metro station",
        private_details="Blue library card inside", verification_questions=["What colour is the stitching?"],
    )
    data.update(over)
    return data


def lost_payload(**over) -> dict:
    defaults = dict(report_type="LOST", title="Lost grey backpack", verification_questions=[],
                    private_details="Initials R.K. inside")
    defaults.update(over)
    return item_payload(**defaults)


def make_item(client: TestClient, publish: bool = True, **over) -> dict:
    r = client.post("/items", json=item_payload(**over))
    assert r.status_code == 201, r.text
    item = r.json()
    if publish:
        r = client.post(f"/items/{item['id']}/publish")
        assert r.status_code == 200, r.text
        item = r.json()
    return item


def make_lost(client: TestClient, publish: bool = True, **over) -> dict:
    r = client.post("/items", json=lost_payload(**over))
    assert r.status_code == 201, r.text
    item = r.json()
    if publish:
        r = client.post(f"/items/{item['id']}/publish")
        assert r.status_code == 200, r.text
        item = r.json()
    return item


def jpeg_bytes(size=(2000, 1200), with_exif=True) -> bytes:
    img = Image.new("RGB", size, "red")
    buf = io.BytesIO()
    if with_exif:
        exif = Image.Exif()
        exif[0x010F] = "SecretCameraMaker"  # a metadata tag that must NOT survive
        img.save(buf, "JPEG", exif=exif.tobytes())
    else:
        img.save(buf, "JPEG")
    return buf.getvalue()
