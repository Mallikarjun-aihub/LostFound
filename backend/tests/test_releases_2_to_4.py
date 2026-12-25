"""Tests for Release 1 completion and Releases 2–4 features."""
import io
from PIL import Image

from tests.conftest import PASSWORD, login, register, token_from


def _make_jpeg_bytes(color=(200, 40, 40)) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (120, 120), color=color).save(buf, format="JPEG")
    return buf.getvalue()


def _verified_user(client, emails, email="u1@example.com", name="User One"):
    register(client, email=email, name=name)
    token = token_from(emails[-1])
    client.post("/auth/verify-email", json={"token": token})
    r = login(client, email=email, password=PASSWORD)
    assert r.status_code == 200
    return r.json()


def test_saved_items_and_searches_and_notifications(client, emails):
    _verified_user(client, emails, "owner@example.com", "Owner")
    item = client.post("/items", json={
        "report_type": "LOST", "title": "Blue backpack", "description": "Lost near central station platform 2",
        "category_id": 1, "event_at": "2026-12-01T10:00:00Z", "country_code": "US", "city": "Boston",
        "latitude": 42.36, "longitude": -71.06,
    }).json()
    assert client.post(f"/items/{item['id']}/publish").status_code == 200
    assert item["qr_token"]

    # QR lookup
    qr = client.get(f"/items/qr/{item['qr_token']}")
    assert qr.status_code == 200
    assert qr.json()["id"] == item["id"]

    # Second user saves item and search
    _verified_user(client, emails, "viewer@example.com", "Viewer")
    assert client.post(f"/saved-items/{item['id']}").status_code == 201
    saved = client.get("/saved-items").json()
    assert len(saved) == 1 and saved[0]["id"] == item["id"]
    assert client.delete(f"/saved-items/{item['id']}").status_code == 204
    assert client.get("/saved-items").json() == []

    ss = client.post("/saved-searches", json={"name": "Boston backpacks", "search_parameters": {"q": "backpack", "city": "Boston"}})
    assert ss.status_code == 201
    sid = ss.json()["id"]
    assert len(client.get("/saved-searches").json()) == 1
    assert client.delete(f"/saved-searches/{sid}").status_code == 204


def test_matching_visual_similarity_and_ai_assistant(client, emails):
    _verified_user(client, emails, "loser@example.com", "Loser")
    lost = client.post("/items", json={
        "report_type": "LOST", "title": "Black iPhone 15", "description": "Lost my black iPhone near central park",
        "category_id": 2, "event_at": "2026-12-01T10:00:00Z", "country_code": "US", "city": "New York",
        "latitude": 40.78, "longitude": -73.96,
    }).json()
    client.post(f"/items/{lost['id']}/images", files={"file": ("p.jpg", _make_jpeg_bytes((20, 20, 20)), "image/jpeg")})
    client.post(f"/items/{lost['id']}/publish")

    _verified_user(client, emails, "finder@example.com", "Finder")
    found = client.post("/items", json={
        "report_type": "FOUND", "title": "Black iPhone found", "description": "Found black iPhone near central park bench",
        "category_id": 2, "event_at": "2026-12-01T12:00:00Z", "country_code": "US", "city": "New York",
        "latitude": 40.78, "longitude": -73.96,
        "verification_questions": ["What is on the lock screen?"],
    }).json()
    client.post(f"/items/{found['id']}/images", files={"file": ("p2.jpg", _make_jpeg_bytes((22, 22, 22)), "image/jpeg")})
    client.post(f"/items/{found['id']}/publish")

    # Potential matches + visual similarity
    matches = client.get(f"/items/{found['id']}/potential-matches").json()
    assert len(matches) >= 1
    assert matches[0]["item"]["id"] == lost["id"]

    vis = client.get(f"/ai/items/{found['id']}/similar-visual").json()
    assert len(vis) >= 1 and vis[0]["advisory_only"] is True

    # Dismiss match
    assert client.post(f"/matches/{matches[0]['match_id']}/feedback", json={"status": "dismissed"}).status_code == 200

    # AI suggest & help
    sug = client.post("/ai/suggest-listing", json={"title": "Lost my iPhone", "description": "Black phone"}).json()
    assert sug["suggested_category"]["name"] == "Phone"
    sug_keys = client.post("/ai/suggest-listing", json={
        "title": "Three keys on a green ring with a bottle opener",
        "description": "Found near the park bench",
    }).json()
    assert sug_keys["suggested_category"]["name"] == "Keys"
    hlp = client.post("/ai/help", json={"query": "How do I prove ownership and claim?"}).json()
    assert "verification questions" in hlp["answer"].lower()


def test_general_conversations_blocking_and_response_photo(client, emails):
    owner = _verified_user(client, emails, "o2@example.com", "Owner2")
    lost = client.post("/items", json={
        "report_type": "LOST", "title": "Silver keys", "description": "Lost silver house keys with red tag",
        "category_id": 3, "event_at": "2026-12-01T10:00:00Z", "country_code": "GB", "city": "London",
    }).json()
    client.post(f"/items/{lost['id']}/publish")

    finder = _verified_user(client, emails, "f2@example.com", "Finder2")
    # Finder response + optional photo
    resp = client.post(f"/items/{lost['id']}/responses", json={"message": "I found silver keys with a red tag near the station."})
    assert resp.status_code == 201
    rid = resp.json()["id"]
    img = client.post(f"/responses/{rid}/image", files={"file": ("key.jpg", _make_jpeg_bytes((180, 180, 180)), "image/jpeg")})
    assert img.status_code == 201

    # General conversation (Release 2)
    conv = client.post(f"/items/{lost['id']}/conversations")
    assert conv.status_code == 201
    cid = conv.json()["id"]
    assert client.post(f"/conversations/{cid}/messages", json={"body": "Are these yours?"}).status_code == 201

    # Block user -> messaging blocked
    assert client.post(f"/blocks/{owner['id']}").status_code == 201
    assert client.post(f"/conversations/{cid}/messages", json={"body": "Hello?"}).status_code == 403
    assert client.delete(f"/blocks/{owner['id']}").status_code == 204
    assert client.post(f"/conversations/{cid}/messages", json={"body": "Unblocked now"}).status_code == 201
    assert finder["id"] != owner["id"]


def test_handover_otp_and_organizations_and_permanent_delete(client, emails):
    _verified_user(client, emails, "finder3@example.com", "Finder3")
    found = client.post("/items", json={
        "report_type": "FOUND", "title": "Leather wallet", "description": "Brown leather wallet found in library",
        "category_id": 1, "event_at": "2026-12-01T10:00:00Z", "country_code": "US", "city": "Austin",
        "verification_questions": ["What ID is inside?"],
    }).json()
    client.post(f"/items/{found['id']}/publish")

    # Org workspace
    org = client.post("/organizations", json={
        "name": "UT Campus Desk", "slug": "ut-campus", "type": "campus", "country_code": "US", "city": "Austin",
    })
    assert org.status_code == 201
    oid = org.json()["id"]
    assert client.get(f"/organizations/{oid}/export").status_code == 200

    # Claimant claims & finder approves -> OTP flow
    _verified_user(client, emails, "claimant3@example.com", "Claimant3")
    claim = client.post(f"/items/{found['id']}/claims", json={"answers": ["Student ID"]}).json()
    login(client, email="finder3@example.com", password=PASSWORD)
    assert client.patch(f"/claims/{claim['id']}/decision", json={"decision": "approve", "note": "Matches"}).status_code == 200

    # Finder generates OTP -> claimant gets it -> finder verifies OTP -> finder confirms handover
    otp = client.post(f"/claims/{claim['id']}/handover/otp")
    assert otp.status_code == 200 and otp.json()["sent"] is True
    assert client.get(f"/claims/{claim['id']}").json()["handover"]["otp_code"] is None

    login(client, email="claimant3@example.com", password=PASSWORD)
    assert client.post(f"/claims/{claim['id']}/handover/otp").status_code == 403
    assert client.post(f"/claims/{claim['id']}/handover/confirm").status_code == 403
    code = client.get(f"/claims/{claim['id']}").json()["handover"]["otp_code"]
    assert code and len(code) == 6
    assert client.post(f"/claims/{claim['id']}/handover/verify-otp", json={"code": code}).status_code == 403

    login(client, email="finder3@example.com", password=PASSWORD)
    assert client.post(f"/claims/{claim['id']}/handover/verify-otp", json={"code": "000000"}).status_code in (400,)
    verified = client.post(f"/claims/{claim['id']}/handover/verify-otp", json={"code": code})
    assert verified.status_code == 200
    assert verified.json()["handover"]["otp_verified_at"] is not None

    # Permanent account deletion
    assert client.request("DELETE", "/users/me", json={"password": PASSWORD, "permanent": True}).status_code == 204
    assert client.get("/auth/google/status").status_code == 200
