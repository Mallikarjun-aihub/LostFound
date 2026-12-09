import os
from datetime import datetime, timedelta, timezone
from pathlib import Path

from PIL import Image
from sqlalchemy import update

from app.config import settings
from app.database import SessionLocal
from app.models import Item
from tests.helpers import ELECTRONICS, ID_DOCS, KEYS, PHONE, WEAPONS, item_payload, jpeg_bytes, lost_payload, make_item, make_lost, signup

SECRET = "ZEBRASECRET"


# ---------- creating and publishing ----------

def test_create_is_a_draft_and_publish_makes_it_open():
    ann = signup("ann@example.com")
    r = ann.post("/items", json=item_payload())
    assert r.status_code == 201 and r.json()["status"] == "draft"
    assert r.json()["country_code"] == "IN"  # normalised
    pub = ann.post(f"/items/{r.json()['id']}/publish")
    assert pub.status_code == 200 and pub.json()["status"] == "open" and pub.json()["published_at"]


def test_unverified_user_can_draft_but_not_publish():
    bob = signup("bob@example.com", verified=False)
    item = make_item(bob, publish=False)
    r = bob.post(f"/items/{item['id']}/publish")
    assert r.status_code == 403 and r.json()["detail"] == "email_not_verified"


def test_found_report_can_publish_without_verification_questions():
    ann = signup("ann@example.com")
    item = make_item(ann, publish=False, verification_questions=[], private_details=None)
    r = ann.post(f"/items/{item['id']}/publish")
    assert r.status_code == 200 and r.json()["status"] == "open"


def test_lost_report_cannot_have_verification_questions():
    ann = signup("ann@example.com")
    r = ann.post("/items", json=item_payload(report_type="LOST"))
    assert r.status_code == 422


def test_validation_errors():
    ann = signup("ann@example.com")
    future = (datetime.now(timezone.utc) + timedelta(days=5)).isoformat()
    assert ann.post("/items", json=item_payload(event_at=future)).status_code == 422
    assert ann.post("/items", json=item_payload(country_code="India")).status_code == 422
    assert ann.post("/items", json=item_payload(title="ab")).status_code == 422
    assert ann.post("/items", json=item_payload(category_id=999)).json()["detail"] == "category_invalid"


def test_blocked_category_cannot_be_listed():
    ann = signup("ann@example.com")
    r = ann.post("/items", json=item_payload(category_id=WEAPONS))
    assert r.status_code == 422 and r.json()["detail"] == "category_not_allowed"


def test_requires_login_to_create():
    from tests.helpers import new_client
    assert new_client().post("/items", json=item_payload()).status_code == 401


# ---------- privacy ----------

def test_private_details_never_reach_the_public_or_search():
    ann = signup("ann@example.com")
    item = make_item(ann, private_details=f"Secret mark {SECRET}", verification_questions=[f"What is {SECRET} stitched on?"])
    stranger = signup("eve@example.com")
    from tests.helpers import new_client
    visitor = new_client()
    for viewer in (stranger, visitor):
        r = viewer.get(f"/items/{item['id']}")
        assert r.status_code == 200
        assert r.json()["private"] is None and r.json()["active_claims"] is None
        assert SECRET not in r.text
        listing = viewer.get("/items")
        assert SECRET not in listing.text
        assert viewer.get("/items", params={"q": SECRET}).json()["total"] == 0  # not even searchable
    owner_view = ann.get(f"/items/{item['id']}").json()
    assert SECRET in owner_view["private"]["details"]


def test_drafts_are_invisible_to_everyone_but_the_owner():
    ann, eve = signup("ann@example.com"), signup("eve@example.com")
    item = make_item(ann, publish=False)
    from tests.helpers import new_client
    assert ann.get(f"/items/{item['id']}").status_code == 200
    assert eve.get(f"/items/{item['id']}").status_code == 404
    assert new_client().get(f"/items/{item['id']}").status_code == 404
    assert eve.get("/items").json()["total"] == 0


def test_claim_form_questions_only_for_signed_in_non_owners():
    ann, eve = signup("ann@example.com"), signup("eve@example.com")
    item = make_item(ann)
    from tests.helpers import new_client
    assert new_client().get(f"/items/{item['id']}/claim-form").status_code == 401
    assert ann.get(f"/items/{item['id']}/claim-form").status_code == 409
    assert eve.get(f"/items/{item['id']}/claim-form").json() == {"questions": ["What colour is the stitching?"]}


# ---------- search ----------

def test_search_filters_sort_and_pagination():
    ann = signup("ann@example.com")
    make_item(ann, title="Blue umbrella", category_id=PHONE, city="Bengaluru", country_code="IN")
    make_item(ann, title="Silver car keys", category_id=KEYS, city="Mysuru", country_code="IN")
    make_lost_item = make_lost(ann, title="Lost passport holder", category_id=PHONE, city="London", country_code="GB")
    visitor = signup("eve@example.com")

    def total(**params):
        return visitor.get("/items", params=params).json()["total"]

    assert total() == 3
    assert total(type="LOST") == 1 and total(type="FOUND") == 2
    assert total(category_id=PHONE) == 2
    assert total(category_id=ELECTRONICS) == 2  # parent category includes its subcategories
    assert total(country="gb") == 1
    assert total(city="mysuru") == 1  # case-insensitive
    assert total(q="umbrella") == 1 and total(q="umbre") == 1  # partial words work
    assert total(q="keys") == 1
    assert total(q="nothingmatches") == 0
    today = datetime.now(timezone.utc).date()
    assert total(date_from=str(today - timedelta(days=1)), date_to=str(today)) == 3
    assert total(date_from=str(today + timedelta(days=1))) == 0

    page1 = visitor.get("/items", params={"page_size": 2, "sort": "newest"}).json()
    page2 = visitor.get("/items", params={"page_size": 2, "page": 2, "sort": "newest"}).json()
    assert page1["total"] == 3 and len(page1["items"]) == 2 and len(page2["items"]) == 1
    assert page1["items"][0]["id"] == make_lost_item["id"]  # newest first
    oldest = visitor.get("/items", params={"sort": "oldest"}).json()["items"][0]
    assert oldest["title"] == "Blue umbrella"


def test_resolved_and_closed_reports_leave_default_search():
    ann, eve = signup("ann@example.com"), signup("eve@example.com")
    lost = make_lost(ann)
    other = make_item(ann, title="Another thing")
    assert ann.post(f"/items/{lost['id']}/resolve", json={}).status_code == 200
    assert ann.post(f"/items/{other['id']}/close", json={}).status_code == 200
    assert eve.get("/items").json()["total"] == 0
    assert eve.get("/items", params={"include_resolved": True}).json()["total"] == 1
    assert eve.get("/items", params={"status": "closed"}).json()["total"] == 1
    assert eve.get(f"/items/{lost['id']}").json()["status"] == "returned"  # still viewable, clearly marked


def test_search_input_is_safe():
    eve = signup("eve@example.com")
    for q in ["'; DROP TABLE items; --", "%", "_", "\\", "a" * 100]:
        assert eve.get("/items", params={"q": q}).status_code == 200
    assert eve.get("/items", params={"page_size": 500}).status_code == 422


def test_my_reports_list():
    ann, eve = signup("ann@example.com"), signup("eve@example.com")
    make_item(ann, publish=False)
    make_lost(ann)
    make_item(eve)
    assert ann.get("/items/mine").json()["total"] == 2
    assert ann.get("/items/mine", params={"type": "LOST"}).json()["total"] == 1
    assert ann.get("/items/mine", params={"status": "draft"}).json()["total"] == 1


# ---------- ownership, editing and the status machine ----------

def test_only_the_owner_can_change_a_report():
    ann, eve = signup("ann@example.com"), signup("eve@example.com")
    item = make_item(ann)
    iid = item["id"]
    assert eve.patch(f"/items/{iid}", json={"title": "Hijacked title"}).status_code == 404
    assert eve.delete(f"/items/{iid}").status_code == 404
    assert eve.post(f"/items/{iid}/close", json={}).status_code == 404
    assert eve.post(f"/items/{iid}/images", files={"file": ("a.jpg", jpeg_bytes(), "image/jpeg")}).status_code == 404
    assert ann.get(f"/items/{iid}").json()["title"] == "Black leather wallet"


def test_edit_report_and_cannot_change_type_or_owner():
    ann = signup("ann@example.com")
    item = make_item(ann)
    r = ann.patch(f"/items/{item['id']}", json={"title": "Brown leather wallet", "report_type": "LOST", "status": "returned"})
    assert r.status_code == 200 and r.json()["title"] == "Brown leather wallet"
    assert r.json()["report_type"] == "FOUND" and r.json()["status"] == "open"


def test_status_flow_close_reopen_delete():
    ann = signup("ann@example.com")
    item = make_item(ann)
    iid = item["id"]
    assert ann.post(f"/items/{iid}/close", json={"reason": "found owner elsewhere"}).json()["status"] == "closed"
    assert ann.post(f"/items/{iid}/close", json={}).status_code == 409  # closed -> closed is not allowed
    assert ann.post(f"/items/{iid}/reopen").json()["status"] == "open"
    assert ann.delete(f"/items/{iid}").status_code == 204
    assert ann.get(f"/items/{iid}").status_code == 404
    assert ann.get("/items/mine").json()["total"] == 0


def test_reopen_only_inside_the_window():
    ann = signup("ann@example.com")
    item = make_item(ann)
    ann.post(f"/items/{item['id']}/close", json={})
    with SessionLocal() as db:
        db.execute(update(Item).values(status_changed_at=datetime.now(timezone.utc) - timedelta(days=settings.reopen_window_days + 1)))
        db.commit()
    r = ann.post(f"/items/{item['id']}/reopen")
    assert r.status_code == 409 and r.json()["detail"] == "reopen_window_passed"


def test_status_changes_are_written_to_the_audit_log():
    ann = signup("ann@example.com")
    item = make_item(ann)
    ann.post(f"/items/{item['id']}/close", json={"reason": "no longer needed"})
    admin = signup("root@example.com", role="admin")
    logs = admin.get("/admin/audit-logs", params={"action": "item.status_changed"}).json()["items"]
    changes = [(l["details"]["from"], l["details"]["to"]) for l in logs if l["target_id"] == item["id"]]
    assert ("draft", "open") in changes and ("open", "closed") in changes
    assert any(l["reason"] == "no longer needed" for l in logs)


def test_owner_can_resolve_open_found_report():
    ann = signup("ann@example.com")
    found = make_item(ann)
    r = ann.post(f"/items/{found['id']}/resolve", json={})
    assert r.status_code == 200 and r.json()["status"] == "returned"


# ---------- images ----------

def test_image_upload_strips_metadata_and_is_served():
    ann = signup("ann@example.com")
    item = make_item(ann)
    r = ann.post(f"/items/{item['id']}/images", files={"file": ("wallet.jpg", jpeg_bytes(), "image/jpeg")})
    assert r.status_code == 201
    img = r.json()
    assert img["width"] == 1600  # resized from 2000
    path = Path(settings.upload_dir) / img["url"].split("/")[-1]
    with Image.open(path) as saved:
        assert len(saved.getexif()) == 0  # EXIF (camera, GPS...) removed
    assert b"SecretCameraMaker" not in path.read_bytes()
    from tests.helpers import new_client
    visitor = new_client()
    served = visitor.get(img["url"])
    assert served.status_code == 200 and served.headers["content-type"] == "image/jpeg"
    assert visitor.get(img["thumb_url"]).status_code == 200
    assert visitor.get(f"/items/{item['id']}").json()["images"][0]["id"] == img["id"]


def test_bad_uploads_are_rejected():
    ann = signup("ann@example.com")
    item = make_item(ann)
    url = f"/items/{item['id']}/images"
    fake = ann.post(url, files={"file": ("evil.jpg", b"<?php echo 1; ?>", "image/jpeg")})
    assert fake.status_code == 422 and fake.json()["detail"] == "image_invalid"
    import io
    gif = io.BytesIO()
    Image.new("RGB", (10, 10)).save(gif, "GIF")
    assert ann.post(url, files={"file": ("a.gif", gif.getvalue(), "image/gif")}).json()["detail"] == "image_type_not_allowed"
    too_big = ann.post(url, files={"file": ("big.jpg", b"0" * (settings.max_upload_mb * 1024 * 1024 + 10), "image/jpeg")})
    assert too_big.status_code == 413


def test_image_count_limit():
    ann = signup("ann@example.com")
    item = make_item(ann)
    url = f"/items/{item['id']}/images"
    for _ in range(settings.max_images_per_item):
        assert ann.post(url, files={"file": ("a.jpg", jpeg_bytes((300, 300)), "image/jpeg")}).status_code == 201
    assert ann.post(url, files={"file": ("a.jpg", jpeg_bytes((300, 300)), "image/jpeg")}).json()["detail"] == "too_many_images"


def test_no_photos_for_identity_documents():
    ann = signup("ann@example.com")
    item = make_item(ann, publish=False, category_id=ID_DOCS)
    r = ann.post(f"/items/{item['id']}/images", files={"file": ("id.jpg", jpeg_bytes((300, 300)), "image/jpeg")})
    assert r.status_code == 422 and r.json()["detail"] == "images_not_allowed_for_category"


def test_draft_images_are_private_and_deleting_removes_the_file():
    ann, eve = signup("ann@example.com"), signup("eve@example.com")
    item = make_item(ann, publish=False)
    img = ann.post(f"/items/{item['id']}/images", files={"file": ("a.jpg", jpeg_bytes((300, 300)), "image/jpeg")}).json()
    assert ann.get(img["url"]).status_code == 200
    assert eve.get(img["url"]).status_code == 404  # draft photos are not public
    path = Path(settings.upload_dir) / img["url"].split("/")[-1]
    assert path.exists()
    assert ann.delete(f"/items/{item['id']}/images/{img['id']}").status_code == 204
    assert not path.exists() and ann.get(img["url"]).status_code == 404


def test_media_path_tricks_are_rejected():
    eve = signup("eve@example.com")
    for name in ["../../etc/passwd", "..%2f..%2fetc%2fpasswd", "abc.jpg", "x" * 32 + ".png"]:
        assert eve.get(f"/media/{name}").status_code in (404, 422)
